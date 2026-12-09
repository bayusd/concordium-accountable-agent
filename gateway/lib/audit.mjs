// Hash-chained audit log. Every gateway decision (served or rejected) is
// appended as one JSON line. Each record commits to the previous record's
// hash, so rewriting any past record breaks every later hash. The chain
// head is anchored on-chain in the audit-anchor contract (see anchor.mjs);
// anyone can recompute the chain and compare against the on-chain head.
import fs from 'node:fs';
import crypto from 'node:crypto';

export const GENESIS = '0'.repeat(64);

export function canonical(rec) {
  const { hash, ...rest } = rec;
  return JSON.stringify(rest, Object.keys(rest).sort());
}

export function recordHash(rec) {
  return crypto.createHash('sha256').update(rec.prev + ':' + canonical(rec)).digest('hex');
}

export class AuditLog {
  constructor(path) {
    this.path = path;
    this.records = [];
    if (fs.existsSync(path)) {
      for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
        if (line.trim()) this.records.push(JSON.parse(line));
      }
    }
  }
  get head() {
    return this.records.length ? this.records[this.records.length - 1].hash : GENESIS;
  }
  append({ caller, badge, decision, reason, request, result, payment }) {
    const rec = {
      seq: this.records.length + 1,
      ts: new Date().toISOString(),
      caller: caller ?? null,
      badge: badge ?? null,
      decision,
      reason: reason ?? null,
      requestHash: crypto.createHash('sha256').update(JSON.stringify(request ?? {})).digest('hex'),
      resultHash: result ? crypto.createHash('sha256').update(JSON.stringify(result)).digest('hex') : null,
      payment: payment ?? null,
      prev: this.head,
    };
    rec.hash = recordHash(rec);
    this.records.push(rec);
    fs.appendFileSync(this.path, JSON.stringify(rec) + '\n');
    return rec;
  }
}

// Recompute the whole chain. Returns {ok, count, head} or the first broken seq.
export function verifyChain(records) {
  let prev = GENESIS;
  for (const rec of records) {
    if (rec.prev !== prev) return { ok: false, brokenAt: rec.seq, why: 'prev link mismatch' };
    if (recordHash(rec) !== rec.hash) return { ok: false, brokenAt: rec.seq, why: 'record hash mismatch (record was modified)' };
    prev = rec.hash;
  }
  return { ok: true, count: records.length, head: prev };
}

export function loadRecords(path) {
  return fs.readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}
