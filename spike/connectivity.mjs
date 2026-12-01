import { makeClient } from './client.mjs';
const {client, server} = await makeClient();
const status = await client.getConsensusStatus();
console.log(JSON.stringify({bestBlock: status.bestBlock?.toString(), lastFinalizedBlock: status.lastFinalizedBlock?.toString(), bestBlockHeight: status.bestBlockHeight?.toString(), lastFinalizedBlockHeight: status.lastFinalizedBlockHeight?.toString(), genesisBlock: status.genesisBlock?.toString(), protocolVersion: status.protocolVersion?.toString(), genesisTime: status.genesisTime?.toString()}, null, 2));
const info = await client.getBlockInfo(status.lastFinalizedBlock);
console.log('BLOCK_INFO', JSON.stringify({blockHash: info.blockHash?.toString(), blockHeight: info.blockHeight?.toString(), blockSlotTime: info.blockSlotTime?.toString(), finalized: info.finalized, transactionCount: String(info.transactionCount)}, null, 2));
const ips = await client.getIdentityProviders(status.lastFinalizedBlock);
console.log('IPS', JSON.stringify(ips, (k,v)=> typeof v==='bigint'? v.toString(): v, 2).slice(0,2500));
server.close(); process.exit(0);
