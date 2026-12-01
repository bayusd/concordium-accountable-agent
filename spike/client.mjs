import { startRelay } from './relay.mjs';
import { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';
import { credentials } from '@grpc/grpc-js';
export async function makeClient(){
  const {server, port} = await startRelay();
  // Prevent grpc-js from trying to proxy the loopback connection
  for (const k of ['https_proxy','HTTPS_PROXY','http_proxy','HTTP_PROXY','all_proxy','ALL_PROXY']) delete process.env[k];
  const creds = credentials.createSsl(null, null, null, { checkServerIdentity: () => undefined });
  const client = new ConcordiumGRPCNodeClient('127.0.0.1', port, creds, { timeout: 30000 });
  return {client, server};
}
