// Headless Concordium testnet identity issuance (no browser wallet).
// Flow (verified 2026-12-01 against the live testnet services):
//   1. createIdentityRequest (V1) from seed via @concordium/web-sdk
//   2. GET https://id-service.testnet.concordium.com/api/v1/identity?scope=identity&response_type=code
//      &redirect_uri=ConcordiumRedirectToken&state={"idObjectRequest":...}
//      NOTE: the wallet-proxy metadata issuanceStart says /api/v0/identity, but V1 requests
//      must go to /api/v1/identity (v0 returns 400 "Malformed request" for V1 states).
//   3. 302 -> id-verifier attribute form; POST /api/submit with test attributes
//   4. 302 -> /api/v1/identity/create/<idCredPubHash>?expiry=YYYYMM
//   5. 302 -> ConcordiumRedirectToken#code_uri=.../api/v1/identity/<hash>
//   6. GET code_uri -> {status:"done", token:{identityObject}}
import { makeClient } from './client.mjs';
import { createIdentityRequest } from '@concordium/web-sdk';
import fs from 'node:fs';
const identityIndex = Number(process.argv[2] ?? 0);
const secret = JSON.parse(fs.readFileSync('wallet-secret.json','utf8'));
const ipData = JSON.parse(fs.readFileSync('ip_info.json','utf8'));
const entry = ipData.find(e=>e.ipInfo.ipIdentity===0);
const {client, server} = await makeClient();
const globalContext = await client.getCryptographicParameters();
server.close();
const arThreshold = Math.min(Object.keys(entry.arsInfos).length - 1, 255);
const request = createIdentityRequest({ ipInfo: entry.ipInfo, globalContext, arsInfos: entry.arsInfos, arThreshold, seed: secret.seedAsHex, net: 'Testnet', identityIndex });
const params = new URLSearchParams({ scope:'identity', response_type:'code', redirect_uri:'ConcordiumRedirectToken', state: JSON.stringify({idObjectRequest: request}) });
let url = `https://id-service.testnet.concordium.com/api/v1/identity?${params.toString()}`;
let res = await fetch(url, { redirect:'manual' });
console.log('step2 status', res.status);
let loc = res.headers.get('location'); if (!loc) throw new Error('no redirect from IP: '+(await res.text()).slice(0,200));
// verifier form
res = await fetch(loc); const html = await res.text();
const grab = (n)=>{ const m = html.match(new RegExp(`name="${n}"[^>]*value="([^"]*)"`)) || html.match(new RegExp(`value="([^"]*)"[^>]*name="${n}"`)); return m?m[1]:''; };
const form = new URLSearchParams({
  id_cred_pub: grab('id_cred_pub'), endpoint_version:'v1', id_cred_pub_signature: grab('id_cred_pub_signature'),
  expiry:'2030-01', firstName:'Test', lastName:'Agent', sex:'0', dob:'19900101',
  countryOfResidence:'ID', nationality:'ID', idDocType:'1', idDocNo:'TEST123456', idDocIssuer:'ID',
  idDocIssuedAt:'20200101', idDocExpiresAt:'20300101', nationalIdNo:'TESTNID123', taxIdNo:'TESTTAX123',
});
res = await fetch('https://id-verifier.testnet.concordium.com/api/submit', { method:'POST', body: form, redirect:'manual' });
console.log('step3 status', res.status);
loc = res.headers.get('location'); if (!loc) throw new Error('no redirect from verifier');
res = await fetch(loc, { redirect:'manual' });
console.log('step4 status', res.status);
loc = res.headers.get('location') || '';
const codeUri = loc.split('#code_uri=')[1]; if (!codeUri) throw new Error('no code_uri in: '+loc.slice(0,200));
res = await fetch(codeUri); const out = await res.json();
console.log('step6 status', out.status);
if (out.status !== 'done') throw new Error('identity not done: '+JSON.stringify(out).slice(0,300));
const file = identityIndex===0 ? 'identity.json' : `identity-${identityIndex}.json`;
fs.writeFileSync(file, JSON.stringify({identityObject: out.token.identityObject, ipIdentity:0, identityIndex},null,2), {mode:0o600}); fs.chmodSync(file,0o600);
console.log('saved', file);
process.exit(0);
