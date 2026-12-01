# Concordium Spike — Accountable Agent Gateway

**Date:** 1 Dec 2026 (WIB evening) · **Hackathon:** Concordium Trusted Agents (Encode Club), final deadline 9 Dec 2026 23:59 UTC, target submit **8 Dec**
**Verdict: GO.** Every testnet path the build needs is proven working end-to-end: SDK connectivity, headless identity + funded accounts, contract build/deploy/call, Agent Registry registration + badge pinning (badge re-verification pending only GitHub CDN cache refresh of the pinned card — see §5).

## 1. Versions & endpoints (verified live)

| Item | Value |
|---|---|
| Node.js | v24.22.1 |
| `@concordium/web-sdk` | 12.1.0 (npm, `~/workspace/concordium/spike/`) |
| Rust | cargo/rustc 1.100.0 (`~/.cargo/bin`), targets `wasm32-unknown-unknown` + `wasm32v1-none` |
| `cargo-concordium` | 5.0.0 **prebuilt binary** (Concordium/concordium-smart-contract-tools release `releases/cargo-concordium/5.0.0`, asset `cargo-concordium-x86_64-unknown-linux-gnu`) at `~/workspace/concordium/tools/cargo-concordium` — invoke as `cargo concordium …` with tools dir on PATH |
| `concordium-std` | 11.0.0 (crates.io) |
| Testnet gRPC | `grpc.testnet.concordium.com:20000` (TLS, gRPC v2 + gRPC-web), protocol version **10** |
| Genesis hash | `4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796` (CAIP-2 prefix `ccd:4221332d34e1694168c2a0c0b3fd0f27`) |
| Wallet proxy | `https://wallet-proxy.testnet.concordium.com` — `GET /v0/ip_info`, faucet `PUT /v0/testnetGTUDrop/<addr>` |
| Testnet IP | `https://id-service.testnet.concordium.com` (ipIdentity 0), verifier `https://id-verifier.testnet.concordium.com` |
| Agent Registry MCP | `https://agent-registry-mcp.concordium.com/mcp` (JSON-RPC tools/call, no auth; network per-call `testnet`/`mainnet`) + REST `/v1/badge-check/{badge\|account}` |
| Registry indexer | `https://agent-registry-indexer.concordium.com` |
| Registry contracts (testnet) | CIS-8004 `<12802,0>` module `0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb` · CIS-8 `<12801,0>` module `3236c12fade1b559935906df2e0e43a372234eac5d40599d6e6cb12cdd6b9afd` (mainnet: 10082/10081) |
| Explorer | CCDExplorer `https://ccdexplorer.io/testnet/…` (account/contract/transaction paths verified) |

**Connectivity proof** (`spike/connectivity.mjs`): consensus status — best block height 51,546,144, last finalized `c171ebf0aaaeef69e96a23ee8af2b6205c8c22c34d7f0b3c77fd12c93e516640`, protocol 10.

**VM networking gotcha (important for build phase):** direct gRPC to `:20000` fails from this VM (egress proxy; grpc-js ignores proxy env, undici fetch to :20000 times out, curl works). Working path: a local CONNECT relay (`spike/relay.mjs`) that tunnels raw TCP through the egress proxy to `grpc.testnet.concordium.com:20000`, with grpc-js pointed at `127.0.0.1:<relay>` + `checkServerIdentity: () => undefined` and proxy env vars deleted after relay start (`spike/client.mjs`). All spike scripts use `makeClient()` from `client.mjs`. Relay bug to remember: remove the CONNECT-response `data` listener before `pipe()` or TLS corrupts ("bad record mac").

## 2. Testnet accounts — headless, funded ✅

No browser wallet needed. Full flow scripted in `spike/issuance.mjs` + `spike/deploy-account2.mjs`:

1. BIP39 mnemonic (24 words) → seed; `ConcordiumHdWallet` (Testnet) derives idCredSec/prfKey/blinding + account keys. Seed stored in `~/workspace/concordium/spike/wallet-secret.json` (**mode 600, never printed/committed**).
2. `createIdentityRequest` (V1, arThreshold = ARs−1 = 2) with testnet IP info from wallet-proxy `/v0/ip_info` + chain cryptographic parameters.
3. **Key discovery:** wallet-proxy metadata says `issuanceStart = …/api/v0/identity`, but V1 requests must go to **`/api/v1/identity`** — v0 returns `400 {"code":400,"message":"Malformed request"}` for V1 states (confirmed against `identity-provider-service` source in Concordium/concordium-base). Params: `scope=identity&response_type=code&redirect_uri=ConcordiumRedirectToken&state={"idObjectRequest":…}` → 302 to id-verifier form.
4. POST test attributes to `https://id-verifier.testnet.concordium.com/api/submit` (hidden `id_cred_pub`, `endpoint_version=v1`, `id_cred_pub_signature`; required `expiry` month) → 302 `/api/v1/identity/create/<hash>?expiry=203001` → 302 `ConcordiumRedirectToken#code_uri=…/api/v1/identity/<hash>` → GET returns `{status:"done", token:{identityObject}}`.
5. `createCredentialPayload` (credNumber 0, no revealed attributes) → sign with HD account key → `sendCredentialDeploymentTransaction` → finalized in ~10 s.
6. Faucet: `curl -X PUT https://wallet-proxy.testnet.concordium.com/v0/testnetGTUDrop/<address>` → **20,000 CCD** (one drop per account; account must have no incoming txs). No captcha, no web UI needed.

| Account | Address | Role | Proof |
|---|---|---|---|
| Gateway (identity 0) | `4m17a7SSsHwbAZStF4jz4xQcX5ZHuw6q73rvhE3yKcnfTmTgZc` (index 20042) | Owns audit-anchor + agent NFT; anchor signer | Credential tx `990e8a598ae37a027f30f05ae6f9db2ad1f4482c38d7c15cf039eacd4b5b1fe8`; faucet submission `f0ed29cb28aa9ad191a62511296a63c57c52cbd40a69acde0a99d997edd8d2cf`; balance 20,000 CCD → 19,774.70 after spike txs |
| Caller demo (identity 1) | `3BMP2fx9LNxWh93Ytunot2GSbVrqESNNPaYKAeHBwADZKiudfh` | Demo calling agent for build phase | Credential tx `62f2c6d4869471bd557ecbf6b8f330d1c5e8b709bd4dd940746ab2891c7950bf`; faucet submission `bbfde44a228eedc84dc3b8a6305a098300298aab933210ecff9df2b6daa860f2`; balance 20,000 CCD |

Explorer: https://ccdexplorer.io/testnet/account/4m17a7SSsHwbAZStF4jz4xQcX5ZHuw6q73rvhE3yKcnfTmTgZc · https://ccdexplorer.io/testnet/account/3BMP2fx9LNxWh93Ytunot2GSbVrqESNNPaYKAeHBwADZKiudfh

Local state (all under `~/workspace/concordium/spike/`, secrets mode 600): `wallet-secret.json`, `identity.json`, `identity-1.json`, `account.json`, `account-1.json`, `contract.json`, `card-build.json`, `register-result.json`, `badge-check.json`.

## 3. Hello contract — deployed + called ✅

`audit-anchor` (Rust, `contracts/audit-anchor/` in repo): owner-gated `anchor(record_hash: [u8;32])` → increments count, stores head hash, emits `Anchored{count, record_hash}`; public `view() -> {count, last_hash}`. Built with prebuilt `cargo-concordium` 5.0.0 (`cargo concordium build --out audit-anchor.wasm.v1`, 18,324 bytes, schema embedded). Deployed + driven entirely via `@concordium/web-sdk` (`spike/deploy-contract.mjs`) — no concordium-client needed.

SDK API notes for build phase: `Transaction.deployModule({source})` (`.wasm.v1` already carries version+length — omit `version`); `Transaction.initContract(payload, Energy)` / `updateContract(payload, Energy)` take energy as **second argument**; configured builders need `.build()` before `signAndFinalize`; `initName` is `ContractName.fromString('audit-anchor')` (SDK prefixes `init_`); `invokeContract` method must be the **full receive name** (`ReceiveName.fromString('audit-anchor.view')`), return value via `Parameter.toHexString`.

| Item | Value |
|---|---|
| Module reference | `028a79fb0791f80c6f01677390b7748ad80a4f0926b893d2bf3bc6a50abbcc78` |
| Deploy tx | `ab2556a84998f7f0b3d78f773623c88bf95a02aa27b42fcb1e9934c39c7d4b4c` (energy 20,316; cost ≈169.15 CCD) |
| Init tx | `497522df59cfc2669ce54c5f7ed43bc4c2c24ba9546402dd4a299515f3c81fec` |
| Contract instance | **`<13196, 0>`** — https://ccdexplorer.io/testnet/contract/13196/0 |
| Anchor tx | `20ecd7cf3939de88231c0e6aff37ded7b2ddd2d9887e248040726379c6a2b24a` — event `0001…cece5527…` (count=1) |
| Anchored record | `SHA256("accountable-agent-gateway spike record #1") = cece5527bf94c9177cb7f6b80de153976e49de181a8c89beb9344dfabc2a59b2` |
| View after | `count=1, last_hash=cece5527…a59b2` ✅ (invoke success, 345 energy) |

Tx links: https://ccdexplorer.io/testnet/transaction/ab2556a84998f7f0b3d78f773623c88bf95a02aa27b42fcb1e9934c39c7d4b4c · https://ccdexplorer.io/testnet/transaction/20ecd7cf3939de88231c0e6aff37ded7b2ddd2d9887e248040726379c6a2b24a

## 4. Agent Registry — registered ✅ (badge re-check pending CDN)

**How registration works (CIS-8004):** each agent is a CIS-2 NFT minted by `CIS-8004.register(agent_uri, metadata_hash, external_reference, initial_metadata)` on `<12802,0>` (testnet). `agent_uri` hosts the A2A Agent Card JSON (name, description, skills, provider, services, Concordium badge extension block with CAIP-2 chain id, token address, CIS-8004/CIS-8 contract addresses, owner account); `metadata_hash` = SHA-256 of the exact card bytes. Badge verification = agent `Active` + fetched card SHA-256 == on-chain `metadata_hash` + badge extension well-formed (tokenAddress/owner/contracts match). CIS-8 (`<12801,0>`) optionally binds an external (e.g. Ethereum) key to the Concordium owner via a signed canonical-bytes proof; the agent then carries a `Cis8` external reference. The MCP service wraps all of this: `build_agent_card` → host bytes → `build_register` (returns `{contract_address, receive_name, parameter_hex, suggested_energy}`) → sign+submit with any Concordium signer → `verify_agent_card`/`check_badge`. Registration is fully headless — no web app/wallet UI required.

**Our registration:**

| Item | Value |
|---|---|
| Agent name | `accountable-agent-gateway` |
| Token ID | **1614** · Badge (token address) **`JyP9VMoEzRPJjvqhmRMvG`** · CAIP-19 `ccd:4221332d34e1694168c2a0c0b3fd0f27/cis-2:JyP9VMoEzRPJjvqhmRMvG` |
| Status | `Active`, owner = gateway account, `agentWallet` = gateway account |
| Agent Card URL | https://raw.githubusercontent.com/bayusd/concordium-accountable-agent/main/agent-card.json |
| Register tx | `f9b63d5529624a49c6341586ba008625bd591f87a2f36cbdfe4d5627879c875e` (energy 2,558; cost ≈21.30 CCD) — https://ccdexplorer.io/testnet/transaction/f9b63d5529624a49c6341586ba008625bd591f87a2f36cbdfe4d5627879c875e |
| Badge pin | `build_agent_badge` (tokenAddress filled) → new card SHA-256 `a5e5e8ba84efcd43f17ef00f6c9accc9f62efb2547c0a221dc0680b36dc4b1e9` → `setAgentURI` tx `2d313d243c5a88b0d5cd96f4309ccf265c3c84de2245b7e6e8d9d94ffff48b3d` |
| Verify | https://agent-registry-mcp.concordium.com/v1/badge-check/JyP9VMoEzRPJjvqhmRMvG?network=testnet |

**Pending:** at last check the badge verifier still fetched the pre-pin card bytes from GitHub's raw CDN cache (`card_sha256 9f8cef66…` vs on-chain `a5e5e8ba…`), so `badge_valid:false` purely on hash/tokenAddress freshness. The pinned card is pushed (commit `5b8f41e`, verified via GitHub API: size 3,158). Re-run the badge-check URL until CDN serves the new bytes — expect `badge_valid:true` with no further action. Build-phase lesson: host the production card somewhere without CDN lag (or accept ~5 min propagation after each `setAgentURI`).

## 5. Repo

**https://github.com/bayusd/concordium-accountable-agent** (public, verified) — `README.md`, `ARCHITECTURE.md`, `agent-card.json`, `contracts/audit-anchor/`, `spike/` (relay/client/connectivity/issuance/deploy scripts, no secrets; `.gitignore` covers `wallet-secret.json`, `identity*.json`, `node_modules/`, `target/`).

## 6. x402 + sponsored transactions (build-phase facts)

- `@x402/concordium` is in the official x402 repo (client + server + facilitator, exact scheme). Payments settle in **Protocol-Level Tokens**; the payer signs a PLT transfer naming the facilitator as sponsor, the facilitator co-signs and pays the CCD fee via **Protocol 10 sponsored transactions** (live on testnet — protocol v10 confirmed). Payer needs no CCD.
- SDK support confirmed in web-sdk 12.1.0: `Transaction` builder `.addSponsor(account, numSignatures)` → V1 signable; `addSponsorSignature`/`sponsor` helpers exist. PLT operations are in the SDK (`getTokenList`, tokenUpdate payloads).
- Build phase must: pick/create a testnet PLT for pricing (or use an existing testnet PLT), run facilitator role from the gateway (sponsor = gateway account with CCD float), wire x402 server middleware to return 402 → verify settlement → serve.

## 7. Build checklist 2–9 Dec (target submit 8 Dec)

- **2 Dec** — Gateway skeleton: HTTP service (challenge → badge verify via MCP `check_badge` + gRPC `agentOf` cross-check → 402). Register caller demo agent for account #2 (`3BMP…`) via same MCP flow; pin its badge. Decide PLT for pricing; test PLT transfer + sponsored tx with SDK `addSponsor`.
- **3 Dec** — x402 charge flow end-to-end with `@x402/concordium` (server + facilitator roles on testnet); risk-check service v1 (heuristic scorer over address/token inputs); audit record schema + hash chain + anchor writer (batch=1 first).
- **4 Dec** — Audit verifier CLI (recompute chain vs contract `view`); rejection-path anchoring; MCP server (tools: `check_agent`, `risk_check`, `audit_head`, `verify_audit_chain`); caller demo agent script (verify gateway → pay → check receipt).
- **5 Dec** — Hardening: fail-closed registry errors, replay/nonce handling on challenges, rate limits, anchor-lag alerting; negative tests (revoked agent, tampered card, unpaid request) all anchored as rejections.
- **6 Dec** — Demo polish: status page showing live audit head + recent records; README/ARCHITECTURE final pass with real tx links; record demo video script; dry-run full demo twice.
- **7 Dec** — Buffer/fixes; re-verify badge_valid true; final repo cleanup (no secrets — `git grep` for seed/key material); submission text draft (components, integration depth, production path).
- **8 Dec** — **Submit** (Encode Club). Keep testnet services running for judges.
- **9 Dec** — Deadline day: only fixes if submission portal requires; monitor gateway uptime.

## 8. Blockers & risks

- **None blocking.** Residual risks: (1) GitHub raw CDN lag on card updates (mitigated: verify before submit; consider stable hosting); (2) VM replacements wipe system installs — all tooling is rebuildable from `~/workspace` (cargo-concordium binary in `tools/`, npm cache in workspace, scripts in repo); (3) egress-proxy gRPC quirk — relay pattern documented above and in `spike/client.mjs`; (4) Encode Club registration/submission is Boss's step via main chat (not done here, per task limits).
- Approval note: two early connectivity exec runs hit approval timeouts in this session (outputs still returned); no work was lost — flagged for parent awareness only.
