// Sandbox transport patch for @x402/concordium: its internal gRPC client
// uses credentials.createSsl() with hostname verification, which cannot
// traverse this VM's egress proxy (the client must connect to a local
// CONNECT relay, whose TLS endpoint name differs). Relaxing server-identity
// checking keeps TLS encryption to the real node (the relay is a dumb TCP
// tunnel) while allowing the connection. On an unrestricted network this
// patch is unnecessary — point the schemes at grpc.testnet.concordium.com
// directly instead. Run after `npm install`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, 'node_modules', '@x402', 'concordium', 'dist', 'esm');
let patched = 0;
for (const f of fs.readdirSync(dir)) {
  if (!f.endsWith('.mjs')) continue;
  const p = path.join(dir, f);
  const src = fs.readFileSync(p, 'utf8');
  if (src.includes('credentials.createSsl()')) {
    fs.writeFileSync(p, src.replaceAll('credentials.createSsl()', 'credentials.createSsl(null, null, null, { checkServerIdentity: () => undefined })'));
    patched++;
    console.log('patched', f);
  }
}
console.log(patched ? `x402 transport patch applied (${patched} files)` : 'nothing to patch (already applied?)');
