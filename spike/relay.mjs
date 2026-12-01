import net from 'node:net';
const PROXY_URL = process.env.https_proxy || process.env.HTTPS_PROXY;
export function startRelay(targetHost='grpc.testnet.concordium.com', targetPort=20000){
  const proxy = new URL(PROXY_URL);
  const auth = Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString('base64');
  const server = net.createServer((clientSock)=>{
    const up = net.connect(Number(proxy.port||3128), proxy.hostname, ()=>{
      up.write(`CONNECT ${targetHost}:${targetPort} HTTP/1.1\r\nHost: ${targetHost}:${targetPort}\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`);
    });
    let buf = Buffer.alloc(0); let established=false;
    up.on('data',(d)=>{
      if(established){ clientSock.write(d); return; }
      buf = Buffer.concat([buf,d]);
      const idx = buf.indexOf('\r\n\r\n');
      if(idx>=0){
        const head = buf.subarray(0,idx).toString();
        console.error('[relay] CONNECT resp:', head.split('\r\n')[0]);
        if(!/ 200 /.test(head)){ clientSock.destroy(); up.destroy(); return; }
        established=true;
        const rest = buf.subarray(idx+4);
        up.removeAllListeners('data');
        if(rest.length) clientSock.write(rest);
        clientSock.pipe(up); up.pipe(clientSock);
      }
    });
    up.on('error',(e)=>{console.error('[relay] up error', e.message); clientSock.destroy();});
    clientSock.on('error',()=>up.destroy());
  });
  return new Promise((res)=>server.listen(0,'127.0.0.1',()=>res({server, port: server.address().port})));
}
