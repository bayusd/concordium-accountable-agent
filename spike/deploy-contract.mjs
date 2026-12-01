import { makeClient } from './client.mjs';
import { Transaction, buildBasicAccountSigner, ConcordiumHdWallet, AccountAddress, CcdAmount, Energy, Parameter, ContractName, ReceiveName, EntrypointName, ContractAddress, TransactionExpiry, ModuleReference } from '@concordium/web-sdk';
import fs from 'node:fs'; import crypto from 'node:crypto';
const secret = JSON.parse(fs.readFileSync('wallet-secret.json','utf8'));
const acct = JSON.parse(fs.readFileSync('account.json','utf8'));
const sender = AccountAddress.fromBase58(acct.address);
const signer = buildBasicAccountSigner(ConcordiumHdWallet.fromHex(secret.seedAsHex,'Testnet').getAccountSigningKey(0,0,0).toString('hex'));
const {client, server} = await makeClient();
async function sendAndWait(tx, label){
  const signed = await Transaction.signAndFinalize(tx.build(), signer);
  const hash = await client.sendTransaction(signed);
  console.log(label, 'tx:', hash.toString());
  for (let i=0;i<36;i++){
    await new Promise(r=>setTimeout(r,8000));
    const st = await client.getBlockItemStatus(hash).catch(e=>null);
    if (st?.status==='finalized'){
      const summary = st.outcome?.summary;
      console.log(label, 'finalized. summary type:', summary?.type);
      return {hash: hash.toString(), summary, st};
    }
  }
  throw new Error(label+' not finalized');
}
async function meta(){ const n = await client.getNextAccountNonce(sender); return {sender, nonce: n.nonce, expiry: TransactionExpiry.fromDate(new Date(Date.now()+3600_000))}; }
// 1. Deploy module
const wasm = fs.readFileSync('../contracts/audit-anchor/audit-anchor.wasm.v1');
console.log('wasm bytes:', wasm.length);
const dep = process.env.MODULE_REF ? {hash: process.env.DEPLOY_TX||'reused', summary:{moduleDeployed:{contents: process.env.MODULE_REF}}} : await sendAndWait(Transaction.deployModule({source: new Uint8Array(wasm)}).addMetadata(await meta()), 'DEPLOY');
console.log('deploy summary:', JSON.stringify(dep.summary,(k,v)=>typeof v==='bigint'?v.toString():v).slice(0,800));
const moduleRefHex = dep.summary?.moduleDeployed?.contents?.toString() || dep.summary?.moduleDeployed?.moduleRef?.toString();
console.log('moduleRef:', moduleRefHex);
const moduleRef = ModuleReference.fromHexString(moduleRefHex);
// 2. Init contract
const init = await sendAndWait(Transaction.initContract({amount: CcdAmount.zero(), moduleRef, initName: ContractName.fromString('audit-anchor'), param: Parameter.empty()}, Energy.create(20000)).addMetadata(await meta()), 'INIT');
console.log('init summary:', JSON.stringify(init.summary,(k,v)=>typeof v==='bigint'?v.toString():v).slice(0,1200));
const addr = init.summary?.contractInitialized?.address || init.summary?.address;
const caddr = ContractAddress.create(addr.index, addr.subindex ?? 0n);
console.log('contract address:', JSON.stringify({index: caddr.index.toString(), subindex: caddr.subindex.toString()}));
// 3. View (read-only invoke)
async function view(){
  const res = await client.invokeContract({contract: caddr, method: ReceiveName.fromString('audit-anchor.view'), amount: CcdAmount.zero(), parameter: Parameter.empty(), energy: Energy.create(10000), invoker: sender});
  console.log('invoke view tag:', res.tag);
  const rv = res.returnValue ? Buffer.from(Parameter.toHexString(res.returnValue),'hex') : Buffer.alloc(0);
  const count = rv.length>=8 ? rv.readBigUInt64LE(0).toString() : '?';
  const hash = rv.length>=40 ? rv.subarray(8,40).toString('hex') : rv.toString('hex');
  console.log('VIEW count:', count, 'last_hash:', hash);
  return {count, hash};
}
await view();
// 4. Anchor a record hash
const recordHash = crypto.createHash('sha256').update('accountable-agent-gateway spike record #1').digest('hex');
console.log('record hash:', recordHash);
const anch = await sendAndWait(Transaction.updateContract({amount: CcdAmount.zero(), address: caddr, receiveName: ReceiveName.fromString('audit-anchor.anchor'), message: Parameter.fromHexString(recordHash)}, Energy.create(20000)).addMetadata(await meta()), 'ANCHOR');
console.log('anchor summary:', JSON.stringify(anch.summary,(k,v)=>typeof v==='bigint'?v.toString():v).slice(0,1200));
const v2 = await view();
const out = { moduleRef: moduleRefHex, deployTx: dep.hash, initTx: init.hash, anchorTx: anch.hash, contractIndex: caddr.index.toString(), contractSubindex: caddr.subindex.toString(), recordHash, viewAfter: v2 };
fs.writeFileSync('contract.json', JSON.stringify(out,null,2));
console.log('CONTRACT_JSON', JSON.stringify(out));
server.close(); process.exit(0);
