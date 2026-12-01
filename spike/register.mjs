import { makeClient } from './client.mjs';
import { Transaction, buildBasicAccountSigner, ConcordiumHdWallet, AccountAddress, CcdAmount, Energy, Parameter, ReceiveName, ContractAddress, TransactionExpiry } from '@concordium/web-sdk';
import fs from 'node:fs';
const secret = JSON.parse(fs.readFileSync('wallet-secret.json','utf8'));
const acct = JSON.parse(fs.readFileSync('account.json','utf8'));
const build = JSON.parse(fs.readFileSync('register-build.json','utf8'));
const sender = AccountAddress.fromBase58(acct.address);
const signer = buildBasicAccountSigner(ConcordiumHdWallet.fromHex(secret.seedAsHex,'Testnet').getAccountSigningKey(0,0,0).toString('hex'));
const {client, server} = await makeClient();
const nonce = (await client.getNextAccountNonce(sender)).nonce;
const tx = Transaction.updateContract({amount: CcdAmount.zero(), address: ContractAddress.create(BigInt(build.contract_address.index), BigInt(build.contract_address.subindex)), receiveName: ReceiveName.fromString(build.receive_name), message: Parameter.fromHexString(build.parameter_hex)}, Energy.create(build.suggested_energy)).addMetadata({sender, nonce, expiry: TransactionExpiry.fromDate(new Date(Date.now()+3600_000))});
const hash = await client.sendTransaction(await Transaction.signAndFinalize(tx.build(), signer));
console.log('register tx:', hash.toString());
let summary;
for (let i=0;i<30;i++){ await new Promise(r=>setTimeout(r,8000)); const st = await client.getBlockItemStatus(hash).catch(()=>null); if (st?.status==='finalized'){ summary = st.outcome?.summary; console.log('finalized'); break; } }
console.log(JSON.stringify(summary,(k,v)=>typeof v==='bigint'?v.toString():v).slice(0,2500));
fs.writeFileSync('register-result.json', JSON.stringify({tx: hash.toString(), summary},(k,v)=>typeof v==='bigint'?v.toString():v,2));
server.close(); process.exit(0);
