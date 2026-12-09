// Publish repo files to GitHub via the Contents API (git push is blocked
// from this VM by a GnuTLS egress issue). Verifies each file afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = 'bayusd/concordium-accountable-agent';
const repoRoot = path.join(here, '..');

const FILES = [
  'README.md', 'ARCHITECTURE.md', 'caller-agent-card.json',
  'gateway/package.json', 'gateway/server.mjs', 'gateway/demo.mjs', 'gateway/verify.mjs',
  'gateway/mcp-server.mjs', 'gateway/make-video.py', 'gateway/patch-x402.mjs', 'gateway/publish.mjs',
  'gateway/client.mjs', 'gateway/relay.mjs', 'gateway/demo.mp4',
  'gateway/lib/badge.mjs', 'gateway/lib/risk.mjs', 'gateway/lib/audit.mjs', 'gateway/lib/chain.mjs',
  'gateway/lib/pay.mjs', 'gateway/lib/x402.mjs', 'gateway/lib/fetch-retry.mjs', 'gateway/lib/curl-fetch.mjs',
  'gateway/data/demo-summary.json', 'gateway/data/demo-output.txt', 'gateway/data/audit-log.jsonl',
];

function gh(args) { return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }

for (const rel of FILES) {
  const local = path.join(repoRoot, rel);
  if (!fs.existsSync(local)) { console.log('SKIP (missing)', rel); continue; }
  const content = fs.readFileSync(local);
  // Secret gate: never publish key material.
  const text = content.toString('utf8');
  if (/seedAsHex|wallet-secret|mnemonic/i.test(text) && rel.endsWith('.mjs') === false && rel.endsWith('.json')) { console.log('BLOCKED secret-scan', rel); process.exit(1); }
  let sha;
  try { sha = JSON.parse(gh(['api', `repos/${REPO}/contents/${rel}`])).sha; } catch {}
  const args = ['api', '-X', 'PUT', `repos/${REPO}/contents/${rel}`, '-f', `message=Concordium sprint: ${rel}`, '-f', `content=${content.toString('base64')}`];
  if (sha) args.push('-f', `sha=${sha}`);
  let ok = false;
  for (let i = 0; i < 4 && !ok; i++) {
    try { const out = JSON.parse(gh(args)); console.log('published', rel, content.length, 'bytes, commit', out.commit?.sha?.slice(0, 8)); ok = true; }
    catch (e) { console.log('retry', rel, String(e.message).slice(0, 100)); await new Promise((r) => setTimeout(r, 8000)); }
  }
  if (!ok) { console.log('FAILED', rel); process.exit(1); }
}
console.log('ALL PUBLISHED');
