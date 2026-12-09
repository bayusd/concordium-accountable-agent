// Token risk-check service — real market data from the DexScreener public
// API, scored with transparent heuristics. No mocks: every factor below is
// computed from the live pair data returned for the queried token.
import { fetchRetry } from './fetch-retry.mjs';
const DEX = 'https://api.dexscreener.com/latest/dex';

export async function fetchTokenPairs(address) {
  const res = await fetchRetry(`${DEX}/tokens/${address}`);
  if (!res.ok) throw new Error(`DexScreener HTTP ${res.status}`);
  const j = await res.json();
  return j.pairs ?? [];
}

export async function searchPairs(query) {
  const res = await fetchRetry(`${DEX}/search?q=${encodeURIComponent(query)}`);
  if (!res.ok) throw new Error(`DexScreener HTTP ${res.status}`);
  const j = await res.json();
  return j.pairs ?? [];
}

// Heuristic risk score 0..100 (higher = riskier). Factors are returned so
// the caller can see exactly why the score landed where it did.
export function scorePair(pair, now = Date.now()) {
  const factors = [];
  let score = 0;
  const add = (points, label, value) => { score += points; factors.push({ label, value, points }); };

  const liq = pair.liquidity?.usd ?? 0;
  if (liq < 1000) add(35, 'liquidity under $1k', liq);
  else if (liq < 10000) add(25, 'liquidity under $10k', liq);
  else if (liq < 100000) add(12, 'liquidity under $100k', liq);
  else if (liq < 1000000) add(4, 'liquidity under $1M', liq);
  else add(0, 'deep liquidity', liq);

  const vol24 = pair.volume?.h24 ?? 0;
  if (vol24 < 100) add(20, '24h volume under $100', vol24);
  else if (vol24 < 10000) add(10, '24h volume under $10k', vol24);
  else if (vol24 < 100000) add(4, '24h volume under $100k', vol24);
  else add(0, 'healthy 24h volume', vol24);

  const ageDays = pair.pairCreatedAt ? (now - pair.pairCreatedAt) / 86400000 : null;
  if (ageDays === null) add(10, 'pair age unknown', null);
  else if (ageDays < 1) add(20, 'pair younger than 1 day', +ageDays.toFixed(2));
  else if (ageDays < 7) add(12, 'pair younger than 7 days', +ageDays.toFixed(2));
  else if (ageDays < 30) add(5, 'pair younger than 30 days', +ageDays.toFixed(1));
  else add(0, 'established pair', +ageDays.toFixed(1));

  const ch24 = pair.priceChange?.h24 ?? 0;
  if (Math.abs(ch24) > 100) add(12, 'extreme 24h price move', ch24);
  else if (Math.abs(ch24) > 50) add(7, 'large 24h price move', ch24);
  else if (Math.abs(ch24) > 25) add(3, 'notable 24h price move', ch24);
  else add(0, 'stable 24h price', ch24);

  const buys = pair.txns?.h24?.buys ?? 0, sells = pair.txns?.h24?.sells ?? 0;
  const totalTx = buys + sells;
  if (totalTx < 10) add(8, 'very few 24h transactions', totalTx);
  else if (sells > buys * 3) add(6, 'sell-heavy flow (sells > 3x buys)', { buys, sells });
  else add(0, 'balanced flow', { buys, sells });

  const fdv = pair.fdv ?? 0;
  if (fdv > 0 && liq > 0 && fdv / liq > 100) add(8, 'FDV/liquidity ratio above 100', +(fdv / liq).toFixed(1));
  else add(0, 'FDV/liquidity ratio sane', liq > 0 ? +(fdv / liq).toFixed(2) : null);

  score = Math.min(100, score);
  const band = score >= 70 ? 'HIGH' : score >= 40 ? 'MEDIUM' : score >= 15 ? 'LOW-MEDIUM' : 'LOW';
  return { score, band, factors };
}

export async function riskCheck({ tokenAddress, query }) {
  const pairs = tokenAddress ? await fetchTokenPairs(tokenAddress) : await searchPairs(query);
  if (!pairs.length)
    return { found: false, verdict: 'UNKNOWN', note: 'no DEX pairs found for this token — treat as unverifiable' };
  const best = [...pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
  const { score, band, factors } = scorePair(best);
  return {
    found: true,
    token: { symbol: best.baseToken?.symbol, name: best.baseToken?.name, address: best.baseToken?.address },
    pair: {
      chain: best.chainId, dex: best.dexId, pairAddress: best.pairAddress, url: best.url,
      priceUsd: best.priceUsd, liquidityUsd: best.liquidity?.usd, volume24hUsd: best.volume?.h24,
      fdvUsd: best.fdv, priceChange24h: best.priceChange?.h24,
      pairCreatedAt: best.pairCreatedAt ? new Date(best.pairCreatedAt).toISOString() : null,
    },
    pairsConsidered: pairs.length,
    riskScore: score,
    riskBand: band,
    factors,
    dataSource: 'DexScreener public API (live)',
    checkedAt: new Date().toISOString(),
  };
}
