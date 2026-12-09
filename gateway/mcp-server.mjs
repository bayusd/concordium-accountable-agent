// MCP server (stdio, JSON-RPC 2.0) exposing the gateway to agent
// frameworks: check_agent, risk_check, audit_head, verify_audit_chain.
// risk_check enforces the same badge gate as the HTTP service.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { verifyCaller } from './lib/badge.mjs';
import { riskCheck } from './lib/risk.mjs';
import { AuditLog, verifyChain } from './lib/audit.mjs';
import { withClient, anchorView } from './lib/chain.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const AUDIT_PATH = process.env.AUDIT_PATH || path.join(here, 'data', 'audit-log.jsonl');
fs.mkdirSync(path.dirname(AUDIT_PATH), { recursive: true });
const audit = new AuditLog(AUDIT_PATH);

const TOOLS = [
  { name: 'check_agent', description: 'Check whether a Concordium account (optionally presenting a CIS-8004 badge token address) is a verified agent with a valid Verified by Concordium badge.', inputSchema: { type: 'object', properties: { account: { type: 'string' }, badge: { type: 'string' } }, required: ['account'] } },
  { name: 'risk_check', description: 'Wallet/token risk check (live DexScreener data, heuristic score with factors). Caller must present a valid badge; the decision is written to the hash-chained audit log. Payment settlement is handled by the HTTP gateway x402 flow.', inputSchema: { type: 'object', properties: { caller: { type: 'string' }, badge: { type: 'string' }, tokenAddress: { type: 'string' }, query: { type: 'string' } }, required: ['caller'] } },
  { name: 'audit_head', description: 'Current audit hash-chain head and record count, plus the on-chain anchor view.', inputSchema: { type: 'object', properties: {} } },
  { name: 'verify_audit_chain', description: 'Recompute the audit hash chain and compare its head with the on-chain audit-anchor contract view().', inputSchema: { type: 'object', properties: {} } },
];

async function callTool(name, args = {}) {
  if (name === 'check_agent') return verifyCaller({ account: args.account, badge: args.badge });
  if (name === 'risk_check') {
    const verdict = await verifyCaller({ account: args.caller, badge: args.badge });
    if (!verdict.ok) {
      const rec = audit.append({ caller: args.caller, badge: args.badge ?? null, decision: 'REJECTED', reason: verdict.reason, request: { tokenAddress: args.tokenAddress ?? null, query: args.query ?? null } });
      return { served: false, reason: verdict.reason, auditReceipt: { seq: rec.seq, recordHash: rec.hash } };
    }
    const result = await riskCheck({ tokenAddress: args.tokenAddress, query: args.query });
    const rec = audit.append({ caller: args.caller, badge: verdict.tokenAddress, decision: 'SERVED', reason: 'badge valid (MCP, payment via HTTP x402 flow)', request: { tokenAddress: args.tokenAddress ?? null, query: args.query ?? null }, result });
    return { served: true, result, auditReceipt: { seq: rec.seq, recordHash: rec.hash, chainHead: audit.head } };
  }
  if (name === 'audit_head') {
    const view = await withClient(anchorView);
    return { records: audit.records.length, head: audit.head, onChain: view };
  }
  if (name === 'verify_audit_chain') {
    const chain = verifyChain(audit.records);
    const view = await withClient(anchorView);
    return { chain, onChain: view, verdict: chain.ok && chain.head === view.lastHash ? 'VERIFIED' : 'MISMATCH' };
  }
  throw new Error('unknown tool ' + name);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const reply = (result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  const fail = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message } }) + '\n');
  try {
    if (msg.method === 'initialize') return reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'accountable-agent-gateway', version: '1.0.0' } });
    if (msg.method === 'tools/list') return reply({ tools: TOOLS });
    if (msg.method === 'tools/call') {
      const out = await callTool(msg.params.name, msg.params.arguments);
      return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] });
    }
    if (msg.method === 'ping') return reply({});
    return fail('method not found: ' + msg.method);
  } catch (e) { return fail(e.message); }
});
