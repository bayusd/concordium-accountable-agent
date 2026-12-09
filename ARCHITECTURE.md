# Architecture — Accountable Agent Gateway

## One request, end to end

```
Caller agent                     Gateway                        Concordium testnet
     |                              |                                    |
     |  1. POST /risk-check         |                                    |
     |  (badge / token address,     |                                    |
     |   signed challenge)          |                                    |
     |----------------------------->|  2. Verify caller                  |
     |                              |---- agentOf / check_badge ------->| CIS-8004 <12802,0>
     |                              |     Active? card hash matches?     | Agent Registry MCP
     |                              |     owner == signer?               |
     |  3. 402 Payment Required     |                                    |
     |<-----------------------------|     (x402 exact, CCD price)        |
     |  4. Signed CCD transfer      |                                    |
     |  (facilitator = sponsor)     |                                    |
     |----------------------------->|  5. Facilitator verifies +         |
     |                              |---- settles (sponsored tx) ------>| P10 sponsored tx
     |                              |  6. Run risk check                 |
     |                              |  7. Append audit record:           |
     |                              |     H_n = SHA256(H_{n-1} || rec)   |
     |                              |---- anchor(H_n) ------------------>| audit-anchor <13196,0>
     |  8. 200 + result +           |                                    |
     |     audit receipt (n, H_n,   |                                    |
     |     anchor tx hash)          |                                    |
     |<-----------------------------|                                    |
```

Rejections follow the same path minus payment/service: the rejection (reason code, caller badge, timestamp) is itself an audit record and is anchored. A gateway that only logs successes can hide its refusals; this one cannot.

## Trust decisions

### Caller verification (before payment)

- The caller identifies by its CIS-2 token address (badge) or owner account and proves control by signing a gateway-issued challenge with the owner account key (Concordium message signing; verified against on-chain credential keys).
- The gateway checks, via the Agent Registry MCP service and direct contract reads:
  - agent exists (`agentOf` / `agent_by_token_address`), status is `Active` (not `Revoked`),
  - `check_badge` passes: the hosted Agent Card's SHA-256 equals the on-chain `metadata_hash`,
  - the challenge signer is the agent's current owner (or a CIS-8-linked external key via `agentByExternalReference` for EVM-native callers).
- Any failure → `403` with a machine-readable reason, and an anchored rejection record. Registry unreachable → `503` (fail closed, still anchored as a rejection with reason `registry_unavailable`).

### Payment (x402 on Concordium)

- Price is quoted in native CCD via the x402 exact scheme (PLT assets supported by the same flow; testnet PLT issuance is manual, see README) (`@x402/concordium` server + facilitator roles).
- The caller builds and sender-signs a V1 sponsored transfer naming the facilitator as **sponsor**; the facilitator verifies the payload against the scheme 9 rules, co-signs, pays the CCD fee, and submits (Protocol 10 sponsored transactions). With a PLT price asset the caller needs no CCD balance at all.
- Settlement is final before service execution (Concordium finality ~2 blocks). The payment tx hash is bound into the audit record, so "paid but not served" and "served but not paid" are both detectable after the fact.

### Audit anchoring (EU AI Act Art. 12 angle)

- Each record contains: sequence number, timestamp, caller badge + owner, request hash (not the raw payload — data minimization), decision (served/rejected + reason), payment tx hash (if any), result hash.
- Records are hash-chained: `H_n = SHA256(H_{n-1} || canonical(record_n))`. The head `H_n` and count are anchored by calling `anchor` on the `audit-anchor` contract, which stores `(count, last_hash)` and emits an `Anchored` event. Only the gateway's owner account may anchor.
- Anchoring cadence: every record in the demo (testnet fees are free); in production, batch-anchor every N records or T seconds with the same chain semantics — the contract interface does not change.
- Verification is permissionless: fetch the log, recompute the chain, compare `(count, head)` with the contract's `view`. The demo ships this verifier as a CLI and as an MCP tool.
- Art. 12 asks for automatic recording that allows tracing a system's functioning over its lifetime. The chain + anchor gives exactly that: completeness (count), ordering (chain), and tamper-evidence (on-chain head), without putting personal data on-chain.

### The gateway's own accountability

- The gateway is itself a CIS-8004 agent (`accountable-agent-gateway`) with a published Agent Card listing its skills, endpoints, and payment wallet (`agentWallet` metadata). Callers verify the gateway before paying it — the same badge check, in the other direction.
- The audit-anchor contract owner is the gateway's identity-backed account; anchoring rights are therefore tied to the same accountable owner as the agent registration.

## Components

| Piece | Tech | Notes |
|---|---|---|
| Gateway HTTP service | Node.js + `@concordium/web-sdk` | Challenge issuance, badge verification, x402 server middleware, risk-check service, audit writer |
| x402 facilitator | `@x402/concordium` facilitator role | Sponsors CCD fees; holds a CCD float for sponsorship |
| Audit contract | Rust, `concordium-std` 11, `cargo-concordium` 5.0.0 | `contracts/audit-anchor` — owner-gated `anchor`, public `view`, `Anchored` events |
| Registry reads | Agent Registry MCP (`agent-registry-mcp.concordium.com/mcp`) + direct gRPC contract reads | MCP for badge/card checks; gRPC for `agentOf` cross-checks |
| MCP server (ours) | MCP over HTTP/stdio | Tools: `check_agent`, `risk_check` (paid), `audit_head`, `verify_audit_chain` |
| Caller demo agent | Node.js script | Registered testnet agent that calls the gateway, pays, and verifies its audit receipt |

## Path to production

1. **Mainnet identity**: replace the testnet IP with a production identity provider (real KYC for the operating company); account creation code is unchanged (same credential flow, different IP + genesis).
2. **Registry**: register on mainnet CIS-8004 `<10082,0>` / CIS-8 `<10081,0>`; host the Agent Card on a stable domain; pin the badge with `setAgentURI` after mint.
3. **Payments**: price in a production PLT stablecoin; run the facilitator with a monitored CCD sponsorship float and per-caller rate limits; keep the exact-scheme verification rules from `@x402/concordium`.
4. **Audit**: batch anchoring (e.g. every 100 records / 60 s), log replication to WORM storage, and a public verifier endpoint. Record schema versioned; request payloads stay off-chain (hashes only).
5. **Operations**: key custody via HSM/KMS for the gateway owner + sponsor accounts (the spike's file-based seed is testnet-only), alerting on anchor lag, and a published incident process — rejections and outages are already in the audit chain by design.
6. **Compliance mapping**: Art. 12 record-keeping (this system), Art. 13 transparency (public Agent Card + audit verifier), Art. 14 human oversight (owner-gated anchoring + revocation path via CIS-8004 `revoke`).

## What is deliberately not claimed

- The risk-check service is a real but simple heuristic scorer for the demo; the contribution is the accountable wrapper (verification + payment + audit), not a novel risk model.
- Testnet identities are issued without real-world verification; the production identity step is a provider swap, not new code, but it is a real operational step.
