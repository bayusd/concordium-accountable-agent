import { makeClient } from './client.mjs';
import { mcpCall } from './mcp-call.mjs';
import { Transaction, buildBasicAccountSigner, ConcordiumHdWallet, AccountAddress, CcdAmount, Energy, Parameter, ReceiveName, ContractAddress, TransactionExpiry } from '@concordium/web-sdk';
import fs from 'node:fs';
const secret = JSON.parse(fs.readFileSync('wallet-secret.json','utf8'));
const acct = JSON.parse(fs.readFileSync('account.json','utf8'));
const badge = JSON.parse(fs.readFileSync('badge-build.json','utf8'));
const build = await mcpCall('build_set_agent_uri', { network:'testnet', token_id:'1614', agent_uri:'https://raw.githubusercontent.com/bayusd/concordium-accountable-agent/main/agent-card.json', metadata_hash_hex: badge.metadata_hash_hex, sender: acct.address });
console.log('build:', JSON.stringify(build).slice(0,500));
const sender = AccountAddress.fromBase58(acct.address);
const signer = buildBasicAccountSigner(ConcordiumHdWallet.fromHex(secret.seedAsHex,'Testnet').getAccountSigningKey(0,0,0).toString('hex'));
const {client, server} = await makeClient();
const nonce = (await client.getNextAccountNonce(sender)).nonce;
const tx = Transaction.updateContract({amount: CcdAmount.zero(), address: ContractAddress.create(BigInt(build.contract_address.index), BigInt(build.contract_address.subindex)), receiveName: ReceiveName.fromString(build.receive_name), message: Parameter.fromHexString(build.parameter_hex)}, Energy.create(build.suggested_energy ?? 30000)).addMetadata({sender, nonce, expiry: TransactionExpiry.fromDate(new Date(Date.now()+3600_000))});
const hash = await client.sendTransaction(await Transaction.signAndFinalize(tx.build(), signer));
console.log('setAgentURI tx:', hash.toString());
for (let i=0;i<30;i++){ await new Promise(r=>setTimeout(r,8000)); const st = await client.getBlockItemStatus(hash).catch(()=>null); if (st?.status==='finalized'){ console.log('finalized', JSON.stringify(st.outcome?.summary?.transactionType)); break; } }
fs.writeFileSync('set-uri-result.json', JSON.stringify({tx: hash.toString(), newHash: badge.metadata_hash_hex},null,2));
server.close(); process.exit(0);
