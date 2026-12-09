// Standalone audit verifier: recompute the hash chain from the JSONL log
// and compare the head against the on-chain audit-anchor view().
// Usage: node verify.mjs [path-to-audit-log.jsonl]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRecords, verifyChain } from './lib/audit.mjs';
import { withClient, anchorView, EXPLORER } from './lib/chain.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const logPath = process.argv[2] || path.join(here, 'data', 'audit-log.jsonl');
const records = loadRecords(logPath);
const chain = verifyChain(records);
console.log('records:', records.length);
if (!chain.ok) {
  console.log(`CHAIN BROKEN at seq ${chain.brokenAt}: ${chain.why}`);
  process.exit(1);
}
console.log('chain recomputed OK, head:', chain.head);
const view = await withClient(anchorView);
console.log('on-chain view(): count =', view.count, 'last_hash =', view.lastHash);
console.log('contract:', `${EXPLORER}/contract/13196/0`);
if (chain.head === view.lastHash) {
  console.log('VERIFIED: local chain head matches the on-chain anchor.');
} else {
  console.log('MISMATCH: local head != on-chain anchor (log rewritten or anchor pending).');
  process.exit(1);
}
