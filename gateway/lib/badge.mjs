// Caller verification against the Concordium Agent Registry (CIS-8004).
// Uses the registry's public badge-check REST endpoint, which reads the
// on-chain agent state (status, owner, metadata_hash) and fetches the
// hosted Agent Card to compare its SHA-256 against the on-chain hash.
import { fetchRetry } from './fetch-retry.mjs';
const BASE = 'https://agent-registry-mcp.concordium.com/v1/badge-check';

export async function badgeCheckByBadge(badgeTokenAddress, network = 'testnet') {
  const res = await fetchRetry(`${BASE}/${badgeTokenAddress}?network=${network}`);
  if (!res.ok) throw new Error(`badge-check HTTP ${res.status}`);
  const j = await res.json();
  return {
    ok: j.badge_valid === true,
    tokenId: j.token_id,
    tokenAddress: j.token_address,
    owner: j.on_chain?.owner_account,
    status: j.on_chain?.status,
    checks: j.checks,
    issues: j.issues ?? [],
    raw: j,
  };
}

export async function badgeCheckByAccount(account, network = 'testnet') {
  const res = await fetchRetry(`${BASE}/${account}?network=${network}`);
  if (!res.ok) throw new Error(`badge-check HTTP ${res.status}`);
  const j = await res.json();
  const agents = j.agents ?? [];
  const valid = agents.filter((a) => a.badge_valid === true);
  return {
    ok: valid.length > 0,
    agentCount: j.agent_count ?? agents.length,
    validAgents: valid.map((a) => ({ tokenId: a.token_id, tokenAddress: a.token_address })),
    reason:
      valid.length > 0
        ? 'valid badge found for account'
        : (j.agent_count ?? 0) === 0
          ? 'account has no registered agent in the CIS-8004 registry'
          : 'account has registered agents but none with a valid badge',
    raw: j,
  };
}

// Full caller gate: the caller presents a badge (token address) and its
// account. The badge must be valid AND owned by the presenting account.
export async function verifyCaller({ account, badge }) {
  if (!account) return { ok: false, reason: 'no caller account presented' };
  if (badge) {
    const b = await badgeCheckByBadge(badge);
    if (!b.ok) return { ok: false, reason: `badge ${badge} is not valid`, detail: b.issues };
    if (b.owner !== account)
      return { ok: false, reason: `badge owner ${b.owner} does not match caller account ${account}` };
    return { ok: true, tokenId: b.tokenId, tokenAddress: b.tokenAddress, owner: b.owner, checks: b.checks };
  }
  const byAcct = await badgeCheckByAccount(account);
  if (!byAcct.ok) return { ok: false, reason: byAcct.reason };
  return { ok: true, ...byAcct.validAgents[0], owner: account };
}
