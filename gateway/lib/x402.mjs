// x402 payment leg using the official @x402/concordium package (exact
// scheme, V1 sponsored transactions): the server scheme builds payment
// requirements, the client scheme builds + sender-signs the sponsored
// transfer, and the facilitator (gateway account) verifies, co-signs as
// sponsor, submits, and waits for finalization. Asset: native CCD on
// Concordium testnet (PLT testnet issuance is a manual Concordium process
// with no public faucet — see README; the same flow settles PLTs by
// changing the asset in the price).
import { ExactConcordiumScheme as ServerScheme } from '@x402/concordium/exact/server';
import { ExactConcordiumScheme as FacilitatorScheme } from '@x402/concordium/exact/facilitator';
import { ExactConcordiumScheme as ClientScheme } from '@x402/concordium/exact/client';
import { CONCORDIUM_TESTNET_CAIP2, toConcordiumFacilitatorSigner } from '@x402/concordium';
import { AccountAddress } from '@concordium/web-sdk';
import { GATEWAY_ACCOUNT, signerFor } from './chain.mjs';
import { startRelay } from '../relay.mjs';

export const NETWORK = CONCORDIUM_TESTNET_CAIP2;
export const PRICE = { amount: '1000000', asset: 'CCD' }; // 1 CCD

let relayPort = null;
export async function ensureRelay() {
  if (relayPort) return relayPort;
  const { port } = await startRelay();
  relayPort = port;
  return port;
}

const serverScheme = new ServerScheme();
let facilitator = null;
export async function getFacilitator() {
  if (facilitator) return facilitator;
  const port = await ensureRelay();
  const signer = toConcordiumFacilitatorSigner(GATEWAY_ACCOUNT, signerFor(0), {
    host: '127.0.0.1', port, useTls: true, network: NETWORK,
  });
  facilitator = new FacilitatorScheme({ signer, requireFinalization: true, finalizationTimeoutMs: 90000 });
  return facilitator;
}

export async function buildRequirements() {
  const fac = await getFacilitator();
  const amount = await serverScheme.parsePrice(PRICE, NETWORK);
  const requirements = {
    scheme: 'exact', network: NETWORK, asset: amount.asset, amount: amount.amount,
    payTo: GATEWAY_ACCOUNT, maxTimeoutSeconds: 600, extra: {},
  };
  return serverScheme.enhancePaymentRequirements(requirements, {
    x402Version: 2, scheme: 'exact', network: NETWORK, extra: fac.getExtra(NETWORK),
  }, []);
}

export function paymentRequiredBody(requirements, resource) {
  return { x402Version: 2, error: 'payment required', resource, accepts: [requirements] };
}

// Client side (demo caller): build the x402 payment payload.
export async function createClientPayload(callerAccount, callerIdentityIndex, requirements) {
  const port = await ensureRelay();
  const scheme = new ClientScheme(
    { accountAddress: AccountAddress.fromBase58(callerAccount), signer: signerFor(callerIdentityIndex) },
    { grpcUrl: `127.0.0.1:${port}`, useTls: true },
  );
  const { payload } = await scheme.createPaymentPayload(2, requirements);
  return { x402Version: 2, accepted: requirements, payload };
}

export function encodePaymentHeader(paymentPayload) {
  return Buffer.from(JSON.stringify(paymentPayload)).toString('base64');
}
export function decodePaymentHeader(header) {
  return JSON.parse(Buffer.from(header, 'base64').toString('utf8'));
}

// Facilitator side: verify + settle. Returns {ok, tx, payer} or {ok:false, reason}.
export async function settlePayment(paymentPayload, requirements) {
  const fac = await getFacilitator();
  const v = await fac.verify(paymentPayload, requirements);
  if (!v.isValid) return { ok: false, reason: 'facilitator verify failed: ' + (v.invalidReason || 'unknown') };
  const s = await fac.settle(paymentPayload, requirements);
  if (!s.success) return { ok: false, reason: 'facilitator settle failed: ' + (s.errorReason || 'unknown') };
  return { ok: true, tx: s.transaction, payer: s.payer, amount: s.amount };
}
