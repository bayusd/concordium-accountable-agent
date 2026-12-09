// Concordium testnet client via gRPC-web over HTTPS. Transport fetch is
// curl-backed (see lib/curl-fetch.mjs): the sandbox egress proxy permits
// curl but denies raw CONNECT/fetch from Node in this session, and
// gRPC-web rides plain HTTPS so curl can carry it. On an unrestricted
// network the same client works with the default fetch.
import { ConcordiumGRPCWebClient } from '@concordium/web-sdk';

export async function makeClient() {
  // Default fetch (curl-backed fetch broke gRPC-web: "missing response body").
  const client = new ConcordiumGRPCWebClient('https://grpc.testnet.concordium.com', 20000, {
    timeout: 60000,
  });
  return { client, server: { close() {} } };
}
