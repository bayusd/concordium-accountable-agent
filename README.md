# Accountable Agent Gateway

**A paid agent service that only serves verified agents — and can prove, on-chain, every decision it made.**

Built for the **Concordium Trusted Agents Hackathon** (Encode Club). Runs on Concordium **testnet**.

## The problem

AI agents are starting to buy services from other agents over HTTP (x402). Two questions decide whether that market can be trusted:

1. **Who is calling?** An anonymous API key or a bare wallet address tells a service nothing about who is accountable when an agent misbehaves.
2. **What happened?** When a regulator, customer, or counterparty asks "show me your records", most agent services have nothing but mutable server logs. The EU AI Act (Art. 12) requires high-risk AI systems to keep automatic, tamper-evident records of their operation — agent services will be asked for the same.

## What this is

The **Accountable Agent Gateway** is a pay-per-request agent service (wallet/token risk checks) fronted by a gateway that, for every request:

1. **Verifies the caller on-chain** — the caller's agent must be registered in the Concordium Agent Registry (CIS-8004), be `Active`, and carry a valid **Verified by Concordium** badge (Agent Card hash matches the on-chain `metadata_hash`). Unregistered, revoked, or tampered-card callers are rejected before any work happens — and the rejection itself is recorded.
2. **Charges via x402 on Concordium** — the caller pays per request using the official `@x402/concordium` exact scheme: the caller builds and sender-signs a V1 sponsored transaction; the gateway, acting as facilitator, verifies it against the scheme's 9 rules, co-signs as sponsor (paying the CCD fee via Protocol 10 sponsored transactions), submits it, and waits for finalization. Settlement asset in this build is native CCD on testnet (see "Payment scope" below).
3. **Anchors an audit record on-chain** — every served *and rejected* request is appended to a hash-chained audit log; the chain head is anchored in the `audit-anchor` smart contract on Concordium testnet. Anyone can recompute the chain and compare it against the on-chain head (`view`), so records cannot be quietly rewritten after the fact.

The gateway itself is registered as a CIS-8004 agent (#1614), so callers can verify *us* the same way we verify them — accountability in both directions. An MCP server exposes the same checks (`check_agent`, `risk_check`, `audit_head`, `verify_audit_chain`) to agent frameworks. The service behind the gateway is a real token risk check over live DexScreener market data with transparent heuristic factors — no mocks.

## Concordium components used

| Component | How |
|---|---|
| **Agent Registry (CIS-8004)** | Gateway registered as agent #1614; demo caller registered as agent #2071; caller verification reads registry + badge state on testnet contract `<12802,0>` |
| **Verified by Concordium badge** | Badge check = on-chain status + Agent Card SHA-256 vs `metadata_hash` (REST `badge-check` / MCP `check_badge`) |
| **x402 payments** | `@x402/concordium` exact scheme — server scheme builds requirements, client scheme builds the payment, facilitator scheme verifies + settles |
| **Sponsored transactions (P10)** | Facilitator co-signs as sponsor and pays the CCD fee for every settlement |
| **MCP server** | Gateway tools for agent frameworks (`gateway/mcp-server.mjs`); registry reads via Concordium's Agent Registry MCP service |
| **Concordium ID layer** | Accounts created headlessly from protocol-level testnet identities; owners are identity-backed, not bare keys |
| **Smart contract (Rust)** | `audit-anchor` — hash-chain head anchoring with events (see `contracts/audit-anchor`) |

## Payment scope (honest)

Settlement in this build is **native CCD** through the official `@x402/concordium` exact scheme (the package supports CCD and PLT assets). Testnet PLT issuance is a manual Concordium process (issuance request form, no public PLT faucet), so a PLT-denominated demo could not be completed honestly in the hackathon window; switching the price asset to a PLT symbol (e.g. `EURR`) is a one-line change in `gateway/lib/x402.mjs` once a test PLT is issued. The demo transcript (`gateway/data/demo-output.txt`) records exactly which path each payment took.

## Evidence (Concordium testnet)

- **Gateway agent:** CIS-8004 #1614, badge `JyP9VMoEzRPJjvqhmRMvG`, `badge_valid: true` — https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9VMoEzRPJjvqhmRMvG?network=testnet
- **Caller agent:** CIS-8004 #2071, badge `JyP9UKcFXNiSVeMkPoRTB` — https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9UKcFXNiSVeMkPoRTB?network=testnet
- **Audit contract:** `<13196, 0>` — https://ccdexplorer.io/testnet/contract/13196/0
- **Demo anchor tx:** https://ccdexplorer.io/testnet/transaction/ae211836ca736de7fb21cd32c99376c69b34c6ed61eb665558d5d741b2bf5f88
- **x402 settlement txs:** https://ccdexplorer.io/testnet/transaction/53fd11e6fb8808b58116fc82832b5d92f55cd24ec71b62370aaf036510cc5dd0 · https://ccdexplorer.io/testnet/transaction/205fa878e8c2759c8bc15fcc7ecb3c5a21142953e1e41f791e06a69811954673
- **Demo video (≤3 min):** https://raw.githubusercontent.com/bayusd/concordium-accountable-agent/main/gateway/demo.mp4
- **Demo transcript + summary:** `gateway/data/demo-output.txt`, `gateway/data/demo-summary.json`
- **Audit log:** `gateway/data/audit-log.jsonl` (verify with `node gateway/verify.mjs`)

## Run it

```bash
cd gateway && npm install && node patch-x402.mjs   # patch only needed behind this VM's egress proxy
node server.mjs          # HTTP gateway on :8790
node demo.mjs            # end-to-end demo: reject -> 402 -> x402 pay -> serve -> anchor -> verify -> tamper
node verify.mjs          # standalone audit-chain verification vs on-chain anchor
node mcp-server.mjs      # MCP server (stdio)
```

Endpoints: `POST /risk-check` (badge + `x-payment` header), `GET /audit`, `GET /audit/verify`, `POST /anchor`, `GET /` status.

Keys are derived from a BIP39 seed stored locally in `spike/wallet-secret.json` (mode 600, gitignored — never committed). The spike that proved every testnet path (headless identity, contract deploy, registry registration) is documented in [`SPIKE.md`](SPIKE.md).

## Layout

```
gateway/                  HTTP gateway, x402 payment leg, MCP server, demo, verifier, video builder
gateway/lib/              badge gate, risk service, audit chain, chain access, x402 wiring
contracts/audit-anchor/   Rust smart contract (hash-chain head anchor)
spike/                    Testnet spike scripts (identity, deploy, registration)
agent-card.json           CIS-8004 Agent Card for the gateway (hosted bytes = registered hash)
caller-agent-card.json    CIS-8004 Agent Card for the demo caller agent
ARCHITECTURE.md           Gateway flow, trust model, path to production
```

## Path to production

1. **Identity:** swap the testnet identity provider for a real Concordium identity provider; humans verify once, agents inherit accountability. No UX change for callers.
2. **Payments:** mainnet PLT pricing per service (the x402 flow already supports PLT assets); facilitator runs as a hosted service taking a small percentage; sponsored transactions keep caller onboarding gasless.
3. **Services:** the gateway is service-agnostic — risk checks today; compliance screening, data lookups, and compute calls mount behind the same badge + payment + audit pipeline.
4. **Compliance product:** the anchored audit chain is exportable as an Article 12 record package (chain export + on-chain head proof + verifier), sold to agent operators who must prove what their agents did.
5. **Trust network:** every gateway that checks badges makes the registry more valuable; badge-gated services are the distribution loop.

## License

MIT
