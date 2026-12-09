// CONNECT relay: tunnels raw TCP through the sandbox egress proxy to the
// Concordium testnet gRPC endpoint. Retries CONNECT with backoff — the
// egress proxy intermittently answers 403, and a single failed CONNECT
// should not kill an otherwise healthy gRPC session setup.
import net from 'node:net';
const PROXY_URL = process.env.https_proxy || process.env.HTTPS_PROXY;

function attemptConnect(proxy, auth, targetHost, targetPort, clientSock, attempt) {
  const up = net.connect(Number(proxy.port || 3128), proxy.hostname, () => {
    up.write(`CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
  });
  let buf = Buffer.alloc(0);
  let established = false;
  const retry = (why) => {
    up.destroy();
    if (clientSock.destroyed) return;
    if (attempt >= 15) { console.error('[relay] giving up after', attempt, 'attempts:', why); clientSock.destroy(); return; }
    console.error('[relay] CONNECT attempt', attempt, 'failed:', why, '— retrying');
    setTimeout(() => attemptConnect(proxy, auth, targetHost, targetPort, clientSock, attempt + 1), 4000);
  };
  up.on('data', (d) => {
    if (established) { clientSock.write(d); return; }
    buf = Buffer.concat([buf, d]);
    const idx = buf.indexOf('\r\n\r\n');
    if (idx >= 0) {
      const head = buf.subarray(0, idx).toString();
      if (!/ 200 /.test(head)) { retry(head.split('\r\n')[0]); return; }
      established = true;
      const rest = buf.subarray(idx + 4);
      up.removeAllListeners('data');
      if (rest.length) clientSock.write(rest);
      clientSock.pipe(up); up.pipe(clientSock);
    }
  });
  up.on('error', (e) => { if (!established) retry(e.message); else clientSock.destroy(); });
  clientSock.on('error', () => up.destroy());
}

export function startRelay(targetHost = 'grpc.testnet.concordium.com', targetPort = 20000) {
  const proxy = new URL(PROXY_URL);
  const auth = Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64');
  const server = net.createServer((clientSock) => attemptConnect(proxy, auth, targetHost, targetPort, clientSock, 1));
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({ server, port: server.address().port })));
}
