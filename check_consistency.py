#!/usr/bin/env python3
"""Cockpit consistency check. Verifies every page's data agrees and is fresh.

Single sources of truth: ranking.json (scores/ranks), values.json (fair values),
book.json (positions/cash/book total). Exit 0 = clean, 1 = drift (ERRORs).
WARNs are reported but do not fail. Writes consistency-report.json (no secrets).
Usage: python3 check_consistency.py [--quiet]
"""
import json, re, sys, os
from datetime import datetime, timezone, timedelta
from pathlib import Path

D = Path(__file__).resolve().parent
now = datetime.now(timezone.utc)
errs, warns = [], []
E = lambda m: errs.append(m)
W = lambda m: warns.append(m)

def J(n):
    try:
        return json.loads((D / n).read_text())
    except Exception as e:
        E(f"{n}: cannot read ({e})"); return {}

rk, vals, bk, eng = J("ranking.json"), J("values.json"), J("book.json"), J("engine.json")
bn, ru, sl, v2 = J("buynow-rank.json"), J("risk-unit.json"), J("plan-sleeves.json"), J("v2data.json")

def iso(s):
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone(timedelta(hours=-5)))
    except Exception:
        return None
def age_h(d): return (now - d).total_seconds() / 3600 if d else None

# 1. freshness (hours)
for name, ts, lim in [("book.json", iso(bk.get("as_of", "")), 7), ("engine.json", iso(eng.get("as_of", "")), 7),
                      ("v2data.json", iso(v2.get("generated_at", "")), 7), ("risk-unit.json", iso(ru.get("as_of", "")), 7),
                      ("plans.json", iso(J("plans.json").get("updated_at", "")), 48)]:
    a = age_h(ts)
    if a is None: E(f"{name}: no parsable timestamp")
    elif a > lim: E(f"{name}: stale, {a:.1f}h old (limit {lim}h)")
m = re.search(r"([A-Z][a-z]{2}) (\d+), (\d{4}) (\d+):(\d+) ([AP]M)", bn.get("as_of_et", ""))
if m:
    d = datetime.strptime(" ".join(m.groups()), "%b %d %Y %I %M %p").replace(tzinfo=timezone(timedelta(hours=-5)))
    if age_h(d) > 7: E(f"buynow-rank.json: stale, {age_h(d):.1f}h old")
m = re.search(r"([A-Z][a-z]{2}) (\d+), (\d{4}) (\d+):(\d+) ([AP]M)", vals.get("updated_et", ""))
if m:
    d = datetime.strptime(" ".join(m.groups()), "%b %d %Y %I %M %p").replace(tzinfo=timezone(timedelta(hours=-5)))
    if age_h(d) > 72: W(f"values.json: fair values {age_h(d)/24:.1f} days old")

# 2. book total / cash: one number everywhere
bt = bk.get("totals", {}).get("book_usd")
for n, v in [("engine.book", eng.get("book")), ("risk-unit.book_usd", ru.get("book_usd")),
             ("buynow-rank.risk_unit.book_usd", bn.get("risk_unit", {}).get("book_usd")),
             ("plan-sleeves.book_usd", sl.get("book_usd"))]:
    if v is None or bt is None: continue
    tol = 0.5 if n != "plan-sleeves.book_usd" else 2000  # sleeves page is a dated snapshot, rounded
    if abs(v - bt) > tol: (E if n != "plan-sleeves.book_usd" else W)(f"{n} {v:,.0f} != book.json {bt:,.0f}")
acct = sum(a.get("value", 0) for a in bk.get("accounts", []))
if bt and abs(acct - bt) / bt > 0.02: W(f"book.json: account values sum {acct:,.0f} vs book total {bt:,.0f}")
if bk.get("totals", {}).get("cash_usd") != bk.get("totals", {}).get("cash_net"):
    W("book.json: cash_usd != cash_net")
if abs(ru.get("R", 0) - (bt or 0) * ru.get("risk_pct", 1) / 100) > 1: E("risk-unit R != book x risk %")

# HL unified-account guard: spot USDC already contains perps margin+PnL (verified Dec 2 vs api.hyperliquid.xyz)
hs, ha = bk.get("hl_spot_usdc"), bk.get("hl_account_value")
if hs and ha and ha > hs * 1.03:
    E(f"book.json: Hyperliquid value ${ha:,.0f} exceeds spot USDC pool ${hs:,.0f} by {ha-hs:,.0f}: probable perps double count (unified account)")
pf = J("perps.json")
m2 = re.search(r"([A-Z][a-z]{2}) (\d+), (\d{4}), (\d+):(\d+) ([AP]M)", (pf.get("account") or {}).get("snapshot_et", ""))
if m2:
    d2 = datetime.strptime(" ".join(m2.groups()), "%b %d %Y %I %M %p").replace(tzinfo=timezone(timedelta(hours=-5)))
    if age_h(d2) > 48: W(f"perps.json: Account snapshot on the Perps page is {age_h(d2)/24:.1f} days old ({pf['account']['snapshot_et']})")
# 3. scores: ranking.json is the source
board = {r["tk"]: r for r in rk.get("board", [])}
if len(board) != len(rk.get("board", [])): E("ranking.json: duplicate tickers on board")
for n in eng.get("names", []):
    s = (n.get("score") or {}).get("score")
    t = n["t"]
    if s is not None and t in board and board[t]["score"] != s:
        E(f"score {t}: engine {s} != ranking {board[t]['score']}")
    if s is not None and t not in board: W(f"score {t}: engine has {s} but no ranking.json row")
for r in sl.get("sleeve", {}).get("rows", []) + sl.get("core", {}).get("rows", []):
    t = r.get("t"); s = r.get("score")
    try: s = int(re.sub(r"\D", "", str(s))[:3]) if s not in (None, "", "—") else None
    except Exception: s = None
    if s is not None and t in board and board[t]["score"] != s:
        W(f"score {t}: plan-sleeves {s} != ranking {board[t]['score']} (page renders live; snapshot copy is stale)")
top, rest = bn.get("top", []), bn.get("rest", [])
for r in top + rest:
    t = r["t"]
    if r.get("score") is not None and t in board and board[t]["score"] != r["score"]:
        E(f"score {t}: buynow-rank {r['score']} != ranking {board[t]['score']}")
    for c in r.get("checks", []):
        if c["check"] == "Score/gate":
            mm = re.search(r"Score (\d+)", c["text"])
            if mm and t in board and int(mm.group(1)) != board[t]["score"]:
                E(f"score {t}: buynow-rank text '{c['text']}' != ranking {board[t]['score']}")
        if c["check"] == "Fair value":
            mm = re.search(r"fair value \$([\d,]+(?:\.\d+)?)", c["text"])
            fv = vals.get("names", {}).get(t, {}).get("fair_value")
            if mm and fv and abs(float(mm.group(1).replace(",", "")) - fv) > max(0.01, abs(fv) * 0.005):
                E(f"fair value {t}: buynow-rank text ${mm.group(1)} != values.json ${fv}")
    fv = vals.get("names", {}).get(t, {}).get("fair_value")
    if r.get("fair_value") and fv and abs(r["fair_value"] - fv) > max(0.01, abs(fv) * 0.005):
        E(f"fair value {t}: buynow-rank {r['fair_value']} != values.json {fv}")
# 4. Top-25 rules
if len(top) > bn.get("top_n", 25): E(f"buynow-rank: top has {len(top)} > {bn.get('top_n')}")
ranks = [r.get("rank") for r in top]
if ranks != list(range(1, len(top) + 1)): E(f"buynow-rank: ranks not 1..{len(top)} in order: {ranks}")
for r in top:
    if (r.get("score") or 0) < 60: E(f"buynow-rank: {r['t']} in Top with score {r.get('score')} < 60")
    if r.get("top_eligible") is False: E(f"buynow-rank: {r['t']} in Top but not eligible ({r.get('top_block')})")
dup = {r["t"] for r in top} & {r["t"] for r in rest}
if dup: E(f"buynow-rank: in both top and rest: {sorted(dup)}")
if len({r['t'] for r in top}) != len(top): E("buynow-rank: duplicate in top")

# acknowledged broken-looking FVs (fv-known-issues.json): reported as warnings until fixed; NEW ones fail
try: KNOWN_FV = set(json.loads((D / "fv-known-issues.json").read_text()).get("tickers", []))
except Exception: KNOWN_FV = set()
# 5. fair-value sanity (wildly off price, or high confidence on a big gap)
for t, v in vals.get("names", {}).items():
    fv, px = v.get("fair_value"), v.get("price")
    if not fv or not px: continue
    ratio = px / fv
    conf = v.get("fv_confidence") or v.get("confidence")
    if ratio > 2.0 or ratio < 0.4:
        known = t in KNOWN_FV
        (E if conf == "high" and not known else W)(f"FV looks off {t}: price ${px:,.2f} vs fair value ${fv:,.2f} ({ratio:.1f}x), confidence '{conf}'")
for t, v in vals.get("names", {}).items():
    if not v.get("fv_confidence") and not v.get("confidence"): W(f"values.json {t}: no confidence label")

# 6. positions: held names must have price and sensible cost
seen = {}
for acc, rows in bk.get("positions", {}).items():
    for p in rows:
        if p.get("mv") is None: E(f"book.json {acc} {p.get('symbol')}: no market value")
        if p.get("kind") != "option" and p.get("qty") and p.get("mark") and p.get("mv") is not None:
            if abs(p["qty"] * p["mark"] - p["mv"]) > max(1.0, abs(p["mv"]) * 0.02):
                W(f"book.json {acc} {p['symbol']}: qty x mark {p['qty']*p['mark']:,.0f} != mv {p['mv']:,.0f}")

# 7. pages: assets exist, shared nav identical across v2 pages, no private split published
navs = {}
for f in sorted(D.glob("*.html")):
    t = f.read_text()
    if "http-equiv=\"refresh\"" in t: continue
    for ref in re.findall(r'(?:src|href)="([^"?#:]+\.(?:js|css|json|html|svg))', t):
        if not (D / ref).exists(): E(f"{f.name}: missing asset {ref}")
    m = re.search(r'<nav aria-label="Main">.*?</nav>', t, re.S)
    if m: navs[f.name] = re.sub(r' aria-current="page"', "", re.sub(r'(class="[^"]*?)\s*\bon\b"', lambda x: x.group(1).rstrip() + '"', m.group(0))).replace(' class=""', "")
if len(set(navs.values())) > 1:
    base = max(set(navs.values()), key=list(navs.values()).count)
    E("nav differs on: " + ", ".join(k for k, v in navs.items() if v != base))
legacy = [f.name for f in D.glob("*.html") if "styles.css" in f.read_text()]
if legacy: W(f"legacy-style pages still in archive: {', '.join(sorted(legacy))}")
for f in list(D.glob("*.json")) + list(D.glob("*.html")):
    if re.search(r"drawdown[_ ]split|adriano[_ ]share|pablo[_ ]share", f.read_text(errors="ignore"), re.I):
        E(f"{f.name}: private split wording present")

rep = {"at": now.isoformat(), "ok": not errs, "errors": errs, "warnings": warns}
(D / "consistency-report.json").write_text(json.dumps(rep, indent=1))
if "--quiet" not in sys.argv:
    print(f"consistency: {len(errs)} error(s), {len(warns)} warning(s)")
    for e in errs: print("  ERROR", e)
    for w in warns: print("  warn ", w)
sys.exit(1 if errs else 0)
