#!/usr/bin/env python3
"""Build demo.mp4 (<=3:00) from the real demo outputs: terminal-style
slideshow frames rendered with PIL, assembled with ffmpeg."""
import json, os, textwrap
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
FRAMES = os.path.join(DATA, "frames")
os.makedirs(FRAMES, exist_ok=True)
W, H = 1280, 720
BG = (13, 17, 23); FG = (230, 237, 243); ACC = (88, 196, 220); DIM = (139, 148, 158)
GREEN = (63, 185, 80); RED = (248, 81, 73); AMBER = (210, 153, 34)

def font(sz, bold=False):
    for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]:
        if os.path.exists(p): return ImageFont.truetype(p, sz)
    return ImageFont.load_default()

def frame(idx, title, lines, accent=ACC):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 64], fill=(22, 27, 34))
    d.text((32, 16), title, font=font(26, True), fill=accent)
    d.text((W - 330, 20), "Concordium testnet", font=font(18), fill=DIM)
    y = 96
    for text, color, sz in lines:
        for part in textwrap.wrap(text, width=86) or [""]:
            d.text((40, y), part, font=font(sz), fill=color)
            y += sz + 10
            if y > H - 60: break
    d.text((40, H - 44), "Accountable Agent Gateway — Concordium Trusted Agents Hackathon", font=font(15), fill=DIM)
    path = os.path.join(FRAMES, f"f{idx:02d}.png")
    img.save(path)
    return path

S = json.load(open(os.path.join(DATA, "demo-summary.json")))
EX = "https://ccdexplorer.io/testnet"
slides = []
slides.append(("Accountable Agent Gateway", [
    ("A paid agent service that only serves verified agents —", FG, 24),
    ("and can prove, on-chain, every decision it made.", FG, 24),
    ("", FG, 18),
    ("CIS-8004 badge gate  -  x402 payment flow  -  sponsored txs (P10)", ACC, 20),
    ("hash-chained audit log anchored in a Rust contract on testnet", ACC, 20),
    ("", FG, 18),
    ("Gateway agent: CIS-8004 #1614 (badge JyP9VMoEzRPJjvqhmRMvG)", DIM, 18),
    ("Audit contract: <13196,0>  " + EX + "/contract/13196/0", DIM, 18),
], 12))
slides.append(("Step 1 — Unbadged caller: REJECTED", [
    (f"Caller {S['unbadged']['caller'][:22]}… has no CIS-8004 agent.", FG, 20),
    ("POST /risk-check", DIM, 18),
    (f"-> HTTP {S['unbadged']['httpStatus']}  caller not verified", RED, 22),
    (f"reason: {S['unbadged']['reason']}", AMBER, 18),
    ("", FG, 16),
    ("The rejection itself is written to the audit chain", FG, 20),
    (f"(audit seq #{S['unbadged']['auditSeq']}) — refusals are provable too.", FG, 20),
], 14))
slides.append(("Step 2 — Badged caller: HTTP 402 challenge", [
    (f"Caller agent #{S.get('challengeAgent','')} presents a valid badge", FG, 20),
    ("(CIS-8004 Active + Agent Card SHA-256 == on-chain metadata_hash).", DIM, 17),
    ("", FG, 16),
    ("POST /risk-check  (no payment yet)", DIM, 18),
    ("-> HTTP 402  x402Version 2, scheme exact", ACC, 21),
    ("   asset CCD, amount 1000000 microCCD, payTo = gateway", FG, 18),
    ("   network ccd:4221332d… (Concordium testnet)", FG, 18),
], 14))
p1 = S["payment1"]
slides.append(("Step 3 — Settlement: sponsored transaction (P10)", [
    ("Caller signs the 1 CCD transfer; the gateway co-signs", FG, 20),
    ("as sponsor and pays the network fee (Protocol 10).", FG, 20),
    ("", FG, 16),
    (f"sponsored: {str(p1['sponsored']).lower()}", GREEN, 21),
    (f"tx: {p1['tx']}", FG, 15),
    (p1["explorer"], ACC, 15),
], 14))
s1 = S["served1"]; s2 = S["served2"]
slides.append(("Step 4 — Served: real risk checks", [
    ("Payment verified on-chain (recipient, sender, amount,", FG, 19),
    ("single-use) -> risk service runs on live DexScreener data.", FG, 19),
    ("", FG, 14),
    (f"USDC (Base):  risk score {s1['riskScore']}/100  band {s1['riskBand']}", GREEN, 21),
    (f"PEPE search:  risk score {s2['riskScore']}/100  band {s2['riskBand']}", AMBER, 21),
    ("", FG, 14),
    ("Every score ships its factors: liquidity, volume, pair age,", DIM, 17),
    ("price move, flow, FDV/liquidity. No mocks.", DIM, 17),
], 16))
a = S["anchor"]
slides.append(("Step 5 — Audit head anchored on-chain", [
    ("Every served AND rejected request is a hash-chained record.", FG, 20),
    ("The chain head is anchored in audit-anchor <13196,0>:", FG, 20),
    ("", FG, 14),
    (f"anchor tx: {a['anchorTx']}", FG, 15),
    (a["explorer"], ACC, 15),
    (f"on-chain view(): count={a['onChain']['count']}  last_hash={a['onChain']['lastHash'][:32]}…", FG, 16),
], 14))
v = S["verify"]; t = S["tamper"]
slides.append(("Step 6 — Verify, then tamper", [
    ("Anyone recomputes the chain and compares with view():", FG, 20),
    (f"-> {v['verdict']}  (local head == on-chain anchor)", GREEN, 22),
    ("", FG, 14),
    ("Now rewrite one past record in a copy of the log:", FG, 20),
    (f"-> chain BROKEN at seq {t['brokenAt']}: {t['why']}", RED, 19),
    ("", FG, 14),
    ("Records cannot be quietly rewritten after the fact.", FG, 20),
], 16))
slides.append(("Accountability in both directions", [
    ("The gateway is itself CIS-8004 agent #1614 — callers verify", FG, 20),
    ("us the same way we verify them.", FG, 20),
    ("", FG, 14),
    ("MCP server: check_agent - risk_check - audit_head -", ACC, 19),
    ("verify_audit_chain, for agent frameworks.", ACC, 19),
    ("", FG, 14),
    ("Production: mainnet registry + PLT settlement via", FG, 19),
    ("@x402/concordium, identity-backed operators, per-request pricing.", FG, 19),
    ("", FG, 14),
    ("github.com/bayusd/concordium-accountable-agent", ACC, 18),
], 14))

paths, durations = [], []
for i, (title, lines, dur) in enumerate(slides, 1):
    paths.append(frame(i, title, lines)); durations.append(dur)
total = sum(durations)
print("slides:", len(paths), "total seconds:", total)
assert total <= 180, "video must be <= 3:00"

concat = os.path.join(DATA, "frames.txt")
with open(concat, "w") as f:
    for p, dur in zip(paths, durations):
        f.write(f"file '{p}'\nduration {dur}\n")
    f.write(f"file '{paths[-1]}'\n")
out = os.path.join(HERE, "demo.mp4")
os.system(f"ffmpeg -y -f concat -safe 0 -i {concat} -fps_mode cfr -pix_fmt yuv420p -r 30 -c:v libx264 -preset medium -crf 23 {out} >/dev/null 2>&1")
print("wrote", out, os.path.getsize(out), "bytes")
