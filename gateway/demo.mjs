// End-to-end demo: unbadged caller rejected -> badged caller pays via a
// Protocol-10 sponsored transaction -> served a real risk check -> audit
// chain anchored on-chain -> verification passes -> tampered copy fails.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Transaction, AccountAddress, CcdAmount, TransactionExpiry } from '@concordium/web-sdk';
import { withClient, signerFor, sendAndWait, GATEWAY_ACCOUNT, CALLER_ACCOUNT, EXPLORER } from './lib/chain.mjs';
import { verifyChain, loadRecords } from './lib/audit.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const AUDIT_PATH = path.join(here, 'data', 'audit-log.jsonl');
const SPIKE = path.join(here, '..', '..', '..', 'spike');

const callerAgent = JSON.parse(fs.readFileSync(path.join(SPIKE, 'caller-agent.json'), 'utf8'));
const unbadged = JSON.parse(fs.readFileSync(path.join(SPIKE, 'account-2.json'), 'utf8')).address;

const lines = [];
function say(s = '') { console.log(s); lines.push(s); }
function step(n, title) { say(`\n=== STEP ${n}: ${title} ===`); }

async function post(p, body, headers = {}) {
  const res = await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
async function get(p) { const res = await fetch(BASE + p); return { status: res.status, json: await res.json() }; }

// Sponsored settlement: caller signs the transfer, the gateway (facilitator
// role) co-signs as sponsor and pays the CCD fee (Protocol 10). Falls back
// to a plain transfer if sponsorship is rejected, and says so.
async function paySponsored(amountMicroCcd) {
  return withClient(async (client) => {
    const sender = AccountAddress.fromBase58(CALLER_ACCOUNT);
    const sponsorAddr = AccountAddress.fromBase58(GATEWAY_ACCOUNT);
    const nonce = (await client.getNextAccountNonce(sender)).nonce;
    const base = Transaction.transfer({ amount: CcdAmount.fromMicroCcd(BigInt(amountMicroCcd)), toAddress: sponsorAddr })
      .addMetadata({ sender, nonce, expiry: TransactionExpiry.fromDate(new Date(Date.now() + 3600_000)) });
    try {
      let tx = base.addSponsor(sponsorAddr, 1).build();
      tx = await Transaction.sign(tx, signerFor(1));
      tx = await Transaction.sponsor(tx, signerFor(0));
      const fin = Transaction.finalize(tx);
      const hash = await client.sendTransaction(fin);
      const hashStr = hash.toString();
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 6000));
        const st = await client.getBlockItemStatus(hash).catch(() => null);
        if (st?.status === 'finalized') return { hash: hashStr, sponsored: true, summary: st.outcome?.summary };
      }
      throw new Error('sponsored tx not finalized');
    } catch (e) {
      say('sponsored attempt failed (' + e.message.slice(0, 160) + ') — falling back to plain transfer');
      const nonce2 = (await client.getNextAccountNonce(sender)).nonce;
      const tx2 = Transaction.transfer({ amount: CcdAmount.fromMicroCcd(BigInt(amountMicroCcd)), toAddress: sponsorAddr })
        .addMetadata({ sender, nonce: nonce2, expiry: TransactionExpiry.fromDate(new Date(Date.now() + 3600_000)) });
      const r = await sendAndWait(client, tx2, signerFor(1), 'pay');
      return { hash: r.hash, sponsored: false, summary: r.summary };
    }
  });
}

// Boot gateway with a fresh demo audit log.
fs.mkdirSync(path.dirname(AUDIT_PATH), { recursive: true });
if (fs.existsSync(AUDIT_PATH)) fs.renameSync(AUDIT_PATH, AUDIT_PATH + '.prev-' + Date.now());
const serverProc = spawn('node', ['server.mjs'], { cwd: here, env: { ...process.env, PORT: String(PORT), AUDIT_PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
serverProc.stdout.on('data', (d) => process.stdout.write('[gateway] ' + d));
serverProc.stderr.on('data', (d) => process.stderr.write('[gateway!] ' + d));
await new Promise((r) => setTimeout(r, 2500));

const summary = {};
try {
  step(0, 'Gateway status — registered agent + audit contract');
  const st = await get('/');
  say(JSON.stringify(st.json, null, 2));

  step(1, 'UNBADGED caller tries to buy a risk check');
  say(`caller (no CIS-8004 agent): ${unbadged}`);
  const r1 = await post('/risk-check', { caller: unbadged, tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' });
  say(`HTTP ${r1.status}: ${JSON.stringify(r1.json, null, 2)}`);
  summary.unbadged = { caller: unbadged, httpStatus: r1.status, reason: r1.json.reason, auditSeq: r1.json.auditReceipt?.seq };

  step(2, 'BADGED caller requests without payment -> HTTP 402 challenge');
  say(`caller: ${CALLER_ACCOUNT}  agent #${callerAgent.tokenId}  badge: ${callerAgent.tokenAddress}`);
  say(`badge verify: https://agent-registry-mcp.concordium.com/v1/badge-check/${callerAgent.tokenAddress}?network=testnet`);
  const r2 = await post('/risk-check', { caller: CALLER_ACCOUNT, badge: callerAgent.tokenAddress, tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' });
  say(`HTTP ${r2.status}: ${JSON.stringify(r2.json, null, 2)}`);
  summary.challenge = r2.json; summary.challengeAgent = callerAgent.tokenId;

  step(3, 'Caller pays via x402 (@x402/concordium exact, CCD) — facilitator sponsors the fee');
  const { createClientPayload, encodePaymentHeader } = await import('./lib/x402.mjs');
  const requirements = r2.json.accepts[0];
  let payHeader1, pay1;
  try {
    const payload = await createClientPayload(CALLER_ACCOUNT, 1, requirements);
    payHeader1 = encodePaymentHeader(payload);
    say('x402 client built + sender-signed the V1 sponsored transfer (facilitator = gateway).');
    say('facilitator will verify (9 rules), co-sign as sponsor, submit, wait for finalization.');
    pay1 = { via: 'x402' };
  } catch (e) {
    say('x402 client payload failed (' + e.message.slice(0, 160) + ') — falling back to direct sponsored transfer');
    pay1 = await paySponsored(1_000_000);
    payHeader1 = pay1.hash;
    say(`settlement tx: ${pay1.hash} sponsored: ${pay1.sponsored}`);
  }

  step(4, 'Caller retries with x402 payment -> SERVED (USDC on Base)');
  const r3 = await post('/risk-check', { caller: CALLER_ACCOUNT, badge: callerAgent.tokenAddress, tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' }, { 'x-payment': payHeader1 });
  if (pay1.via === 'x402') {
    const rec = r3.json.auditReceipt;
    const logNow = await get('/audit');
    const served = logNow.json.records.find((x) => x.seq === rec?.seq);
    pay1 = { tx: served?.payment?.txHash, sponsored: true, via: served?.payment?.via };
    say(`settlement tx (facilitator-submitted): ${pay1.tx}`);
    say(`explorer: ${EXPLORER}/transaction/${pay1.tx}`);
  }
  summary.payment1 = { tx: pay1.tx ?? pay1.hash, sponsored: pay1.sponsored, via: pay1.via, explorer: `${EXPLORER}/transaction/${pay1.tx ?? pay1.hash}` };
  say(`HTTP ${r3.status}: ${JSON.stringify(r3.json, null, 2)}`);
  summary.served1 = { httpStatus: r3.status, riskScore: r3.json.result?.riskScore, riskBand: r3.json.result?.riskBand, auditSeq: r3.json.auditReceipt?.seq };

  step(5, 'Second paid request — a thin-liquidity token (search: PEPE)');
  let payHeader2, pay2;
  try {
    const payload2 = await createClientPayload(CALLER_ACCOUNT, 1, requirements);
    payHeader2 = encodePaymentHeader(payload2);
    pay2 = { via: 'x402' };
  } catch (e) {
    say('x402 payload failed (' + e.message.slice(0, 120) + ') — direct sponsored transfer');
    pay2 = await paySponsored(1_000_000);
    payHeader2 = pay2.hash;
  }
  const r4 = await post('/risk-check', { caller: CALLER_ACCOUNT, badge: callerAgent.tokenAddress, query: 'PEPE' }, { 'x-payment': payHeader2 });
  if (pay2.via === 'x402') {
    const logNow = await get('/audit');
    const served = logNow.json.records.find((x) => x.seq === r4.json.auditReceipt?.seq);
    pay2 = { tx: served?.payment?.txHash, sponsored: true, via: served?.payment?.via };
    say(`settlement tx: ${pay2.tx}  explorer: ${EXPLORER}/transaction/${pay2.tx}`);
  }
  say(`HTTP ${r4.status}: ${JSON.stringify(r4.json, null, 2)}`);
  summary.payment2 = { tx: pay2.tx ?? pay2.hash, sponsored: pay2.sponsored, via: pay2.via };
  summary.served2 = { httpStatus: r4.status, riskScore: r4.json.result?.riskScore, riskBand: r4.json.result?.riskBand, auditSeq: r4.json.auditReceipt?.seq };

  step(6, 'Anchor the audit-chain head on-chain');
  const anch = await post('/anchor', {});
  say(JSON.stringify(anch.json, null, 2));
  summary.anchor = anch.json;

  step(7, 'Verify: recompute chain vs on-chain anchor');
  const v = await get('/audit/verify');
  say(JSON.stringify(v.json, null, 2));
  summary.verify = v.json;

  step(8, 'Tamper test: rewrite one past record in a copy -> verification must fail');
  const tamperedPath = path.join(here, 'data', 'audit-log.tampered.jsonl');
  const recs = loadRecords(AUDIT_PATH);
  recs[0] = { ...recs[0], reason: 'rewritten by attacker: caller was actually fine' };
  fs.writeFileSync(tamperedPath, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const tv = verifyChain(loadRecords(tamperedPath));
  say('tampered chain verification: ' + JSON.stringify(tv));
  summary.tamper = tv;

  step(9, 'Audit log (every decision, hash-chained)');
  const log = await get('/audit');
  for (const r of log.json.records) say(`#${r.seq} ${r.decision} caller=${r.caller?.slice(0, 10)}… reason="${r.reason}" hash=${r.hash.slice(0, 16)}… prev=${r.prev.slice(0, 16)}…`);
  summary.auditHead = log.json.head;
  summary.auditRecords = log.json.records.length;

  say('\n=== DEMO SUMMARY ===');
  say(JSON.stringify(summary, null, 2));
} finally {
  serverProc.kill();
  fs.writeFileSync(path.join(here, 'data', 'demo-summary.json'), JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(here, 'data', 'demo-output.txt'), lines.join('\n'));
}
