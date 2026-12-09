// Payment leg: x402-style HTTP 402 challenge flow on Concordium testnet.
//
// The gateway answers an unpaid (but badge-verified) request with HTTP 402
// and a payment requirement (scheme "exact", asset CCD on testnet, amount,
// payTo, nonce). The caller settles by sending a CCD transfer to the
// gateway account and retries with the transaction hash in the
// `x-payment` header; the gateway verifies the finalized transaction
// on-chain (recipient, sender, amount, single-use) before serving.
//
// Honest scope note (also in README): settlement here is a native CCD
// transfer verified on-chain. The @x402/concordium exact scheme settles
// Protocol-Level Tokens with the facilitator co-signing as fee sponsor;
// this build implements the same challenge/verify/serve flow with CCD
// settlement and additionally demonstrates a Protocol-10 sponsored
// transaction (gateway sponsors the caller's settlement fee) in the demo.
// PLT settlement via @x402/concordium is the production upgrade path.
import { verifyCcdPayment, GATEWAY_ACCOUNT } from './chain.mjs';

export const PRICE_MICRO_CCD = 1_000_000; // 1 CCD per request (testnet)
export const NETWORK_ID = 'ccd:4221332d34e1694168c2a0c0b3fd0f27'; // Concordium testnet CAIP-2

export function paymentChallenge({ nonce, resource }) {
  return {
    x402Version: 2,
    error: 'payment required',
    resource,
    accepts: [
      {
        scheme: 'exact',
        network: NETWORK_ID,
        asset: 'CCD',
        amount: String(PRICE_MICRO_CCD),
        payTo: GATEWAY_ACCOUNT,
        nonce,
        maxTimeoutSeconds: 600,
        extra: { settlement: 'native CCD transfer on Concordium testnet, verified on-chain by tx hash' },
      },
    ],
  };
}

export async function verifyPayment(client, txHash, { payer, usedTxHashes }) {
  if (!txHash) return { ok: false, reason: 'no payment tx presented' };
  if (usedTxHashes.has(txHash)) return { ok: false, reason: 'payment tx already consumed (replay)' };
  const v = await verifyCcdPayment(client, txHash, { payer, minMicroCcd: PRICE_MICRO_CCD });
  if (!v.ok) return v;
  return { ok: true, txHash, amountMicroCcd: v.amountMicroCcd, from: v.from };
}
