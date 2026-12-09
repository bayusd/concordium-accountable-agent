// Accountable Agent Gateway — HTTP service.
// Flow per request: verify caller badge (CIS-8004) -> x402 payment
// challenge -> verify on-chain settlement -> serve risk check -> append
// hash-chained audit record (served AND rejected) -> anchor head on-chain.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verifyCaller } from './lib/badge.mjs';
import { riskCheck } from './lib/risk.mjs';
import { AuditLog, verifyChain } from './lib/audit.mjs';
import { paymentChallenge, verifyPayment } from './lib/pay.mjs';
import { buildRequirements, paymentRequiredBody, decodePaymentHeader, settlePayment } from './lib/x402.mjs';
import { withClient, anchorView, anchorHead, GATEWAY_ACCOUNT, EXPLORER } from './lib/chain.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const AUDIT_PATH = process.env.AUDIT_PATH || path.join(here, 'data', 'audit-log.jsonl');
fs.mkdirSync(path.dirname(AUDIT_PATH), { recursive: true });
const audit = new AuditLog(AUDIT_PATH);
const usedTx = new Set(audit.records.map((r) => r.payment?.txHash).filter(Boolean));
const pendingNonces = new Map();

const GATEWAY_AGENT = { tokenId: 1614, badge: 'JyP9VMoEzRPJjvqhmRMvG' };

function send(res, code, obj) {
  const body = JSON.stringify(obj, null, 2);
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(body);
}
async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const t = Buffer.concat(chunks).toString('utf8');
  return t ? JSON.parse(t) : {};
}

async function handleRiskCheck(req, res) {
  const body = await readBody(req);
  const { caller, badge, tokenAddress, query } = body;
  const paymentTx = req.headers['x-payment'] || body.paymentTx;
  const request = { tokenAddress: tokenAddress ?? null, query: query ?? null };

  // 1. Badge gate — fail closed.
  let verdict;
  try {
    verdict = await verifyCaller({ account: caller, badge });
  } catch (e) {
    const rec = audit.append({ caller, badge, decision: 'REJECTED', reason: 'badge verification unavailable: ' + e.message, request });
    return send(res, 503, { error: 'badge verification unavailable (fail closed)', auditReceipt: receipt(rec) });
  }
  if (!verdict.ok) {
    const rec = audit.append({ caller, badge, decision: 'REJECTED', reason: verdict.reason, request });
    return send(res, 403, { error: 'caller not verified', reason: verdict.reason, auditReceipt: receipt(rec) });
  }

  // 2. Payment gate — x402 challenge when unpaid.
  const requirements = await buildRequirements().catch(() => null);
  if (!paymentTx) {
    const nonce = crypto.randomBytes(16).toString('hex');
    pendingNonces.set(nonce, { caller, ts: Date.now() });
    if (requirements) return send(res, 402, paymentRequiredBody(requirements, '/risk-check'));
    return send(res, 402, paymentChallenge({ nonce, resource: '/risk-check' }));
  }
  // x402 payload (base64 JSON) -> facilitator verify + settle (sponsored V1).
  let pay;
  let x402Payload = null;
  try { const d = decodePaymentHeader(paymentTx); if (d && d.payload) x402Payload = d; } catch {}
  if (x402Payload && requirements) {
    const s = await settlePayment(x402Payload, requirements);
    pay = s.ok
      ? { ok: true, txHash: s.tx, amountMicroCcd: requirements.amount, via: 'x402 @x402/concordium exact, facilitator-sponsored' }
      : { ok: false, reason: s.reason };
    if (pay.ok && usedTx.has(pay.txHash)) pay = { ok: false, reason: 'payment tx already consumed (replay)' };
  } else {
    pay = await withClient((c) => verifyPayment(c, paymentTx, { payer: caller, usedTxHashes: usedTx }));
    if (pay.ok) pay.via = 'direct CCD transfer verified on-chain';
  }
  if (!pay.ok) {
    const rec = audit.append({ caller, badge: verdict.tokenAddress, decision: 'REJECTED', reason: 'payment invalid: ' + pay.reason, request, payment: { txHash: x402Payload ? null : paymentTx, via: x402Payload ? 'x402' : 'direct' } });
    return send(res, 402, { error: 'payment invalid', reason: pay.reason, auditReceipt: receipt(rec) });
  }
  usedTx.add(pay.txHash);

  // 3. Serve the real risk check.
  const result = await riskCheck({ tokenAddress, query });
  const rec = audit.append({
    caller, badge: verdict.tokenAddress, decision: 'SERVED',
    reason: `badge valid (agent #${verdict.tokenId}), payment settled`,
    request, result, payment: { txHash: pay.txHash, amountMicroCcd: pay.amountMicroCcd, via: pay.via },
  });
  return send(res, 200, { result, callerAgent: { tokenId: verdict.tokenId, badge: verdict.tokenAddress }, auditReceipt: receipt(rec) });
}

function receipt(rec) {
  return { seq: rec.seq, recordHash: rec.hash, chainHead: audit.head, decision: rec.decision };
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/') {
      const view = await withClient(anchorView).catch(() => null);
      return send(res, 200, {
        service: 'Accountable Agent Gateway', network: 'Concordium testnet',
        gatewayAccount: GATEWAY_ACCOUNT, gatewayAgent: GATEWAY_AGENT,
        agentCard: 'https://raw.githubusercontent.com/bayusd/concordium-accountable-agent/main/agent-card.json',
        badgeCheck: `https://agent-registry-mcp.concordium.com/v1/badge-check/${GATEWAY_AGENT.badge}?network=testnet`,
        auditContract: `${EXPLORER}/contract/13196/0`,
        audit: { records: audit.records.length, head: audit.head, onChain: view },
        endpoints: ['POST /risk-check', 'GET /audit', 'GET /audit/verify', 'POST /anchor'],
      });
    }
    if (req.method === 'POST' && url.pathname === '/risk-check') return handleRiskCheck(req, res);
    if (req.method === 'GET' && url.pathname === '/audit') return send(res, 200, { records: audit.records, head: audit.head });
    if (req.method === 'GET' && url.pathname === '/audit/verify') {
      const chain = verifyChain(audit.records);
      const view = await withClient(anchorView);
      const matches = chain.ok && chain.head === view.lastHash;
      return send(res, 200, { chain, onChain: view, headMatchesOnChain: matches, verdict: matches ? 'VERIFIED' : 'MISMATCH' });
    }
    if (req.method === 'POST' && url.pathname === '/anchor') {
      const { hash } = await withClient((c) => anchorHead(c, audit.head));
      const view = await withClient(anchorView);
      return send(res, 200, { anchorTx: hash, explorer: `${EXPLORER}/transaction/${hash}`, anchoredHead: audit.head, onChain: view });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
});

const PORT = process.env.PORT || 8790;
server.listen(PORT, () => console.log(`gateway listening on :${PORT}, audit records=${audit.records.length}, head=${audit.head}`));
export { server, audit };
