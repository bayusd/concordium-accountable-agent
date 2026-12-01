import { makeClient } from './client.mjs';
import { AccountAddress, CcdAmount, Energy, Parameter, ReceiveName, ContractAddress } from '@concordium/web-sdk';
import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('contract.json','utf8'));
const acct = JSON.parse(fs.readFileSync('account.json','utf8'));
const {client, server} = await makeClient();
const caddr = ContractAddress.create(BigInt(c.contractIndex), BigInt(c.contractSubindex));
const info = await client.getInstanceInfo(caddr);
console.log('instance:', JSON.stringify(info,(k,v)=>typeof v==='bigint'?v.toString():v).slice(0,600));
for (const method of ['view']) {
  const res = await client.invokeContract({contract: caddr, method: ReceiveName.fromString('audit-anchor.'+method), amount: CcdAmount.zero(), parameter: Parameter.empty(), energy: Energy.create(10000), invoker: AccountAddress.fromBase58(acct.address)});
  console.log(method, JSON.stringify(res,(k,v)=> v instanceof Uint8Array? Buffer.from(v).toString('hex') : typeof v==='bigint'? v.toString(): v).slice(0,900));
  if (res.tag==='success'){ const rv=Buffer.from(Parameter.toHexString(res.returnValue),'hex'); console.log('DECODED count:', rv.readBigUInt64LE(0).toString(), 'hash:', rv.subarray(8,40).toString('hex'));
    const cj=JSON.parse(fs.readFileSync('contract.json','utf8')); cj.viewAfter={count: rv.readBigUInt64LE(0).toString(), hash: rv.subarray(8,40).toString('hex')}; fs.writeFileSync('contract.json', JSON.stringify(cj,null,2)); }
}
server.close(); process.exit(0);
