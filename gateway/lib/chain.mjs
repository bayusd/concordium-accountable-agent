// Concordium testnet chain access for the gateway: audit-anchor reads and
// writes, payment verification, and PLT helpers. Signers are derived from
// the local HD seed file (mode 600, gitignored, never printed).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeClient } from '../client.mjs';
import {
  Transaction, buildBasicAccountSigner, ConcordiumHdWallet, AccountAddress,
  CcdAmount, Energy, Parameter, ReceiveName, ContractAddress, TransactionExpiry,
} from '@concordium/web-sdk';

const here = path.dirname(fileURLToPath(import.meta.url));
const SECRET_PATH = process.env.CCD_SECRET_PATH || path.join(here, '..', '..', '..', 'spike', 'wallet-secret.json');

export const GATEWAY_ACCOUNT = '4m17a7SSsHwbAZStF4jz4xQcX5ZHuw6q73rvhE3yKcnfTmTgZc';
export const CALLER_ACCOUNT = '3BMP2fx9LNxWh93Ytunot2GSbVrqESNNPaYKAeHBwADZKiudfh';
export const ANCHOR_CONTRACT = { index: 13196n, subindex: 0n };
export const EXPLORER = 'https://ccdexplorer.io/testnet';

export function signerFor(identityIndex) {
  const secret = JSON.parse(fs.readFileSync(SECRET_PATH, 'utf8'));
  const key = ConcordiumHdWallet.fromHex(secret.seedAsHex, 'Testnet').getAccountSigningKey(0, identityIndex, 0);
  return buildBasicAccountSigner(key.toString('hex'));
}

export async function withClient(fn) {
  const { client, server } = await makeClient();
  try { return await fn(client); } finally { server.close(); }
}

async function meta(client, sender) {
  const n = await client.getNextAccountNonce(sender);
  return { sender, nonce: n.nonce, expiry: TransactionExpiry.fromDate(new Date(Date.now() + 3600_000)) };
}

export async function sendAndWait(client, tx, signer, label) {
  const signed = await Transaction.signAndFinalize(tx.build(), signer);
  const hash = await client.sendTransaction(signed);
  const hashStr = hash.toString();
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 6000));
    const st = await client.getBlockItemStatus(hash).catch(() => null);
    if (st?.status === 'finalized') return { hash: hashStr, summary: st.outcome?.summary, status: st };
  }
  throw new Error(`${label} tx ${hashStr} not finalized in time`);
}

// Read audit-anchor view(): {count, last_hash}
export async function anchorView(client) {
  const caddr = ContractAddress.create(ANCHOR_CONTRACT.index, ANCHOR_CONTRACT.subindex);
  const res = await client.invokeContract({
    contract: caddr, method: ReceiveName.fromString('audit-anchor.view'),
    amount: CcdAmount.zero(), parameter: Parameter.empty(), energy: Energy.create(10000),
    invoker: AccountAddress.fromBase58(GATEWAY_ACCOUNT),
  });
  if (res.tag !== 'success') throw new Error('view invoke failed: ' + JSON.stringify(res).slice(0, 300));
  const rv = Buffer.from(Parameter.toHexString(res.returnValue), 'hex');
  return { count: rv.readBigUInt64LE(0).toString(), lastHash: rv.subarray(8, 40).toString('hex') };
}

// Anchor the current audit-chain head. Owner-gated in the contract; the
// gateway account is the contract owner.
export async function anchorHead(client, headHashHex) {
  const sender = AccountAddress.fromBase58(GATEWAY_ACCOUNT);
  const tx = Transaction.updateContract({
    amount: CcdAmount.zero(),
    address: ContractAddress.create(ANCHOR_CONTRACT.index, ANCHOR_CONTRACT.subindex),
    receiveName: ReceiveName.fromString('audit-anchor.anchor'),
    message: Parameter.fromHexString(headHashHex),
  }, Energy.create(20000)).addMetadata(await meta(client, sender));
  return sendAndWait(client, tx, signerFor(0), 'anchor');
}

// Verify a finalized transaction is a CCD transfer of >= minMicroCcd to the
// gateway account from the expected payer. Returns the parsed evidence.
export async function verifyCcdPayment(client, txHash, { payer, minMicroCcd }) {
  const st = await client.getBlockItemStatus(txHash).catch(() => null);
  if (!st || st.status !== 'finalized') return { ok: false, reason: 'payment tx not finalized' };
  const s = st.outcome?.summary;
  const t = s?.transfer ?? s?.accountTransfer ?? null;
  const amount = t?.amount?.value ?? t?.amount ?? s?.amount;
  const to = t?.to?.address ?? t?.to ?? s?.to;
  const from = t?.from?.address ?? t?.from ?? s?.from;
  const amt = amount !== undefined ? BigInt(amount.toString()) : 0n;
  const toStr = typeof to === 'string' ? to : to?.toString?.();
  const fromStr = typeof from === 'string' ? from : from?.toString?.();
  if (toStr !== GATEWAY_ACCOUNT) return { ok: false, reason: `payment recipient ${toStr} is not the gateway`, summary: s };
  if (payer && fromStr !== payer) return { ok: false, reason: `payment sender ${fromStr} != caller ${payer}`, summary: s };
  if (amt < BigInt(minMicroCcd)) return { ok: false, reason: `payment ${amt} microCCD below price ${minMicroCcd}`, summary: s };
  return { ok: true, amountMicroCcd: amt.toString(), from: fromStr, to: toStr, summaryType: s?.type };
}
