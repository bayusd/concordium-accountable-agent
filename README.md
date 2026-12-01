# Accountable Agent Gateway

**A paid agent service that only serves verified agents — and can prove, on-chain, every decision it made.**

Built for the **Concordium Trusted Agents Hackathon** (Encode Club). Runs on Concordium **testnet**.

## The problem

AI agents are starting to buy services from other agents over HTTP (x402). Two questions decide whether that market can be trusted:

1. **Who is calling?** An anonymous API key or a bare wallet address tells a service nothing about who is accountable when an agent misbehaves.
2. **What happened?** When a regulator, customer, or counterparty asks "show me your records", most agent services have nothing but mutable server logs. The EU AI Act (Art. 12) requires high-risk AI systems to keep automatic, tamper-evident records of their operation — agent services will be asked for the same.

## What this is

The **Accountable Agent Gateway** is a pay-per-request agent service (wallet/token risk checks) fronted by a gateway that, for every request:

1. **Verifies the caller on-chain** — the caller's agent must be registered in the Concordium Agent Registry (CIS-8004), be `Active`, and carry a valid **Verified by Concordium** badge (Agent Card hash matches the on-chain `metadata_hash`). Unregistered, revoked, or tampered-card callers are rejected before any work happens.
2. **Charges via x402 on Concordium** — the caller pays per request using the x402 exact scheme on Concordium (`@x402/concordium`): the caller signs a Protocol-Level Token transfer naming the facilitator as sponsor; the facilitator co-signs and pays the CCD fee via Protocol 10 **sponsored transactions**. Callers never need CCD to pay.
3. **Anchors an audit record on-chain** — every served *and rejected* request is appended to a hash-chained audit log; the chain head is anchored in the `audit-anchor` smart contract on Concordium testnet. Anyone can recompute the chain and compare it against the on-chain head (`view`), so records cannot be quietly rewritten after the fact.

The gateway itself is registered as a CIS-8004 agent, so callers can verify *us* the same way we verify them — accountability in both directions. An MCP server exposes the same checks (`check_agent`, `audit_head`, …) to agent frameworks.

## Concordium components used

| Component | How |
|---|---|
| **Agent Registry (CIS-8004)** | Gateway registered as an agent NFT; caller verification reads `agentOf` / badge state on testnet contract `<12802,0>` |
| **Verified by Concordium badge** | Badge check = on-chain status + Agent Card SHA-256 vs `metadata_hash` (MCP `check_badge` / REST `badge-check`) |
| **CIS-8 External Key Registry** | Optional: link a caller's Ethereum key to its Concordium owner (`<12801,0>`), so EVM agents are verifiable too |
| **x402 payments** | `@x402/concordium` exact scheme; PLT settlement on testnet |
| **Sponsored transactions (P10)** | Facilitator sponsors the CCD fee for x402 settlement and for audit-anchor writes |
| **MCP server** | Gateway tools for agent frameworks; registry reads via Concordium's Agent Registry MCP service |
| **Concordium ID layer** | Accounts are created from protocol-level identities (testnet IP); owners are identity-backed, not bare keys |
| **Smart contract (Rust)** | `audit-anchor` — hash-chain head anchoring with events (see `contracts/audit-anchor`) |

## Status (spike, 1 Dec 2026)

Proven end-to-end on testnet — see [`SPIKE.md`](SPIKE.md) and the `spike/` scripts:

- ✅ SDK connectivity to testnet gRPC (`grpc.testnet.concordium.com:20000`), protocol v10
- ✅ Headless testnet identity issuance + account creation (no browser wallet), faucet-funded with 20,000 CCD
  - Gateway account: `4m17a7SSsHwbAZStF4jz4xQcX5ZHuw6q73rvhE3yKcnfTmTgZc`
- ✅ `audit-anchor` contract built with `cargo-concordium` 5.0.0, deployed and exercised:
  - Module: `028a79fb0791f80c6f01677390b7748ad80a4f0926b893d2bf3bc6a50abbcc78`
  - Instance: `<13196, 0>` — `view` returns `count=1`, head hash of the first anchored record
- ✅ Agent Registry testnet contracts verified live (CIS-8004 `<12802,0>`, CIS-8 `<12801,0>`); MCP tool surface enumerated
- ✅ **Gateway registered as CIS-8004 agent #1614** (badge `JyP9VMoEzRPJjvqhmRMvG`, Active) — register tx `f9b63d55…`, badge pinned via `setAgentURI` tx `2d313d24…`; verify: https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9VMoEzRPJjvqhmRMvG?network=testnet
- ✅ Caller demo account funded: `3BMP2fx9LNxWh93Ytunot2GSbVrqESNNPaYKAeHBwADZKiudfh` (20,000 CCD)
- 🔨 Build phase (2–9 Dec): gateway service, x402 charge flow, caller demo agent, audit-chain verifier, MCP server, demo video

Explorer links (CCDExplorer testnet):

- Gateway account: https://ccdexplorer.io/testnet/account/4m17a7SSsHwbAZStF4jz4xQcX5ZHuw6q73rvhE3yKcnfTmTgZc
- Audit-anchor contract: https://ccdexplorer.io/testnet/contract/13196/0
- Module deploy tx: https://ccdexplorer.io/testnet/transaction/ab2556a84998f7f0b3d78f773623c88bf95a02aa27b42fcb1e9934c39c7d4b4c

## Layout

```
contracts/audit-anchor/   Rust smart contract (hash-chain head anchor)
spike/                    Testnet spike scripts (connectivity, account creation, deploy)
agent-card.json           CIS-8004 Agent Card for the gateway (hosted bytes = registered hash)
ARCHITECTURE.md           Gateway flow, trust model, path to production
```

## Run the spike

```bash
cd spike && npm install
node connectivity.mjs     # consensus status + latest finalized block
node issuance.mjs 0       # headless testnet identity (writes identity.json, mode 600)
node deploy-account2.mjs 0  # credential deployment -> funded-ready account
node deploy-contract.mjs  # deploy + init audit-anchor, anchor one record, view it back
```

Keys are derived from a BIP39 seed stored locally in `wallet-secret.json` (mode 600, gitignored — never committed).

## License

MIT
