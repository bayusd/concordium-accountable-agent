// curl-backed fetch. The sandbox egress proxy only permits curl from this
// background session (raw CONNECT/fetch from Node is denied), so all HTTPS
// traffic — registry badge-check, DexScreener, and the gRPC-web transport —
// goes through curl subprocesses. Returns a minimal Response-like object
// (status, ok, headers.get, text(), json(), arrayBuffer()).
import { spawn } from 'node:child_process';

export function curlFetch(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-sS', '--max-time', '60', '-D', '-', '-o', '-', '-w', '\n__HTTP_STATUS__:%{http_code}'];
    const method = opts.method || 'GET';
    if (method !== 'GET') args.push('-X', method);
    const headers = opts.headers || {};
    const hdrEntries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers);
    for (const [k, v] of hdrEntries) args.push('-H', `${k}: ${v}`);
    let bodyBuf = null;
    if (opts.body !== undefined && opts.body !== null) {
      if (typeof opts.body === 'string') bodyBuf = Buffer.from(opts.body);
      else if (opts.body instanceof URLSearchParams) { bodyBuf = Buffer.from(opts.body.toString()); args.push('-H', 'Content-Type: application/x-www-form-urlencoded'); }
      else bodyBuf = Buffer.from(opts.body);
      args.push('--data-binary', '@-');
    }
    args.push(String(url));
    const proc = spawn('curl', args);
    const chunks = [];
    proc.stdout.on('data', (d) => chunks.push(d));
    proc.stderr.on('data', () => {});
    proc.on('error', reject);
    proc.on('close', (code) => {
      const raw = Buffer.concat(chunks);
      const marker = raw.lastIndexOf('\n__HTTP_STATUS__:');
      if (code !== 0 || marker < 0) return reject(new Error('curl failed code ' + code));
      const status = parseInt(raw.subarray(marker + 17).toString(), 10);
      const headBody = raw.subarray(0, marker);
      // Split headers (possibly multiple header blocks from redirects/proxy)
      let idx = headBody.lastIndexOf('\r\n\r\n');
      let headerText = '', body = headBody;
      if (idx >= 0 && headBody.subarray(0, 5).toString() === 'HTTP/') {
        headerText = headBody.subarray(0, idx).toString();
        body = headBody.subarray(idx + 4);
      }
      const hdrMap = new Map();
      for (const line of headerText.split('\r\n')) {
        const c = line.indexOf(':');
        if (c > 0) hdrMap.set(line.slice(0, c).trim().toLowerCase(), line.slice(c + 1).trim());
      }
      resolve({
        status, ok: status >= 200 && status < 300,
        headers: {
          get: (k) => hdrMap.get(k.toLowerCase()) ?? null,
          has: (k) => hdrMap.has(k.toLowerCase()),
          entries: () => hdrMap.entries(),
          keys: () => hdrMap.keys(),
          forEach: (cb) => hdrMap.forEach((v, k) => cb(v, k)),
        },
        text: async () => body.toString('utf8'),
        json: async () => JSON.parse(body.toString('utf8')),
        arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
      });
    });
    if (bodyBuf) proc.stdin.end(bodyBuf); else proc.stdin.end();
  });
}

// Install as global fetch (used by the gRPC-web transport and any lib code).
export function installCurlFetch() {
  globalThis.fetch = curlFetch;
}
