import { makeClient } from './client.mjs';
import { AccountAddress } from '@concordium/web-sdk';
import fs from 'node:fs';
const {address} = JSON.parse(fs.readFileSync('account.json','utf8'));
const {client, server} = await makeClient();
for (let i=0;i<12;i++){
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address));
  console.log(new Date().toISOString(), 'amount microCCD:', info.accountAmount.toString(), 'nonce:', info.accountNonce.toString());
  if (info.accountAmount > 0n) break;
  await new Promise(r=>setTimeout(r,10000));
}
server.close(); process.exit(0);
