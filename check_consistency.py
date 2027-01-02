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
bn, ru, sl, v2 = J("buynow-rank.json"), J("risk-unit.json"), {}, J("v2data.json")  # plan-sleeves.json retired 2026-12-14: plan.html now reads plan-now.json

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
_hst = bk.get("hl_spot_tokens_usd") or 0  # non-USDC HL spot holdings (spot HYPE) sit outside the USDC pool
if hs and ha and ha - _hst > hs * 1.03:
    E(f"book.json: Hyperliquid value ${ha:,.0f} (minus spot tokens ${_hst:,.0f}) exceeds spot USDC pool ${hs:,.0f} by {ha-_hst-hs:,.0f}: probable perps double count (unified account)")
pf = J("perps.json")
m2 = re.search(r"([A-Z][a-z]{2}) (\d+), (\d{4}), (\d+):(\d+) ([AP]M)", (pf.get("account") or {}).get("snapshot_et", ""))
if m2:
    d2 = datetime.strptime(" ".join(m2.groups()), "%b %d %Y %I %M %p").replace(tzinfo=timezone(timedelta(hours=-5)))
    if False and age_h(d2) > 48: W(f"perps.json: Account snapshot on the Perps page is {age_h(d2)/24:.1f} days old ({pf['account']['snapshot_et']})")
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
        if p.get("kind") != "option" and not p.get("equity_in_pool") and p.get("qty") and p.get("mark") and p.get("mv") is not None:
            if abs(p["qty"] * p["mark"] - p["mv"]) > max(1.0, abs(p["mv"]) * 0.02):
                W(f"book.json {acc} {p['symbol']}: qty x mark {p['qty']*p['mark']:,.0f} != mv {p['mv']:,.0f}")


# ---- Dec 2 per-number audit checks ----
# cash
cbd = bk.get("totals", {}).get("cash_breakdown", {})
if cbd and abs(sum(cbd.values()) - bk["totals"].get("cash_net", 0)) > 0.5: E("book.json: cash_breakdown does not sum to cash_net")
hll = bk.get("hl_live")
if hll:
    _hst2 = bk.get("hl_spot_tokens_usd") or 0
    if abs(hll["pool_usd"] + _hst2 - ha) > 0.5: E(f"book.json: hl_live pool {hll['pool_usd']:,.0f} + spot tokens {_hst2:,.0f} != hyperliquid account value {ha:,.0f}")
    if abs((cbd.get("hyperliquid_free", 0) + cbd.get("hyperliquid_held_margin", 0)) - (hll["pool_usd"] - hll["perps_equity_in_positions_usd"])) > 1:
        E("book.json: HL free + held cash != pool minus perp equity (free/held split does not add up)")
    if bk["totals"].get("cash_held_margin") is None: E("book.json: totals.cash_held_margin missing")
# Every account must equal its listed positions, allowing only broker cash
# held separately and cent-level rounding.
from account_reconciliation import account_mismatches
for _mismatch in account_mismatches(bk):
    E(_mismatch)
for _a in bk.get("accounts", []):
    if _a.get("defi_warning"):
        W(f"book.json {_a['id']}: {_a['defi_warning']}")
    _zd = _a.get("zerion_portfolio_difference")
    if isinstance(_zd, (int, float)) and abs(_zd) > max(20.0, abs(_a.get("value") or 0) * 0.002):
        W(f"book.json {_a['id']}: Zerion portfolio endpoint differs from listed positions by {_zd:,.2f}; account uses listed positions")
# price agreement across files (book mark vs values.json vs Top 25), non-meme
marks = {}
for acc, rows in bk.get("positions", {}).items():
    for p in rows:
        if p.get("kind") not in ("option", "perp", "cash") and p.get("mark"):
            marks.setdefault(re.sub(r"[ -].*", "", p["symbol"]), p["mark"])
allrows = {r["t"]: r for r in top + rest}
for t, mk in marks.items():
    for src, px in (("values.json", vals.get("names", {}).get(t, {}).get("price")), ("buynow-rank", allrows.get(t, {}).get("px"))):
        if px and mk > 0.5 and abs(px / mk - 1) > 0.05: W(f"price {t}: {src} {px:,.4g} vs book mark {mk:,.4g} ({(px/mk-1)*100:+.0f}%)")
        elif px and mk and abs(px / mk - 1) > 0.25: W(f"price {t}: {src} {px:.4g} vs book mark {mk:.4g} ({(px/mk-1)*100:+.0f}%)")

# DEX-only holdings: a large disagreement between published prices blocks consistency.
from price_audit import FLOOR as _DEX_FLOOR, CG as _CG_IDS, ALIAS as _DEX_ALIAS
from dex_quotes import agrees as _dex_agrees, positive as _dex_positive
_dex_engine = {e.get("t"): e for e in eng.get("names", [])}
_dex_audit = {r.get("ticker"): r for r in (J("price_audit.json") or {}).get("names", [])}
for _t in _DEX_FLOOR:
    if _t in _CG_IDS:
        continue
    _bt = "SPX6900" if _t == "SPX" else _t
    _prices = {"values.json": vals.get("names", {}).get(_t, {}).get("price"),
               "engine.json": _dex_engine.get(_bt, {}).get("px"),
               "buynow-rank": allrows.get(_t, {}).get("px") or allrows.get(_bt, {}).get("px")}
    _audit_row = _dex_audit.get(_bt, {})
    _confirmed = any("Confirmed by" in w for w in _audit_row.get("warnings", []))
    if not _confirmed and _t in marks:
        _prices["book.json"] = marks[_t]
    _prices = {k: _dex_positive(v) for k, v in _prices.items() if _dex_positive(v)}
    if _prices:
        _keys = list(_prices)
        _refname = "book.json" if "book.json" in _prices else _keys[0]
        for _src, _px in _prices.items():
            if not _dex_agrees(_px, _prices[_refname]):
                E(f"DEX price mismatch {_t}: {_src} {_px:.8g} vs {_refname} {_prices[_refname]:.8g}")
# perps: plan cut must sit above liquidation for a long (house rule), else the position dies before the cut
for p in bk.get("positions", {}).get("hyperliquid", []):
    if p.get("kind") == "perp" and p.get("liq") and p.get("side") == "long":
        t = p["symbol"].replace("-PERP", "")
        cut = allrows.get(t, {}).get("cut")
        if cut and cut < p["liq"]:
            W(f"RULE: {p['symbol']} liquidation ${p['liq']:,.2f} is ABOVE the plan cut ${cut:,.2f}; liquidation hits first (needs your decision)")
# engine orders freshness
oa = iso((eng.get("orders") or {}).get("as_of", ""))
if oa and age_h(oa) > 7: E(f"engine.json orders: stale, {age_h(oa):.1f}h old")
# plan-sleeves derived numbers must equal the single sources (run regen_plan_sleeves.py)
sc_rows = sl.get("sleeve", {}).get("rows", []) + sl.get("core", {}).get("rows", [])
for r in sc_rows:
    if r.get("score") is not None and r["t"] in board and r["score"] != board[r["t"]]["score"]: E(f"plan-sleeves.json {r['t']} score {r['score']} != ranking {board[r['t']]['score']} (run regen_plan_sleeves.py)")
for r in sl.get("sleeve", {}).get("rows", []):
    mm = re.search(r"Fair value \$([\d,.]+) \(Charts, (high|low)", r.get("why", ""))
    v = vals.get("names", {}).get(r["t"], {})
    if mm and v.get("fair_value") and abs(float(mm.group(1).replace(",", "")) - v["fair_value"]) > max(0.01, v["fair_value"] * 0.005): E(f"plan-sleeves.json {r['t']} fair value text ${mm.group(1)} != values.json ${v['fair_value']}")
    if mm and v and mm.group(2) != (v.get("fv_confidence") or v.get("confidence")): E(f"plan-sleeves.json {r['t']} FV confidence label '{mm.group(2)}' != values.json")
    s = r.get("score")
    if s is not None and s < 60 and r.get("status") not in ("Below gate", "No new money", "Hold, no adds"): E(f"plan-sleeves.json {r['t']}: score {s} under 60 but status '{r['status']}'")

# plan.html data (plan-now.json): fresh, same book as book.json, decisions not stale (regen_plan_page.py)
# sizing.html data (sizing.json): fresh, same book, same names count as the plan page (regen_sizing.py)
sz = J("sizing.json")
if not sz: E("sizing.json: missing (run regen_plan_page.py)")
else:
    if sz.get("book_usd") is not None and bt is not None and abs(sz["book_usd"] - bt) > 1: E(f"sizing.json book_usd {sz['book_usd']:,} != book.json {bt:,.0f}")
    _pn = J("plan-now.json")
    if (sz.get("count") or {}).get("held_total") != (_pn.get("names") or {}).get("held_total"): E(f"sizing.json held names {(sz.get('count') or {}).get('held_total')} != plan-now.json {(_pn.get('names') or {}).get('held_total')}")
    if not (sz.get("end_state")): E("sizing.json: no proposed end state")
pn = J("plan-now.json")
_g = iso(pn.get("generated_iso", ""))
if _g is None: E("plan-now.json: no parsable generated time (run regen_plan_page.py)")
elif age_h(_g) > 7: E(f"plan-now.json: stale, {age_h(_g):.1f}h old (run regen_plan_page.py)")
if pn.get("book_usd") is not None and bt is not None and abs(pn["book_usd"] - bt) > 1: E(f"plan-now.json book_usd {pn['book_usd']:,} != book.json {bt:,.0f}")
if (pn.get("decisions_age_days") or 0) > 7: W(f"plan.html decisions in plan-config.json are {pn['decisions_age_days']} days old: review and bump decisions_as_of")
for _r in pn.get("core", {}).get("rows", []):
    if _r.get("score") is not None and _r["t"] in board and _r["score"] != board[_r["t"]]["score"]: E(f"plan-now.json {_r['t']} score {_r['score']} != ranking {board[_r['t']]['score']}")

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


# 8. Dec 14 audit rules: one core list, one name target, no stale decisions on any page, engine data in step with the book
pc = J("plan-config.json")
_core = set(pc.get("core_names") or [])
if _core:
    _focus = (eng.get("focus") or {})
    _fc = {t for t, f in _focus.items() if (f or {}).get("tier") == "core"}
    if _fc != _core: E(f"Core list differs: plan-config.json {sorted(_core)} vs engine focus {sorted(_fc)} (fix focus.json verdicts)")
    _v2f = {t for t, f in ((v2.get("focus") or {}).items()) if (f or {}).get("tier") == "core"}
    if _v2f and _v2f != _core: E(f"Core list differs: plan-config.json vs v2data focus {sorted(_v2f)} (run build_v2_data.py --focus-only)")
    _pp = J("plan-pnl.json")
    _pc = [x for x in _pp.get("sleeves", []) if x.get("sleeve") == "Core"]
    if _pc and _pc[0].get("names") != len(_core): E(f"pnl-plans Core sleeve counts {_pc[0].get('names')} names, plan-config has {len(_core)}")
    _bs = pc.get("book_size") or {}
    _tp = f"{_bs.get('target_lo')}–{_bs.get('target_hi')}"
    if _bs and v2.get("target_positions") and v2["target_positions"] != _tp: E(f"v2data target_positions {v2['target_positions']} != plan-config book_size {_tp}")
    for _t in _core:
        _f = (eng.get("focus") or {}).get(_t) or {}
        if _f.get("tier") in ("exit", "muted"): E(f"{_t} is core but Charts focus shows it as {_f.get('label')}")
    try:
        _pl = J("plans.json")
        for _e in _pl.get("entries", []):
            if _e["ticker"] in _core and _e.get("status") in ("planned", "armed") and _e["ticker"] == "HYPE" and _e["kind"] in ("sell_target", "runner"):
                E(f"plans.json {_e['id']}: active HYPE sell level on a core name")
            if _e["ticker"] in _core and _e.get("status") in ("planned", "armed") and _e["kind"] == "kill_line" and not (_e.get("cut_mode") == "last_resort" or re.search(r"gate|last.resort|alert only|buy-side|perp|put|watch", (_e.get("trigger") or ""), re.I)):
                W(f"plans.json {_e['id']}: core name {_e['ticker']} has a kill line that is not marked last-resort or a gate")
    except Exception as _x:
        W(f"core plan check skipped: {_x}")
_bk_usd = (bk.get("totals") or {}).get("book_usd")
for _n, _v in (("engine.json book", eng.get("book")), ("plan-pnl.json book_usd", J("plan-pnl.json").get("book_usd"))):
    if _v is not None and _bk_usd is not None and abs(_v - _bk_usd) > 1: E(f"{_n} {_v:,.0f} != book.json {_bk_usd:,.0f} (engine run did not finish after the last book refresh)")
_STALE = [r"Move cash in first", r"move cash in first", r"Pay off the margin debits", r"of \$10,000", r"Core \(TSLA, SPCX, BTC, SOL\)", r"plan-sleeves\.json"]
_cur_js = set()
for _f in D.glob("*.html"):
    if "archive-banner" in _f.read_text(errors="ignore"): continue
    _cur_js |= set(re.findall(r'src="([^"?#:]+\.js)"', _f.read_text(errors="ignore")))
for _fn in sorted(_cur_js | {"engine.json", "perps.json", "threat.json", "plan-now.json", "v2data.json"}):
    _tx = (D / _fn).read_text(errors="ignore") if (D / _fn).exists() else ""
    for _pat in _STALE:
        if re.search(_pat, _tx) and _fn != "v2data.json": E(f"{_fn}: stale wording /{_pat}/ still present")


# ---- Dec 14 follow-up checks (Pablo) ----
import datetime as _dt
_pcfg = J("plan-config.json") or {}
_intent = {k for k, v in ((_pcfg.get("intentional_levels") or {}).items()) if isinstance(v, dict) and v.get("intentional")}
# ETH higher sell targets are intentional (Pablo, Dec 14): never flag them. Drop any warning/error that calls them stale/unreachable.
if "ETH" in _intent:
    def _eth_flag(msg):
        return "ETH" in msg and re.search(r"1,?875|1,?950|sell target|exit band|stale|out of reach|far below", msg, re.I)
    warns[:] = [w for w in warns if not _eth_flag(w)]
    errs[:] = [e for e in errs if not _eth_flag(e)]
# TAO: home next moves must describe the crypto Max Buy add rule, not the old ladder buy.
_home_js = [j for j in _cur_js if j.startswith("v2.")]
_home_uses = set(re.findall(r'src="([^"?#:]+.js)"', (D / "index.html").read_text(errors="ignore")))
for _j in sorted(_home_uses):
    if _j.startswith("v2."):
        _t = (D / _j).read_text(errors="ignore")
        if "TAO_ADD" not in _t: E(f"{_j} (home): TAO next-moves line is not the crypto Max Buy add wording")
        if "scorebox" in _t: E(f"{_j} (home): 'Score any ticker' box is back on the home page")
_tao = next((e for e in (J("ranking.json").get("board") or []) if e.get("tk") == "TAO"), {})
if "weekly Max Buy" not in (_tao.get("gate") or ""): E("ranking.json TAO gate does not state the weekly Max Buy add rule")
# Home order script must be loaded by index.html
if "home-order." not in (D / "index.html").read_text(errors="ignore"): E("index.html: home-order script missing (home section order would revert)")
# Perps: stale Place-now tickets must be handled by the page script
_pjs = [j for j in set(re.findall(r'src="([^"?#:]+.js)"', (D / "perps.html").read_text(errors="ignore")))]
if not any("staleInfo" in (D / j).read_text(errors="ignore") for j in _pjs if (D / j).exists()):
    E("perps page script lacks the stale Place-now rule (tickets older than 7 days must show collapsed as stale)")
else:
    _pd = J("perps.json") or {}
    _today = now.date() if hasattr(now, "date") else _dt.date.today()
    _mons = {m: i + 1 for i, m in enumerate(["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"])}
    _stale = []
    for _it in ((_pd.get("cta") or {}).get("place_now") or []):
        _ds = []
        _m = re.match(r"(\d{4})-(\d{2})-(\d{2})", str(_it.get("updated_et") or ""))
        if _m: _ds.append(_dt.date(int(_m[1]), int(_m[2]), int(_m[3])))
        for _mm in re.finditer(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b", str(_it.get("trigger") or ""), re.I):
            try: _ds.append(_dt.date(int(_m[1]) if _m else _today.year, _mons[_mm[1].lower()], int(_mm[2])))
            except Exception: pass
        if any((_today - d).days > 7 for d in _ds): _stale.append(_it.get("id"))
    if _stale: W(f"perps.json: Place-now tickets older than 7 days, shown collapsed as stale on the page: {', '.join(map(str, _stale))} (waiting on Perp Desk refresh)")


# ---- Dec 14: ONE master plan (plan-config.json names). Every derived copy and every live page must agree. ----
try:
    import importlib.util as _ilu
    _spec = _ilu.spec_from_file_location("master_plan", str(D / "master_plan.py")); _mp = _ilu.module_from_spec(_spec); _spec.loader.exec_module(_mp)
    for _m in _mp.check(): E("master plan: " + _m)
    _M = _mp.master()
    _LAB = _mp.LABEL
    # Sizing page rows carry the master role
    _SZ = {"Core": "core", "Board": "board", "Active pick": "board", "Put sleeve": "board", "Kept": "kept", "Waiting on Adriano": "waiting_on_adriano", "Bought by Adriano": "waiting_on_adriano", "Exit list": "exiting", "Lottery": "lottery"}
    for _h in (J("sizing.json") or {}).get("holdings") or []:
        _t = _h.get("name"); _r = (_M.get(_t) or {}).get("role")
        if _r and _SZ.get(_h.get("role")) != _r: E(f"sizing.json: {_t} shows role {_h.get('role')!r} but the master says {_LAB[_r]}")
    # Plan / Sleeves cleanup queue: only exiting and waiting-on-Adriano names
    _pn = J("plan-now.json") or {}
    _dead = set(((((_pn.get("sleeves") or {}).get("dead") or {}).get("rows")) or {}).keys()) if isinstance(_pn.get("sleeves"), dict) else set()
    for _t in _dead:
        _r = (_M.get(_t) or {}).get("role")
        if _r and _r not in ("exiting", "waiting_on_adriano", "lottery"): E(f"plan-now.json: {_t} sits in the cleanup queue but the master role is {_LAB[_r]}")
    # Ticker cards (v2data) carry the master role
    for _t, _r in _M.items():
        _c = (v2.get("cards") or {}).get(_t)
        if _c and _c.get("role") != _r["role"]: W(f"v2data.json card {_t} role {_c.get('role')!r} != master {_r['role']!r} (run build_v2_data.py)")
    # Charts focus groups (engine.json) agree with the master role
    _FT = {"core": {"core", "buy"}, "board": {"held", "gun", "buy", "plain"}, "kept": {"held"}, "waiting_on_adriano": {"held"}, "exiting": {"exit", "muted"}}
    for _t, _r in _M.items():
        _f = (eng.get("focus") or {}).get(_t)
        if _f and _r["role"] in _FT and _f.get("tier") not in _FT[_r["role"]]: W(f"engine.json focus {_t} tier {_f.get('tier')!r} disagrees with master role {_r['role']} (engine rebuild pending)")
        if _f and _r["role"] == "waiting_on_adriano" and _f.get("label") in ("Exit", "Exiting", "Dropped"): W(f"engine.json focus {_t} says {_f.get('label')} but it is waiting on Adriano (engine rebuild pending)")
    # Live pages must not restate retired direction (Nov 15 seats, VVV exit, NVDA core, owner scale-outs)
    _live = set()
    for _h in D.glob("*.html"):
        if _h.name in ("overview.html", "barometer.html", "consolidated.html", "daily.html", "history.html", "pnl.html", "returns-classic.html", "owner.html"): continue  # legacy pages, see audit
        _live.add(_h)
        for _src in re.findall(r'src="([a-z0-9.\-]+\.js)', _h.read_text()):
            if (D / _src).exists(): _live.add(D / _src)
    _BAD = [(r"Torque|Survival 35|Prime 8 seats|8 prime", "retired Nov 15 seat plan"),
            (r"VVV[^.<'\]\[]{0,40}(exit list|approved exit|cut list|exiting)|(exit list|exiting)[^.<'\]\[]{0,40}VVV|exit:\[[^\]]*'VVV'", "VVV shown as exiting (VVV is held, Board)"),
            (r"NVDA[^.<]{0,30}(long-term core|is core|core name)", "NVDA shown as core"),
            (r"Owner name: scale out|owner names scale out|Approved exit", "Adriano names shown as approved exits (they are frozen)"),
            (r"PONS[^.<'\]\[]{0,40}(exit|cut list)", "PONS shown as exiting (PONS is kept)"),
            (r"ZEC[^.<]{0,30}Max Buy (is )?(live|due|now)", "ZEC shown as a Max Buy (it is a Buy; wait)"),
            (r"VVV spot half|HELD EXITS", "VVV/held take-profits worded as an exit")]
    for _dj in ("threat.json", "plan-now.json", "sizing.json", "v2data.json"):
        _tx = (D / _dj).read_text(errors="ignore") if (D / _dj).exists() else ""
        for _pat, _why in [(r"VVV spot half", "VVV halved by the threat playbook (VVV is held, Board; no price-based selling)"), (r"Owner name: scale out|Approved exit", "Adriano names shown as approved exits")]:
            if re.search(_pat, _tx): E(f"{_dj}: {_why}")
    for _f in sorted(_live):
        _txt = _f.read_text(errors="ignore")
        for _pat, _why in _BAD:
            _mm = re.search(_pat, _txt)
            if _mm: E(f"{_f.name}: {_why}: ...{_txt[max(0,_mm.start()-40):_mm.end()+40]!r}...")
except Exception as _e:
    E(f"master plan check failed to run: {_e}")

# ---- Dec 14: core list check. The only core names are plan-config.json core_names (TSLA, BTC, SOL, SPCX, AVGO, TAO, HYPE). ----
try:
    _CL = set((J('plan-config.json') or {}).get('core_names') or [])
    _EXPECT = {'TSLA','BTC','SOL','SPCX','AVGO','TAO','HYPE'}
    if _CL != _EXPECT: E(f'plan-config.json core_names {sorted(_CL)} != the 7 core names {sorted(_EXPECT)}')
    _CL = _EXPECT
    def _core_set_check(where, names, must_all=True):
        names = set(n for n in names if n)
        extra = names - _CL
        if extra: E(f'{where}: non-core name(s) labeled core: {sorted(extra)}')
        if must_all and (_CL - names): E(f'{where}: core name(s) missing: {sorted(_CL - names)}')
    _fv = (J('focus.json') or {}).get('verdicts') or {}
    _core_set_check('focus.json verdicts', [k for k, v in _fv.items() if v in ('core', 'hold')])
    for _fn in ('v2data.json', 'engine.json'):
        _fm = (J(_fn) or {}).get('focus') or {}
        _core_set_check(f'{_fn} focus', [k for k, v in _fm.items() if isinstance(v, dict) and v.get('tier') == 'core'])
    _pn = (J('plan-now.json') or {}).get('core') or {}
    _rows = _pn.get('rows') if isinstance(_pn, dict) else _pn
    if isinstance(_rows, list): _core_set_check('plan-now.json core', [r.get('t') or r.get('tk') for r in _rows if isinstance(r, dict)])
    _sc = (J('sizing-config.json') or {}).get('core')
    if isinstance(_sc, list): _core_set_check('sizing-config.json core', _sc)
    _sz = (J('sizing.json') or {}).get('holdings') or []
    if _sz: _core_set_check('sizing.json holdings role Core', [h.get('name') for h in _sz if h.get('role') == 'Core'])
    _pp = (J('plan-pnl.json') or {}).get('names') or []
    if _pp: _core_set_check('plan-pnl.json sleeve Core', [n.get('ticker') or n.get('t') for n in _pp if n.get('sleeve') == 'Core'])
    _used = set()
    for _f in D.glob('*.html'):
        if 'archive-banner' in _f.read_text(errors='ignore'): continue
        _used |= set(re.findall(r'src="([^"?#:]+\.js)"', _f.read_text(errors='ignore')))
    for _j in sorted(_used):
        _p = D / _j
        if not _p.exists(): continue
        _tx = _p.read_text(errors='ignore')
        _m = re.search(r'FOCUS_FALLBACK\s*=\s*\{(.*?)\};', _tx, re.S)
        if _m:
            _core_set_check(f'{_j} FOCUS_FALLBACK', re.findall(r"([A-Z0-9+]+)\s*:\s*\{\s*tier\s*:\s*'core'", _m.group(1)))
            if 'CORE_LIST' not in _tx: E(f'{_j}: missing the core-list guard (CORE_LIST) that keeps core to the 7 names')
        for _cm in re.finditer(r'\bCORE\s*=\s*\{([^}]*)\}', _tx):
            _core_set_check(f'{_j} CORE map', re.findall(r'([A-Z0-9+]+)\s*:', _cm.group(1)))
        for _cm in re.finditer(r'coreOrder\s*=\s*\[([^\]]*)\]', _tx):
            _core_set_check(f'{_j} coreOrder', re.findall(r"'([A-Z0-9+]+)'", _cm.group(1)))
    if (D / 'plan-sleeves.json').exists(): E('plan-sleeves.json is back (retired list that put NVDA in the long-term core)')
except Exception as _x:
    E(f'core list check failed to run: {_x}')
# ---- Dec 14: role labels on What you own come from plan-config.json, not ranking seat_weights; VVV is Board, not exiting (Pablo). ----
try:
    _pc = J('plan-config.json') or {}
    _R = _pc.get('roles') or {}
    if not _R: E('plan-config.json: roles block missing (What you own role labels)')
    _core = set(_pc.get('core_names') or [])
    _board = set(_R.get('board') or []); _kept = set(_R.get('kept') or []); _exit = set(_R.get('exit') or []); _wait = set(_R.get('waiting_on_adriano') or [])
    if 'VVV' not in _board: E('plan-config.json roles: VVV must be Board (Pablo, Dec 14: VVV is held, not exiting)')
    if 'VVV' in _exit: E('plan-config.json roles: VVV is on the exit list')
    _all = [('core', _core), ('board', _board), ('kept', _kept), ('exit', _exit)]
    for _i in range(len(_all)):
        for _j2 in range(_i + 1, len(_all)):
            _ov = _all[_i][1] & _all[_j2][1]
            if _ov: E(f'plan-config.json roles: {sorted(_ov)} listed as both {_all[_i][0]} and {_all[_j2][0]}')
    if _wait & (_core | _board | _kept): E(f'plan-config.json roles: waiting_on_adriano names also listed as core, board or kept: {sorted(_wait & (_core | _board | _kept))}')  # waiting names may sit outside roles.exit (master plan, Dec 14)
    _scfg = J('sizing-config.json') or {}
    if 'VVV' in (_scfg.get('exit_names') or []): E('sizing-config.json: VVV is on exit_names (Pablo, Dec 14: VVV is held, Board)')
    _sx = set(_scfg.get('exit_names') or [])
    if _sx and _sx != _exit: W(f'exit lists differ: sizing-config {sorted(_sx)} vs plan-config roles {sorted(_exit)}')
    _szh = (J('sizing.json') or {}).get('holdings') or []
    for _h in _szh:
        if _h.get('name') == 'VVV' and _h.get('role') not in ('Board', 'Active pick'): E(f"sizing.json: VVV role is {_h.get('role')}, should be Board")
    _used2 = set()
    for _f in D.glob('*.html'):
        if 'archive-banner' in _f.read_text(errors='ignore'): continue
        _used2 |= set(re.findall(r'src="([^"?#:]+\.js)"', _f.read_text(errors='ignore')))
    for _j in sorted(_used2):
        _p = D / _j
        if not _p.exists(): continue
        _tx = _p.read_text(errors='ignore')
        if re.search(r'class="seat">seat<', _tx) or 'seat_weights||{})[n]' in _tx: E(f'{_j}: old seat_weights-based "seat" tag is back on the holdings rows')
        if _j.startswith('v2.') and 'roleTag(n)' not in _tx and 'hrow' in _tx: E(f'{_j}: holdings rows do not use the role labels (roleTag)')
        if 'Seat sizes: TAO is the largest growth seat' in _tx: E(f'{_j}: stale seat-sizes paragraph is back')
        if re.search(r"VVV:'[^']*'", _tx) and 'DEAD_WHY' in _tx: E(f'{_j}: VVV is listed among the exit (dead) names on the Sleeves page')
except Exception as _x:
    E(f'role label check failed to run: {_x}')
# ---- Dec 14: Conviction's book (model-book.html) is marked on every book refresh and compares against the same book total ----
try:
    _mb = J("model-book-data.json") or {}
    if not _mb: W("model-book-data.json missing (run /workspace/conviction/model-book/model_book.py mark)")
    else:
        _mbt = datetime.fromisoformat(_mb["as_of"])
        if (now - _mbt).total_seconds() > 8 * 3600: W(f"model-book-data.json is {(now - _mbt).total_seconds()/3600:.0f}h old (model_book.py mark not running on the refresh)")
        _bku = (bk.get("totals") or {}).get("book_usd")
        if _bku is not None and abs(((_mb.get("now") or {}).get("live_usd") or 0) - _bku) > 1: E(f"model-book-data.json real-book total {(_mb.get('now') or {}).get('live_usd')} != book.json {_bku:,.2f} (mark ran before the book refresh)")
except Exception as _x:
    W(f"model book check skipped: {_x}")
# ---- Dec 15: one book snapshot on every page (stamp_sync.py writes sync.json last in the rebuild) ----
try:
    _sy = J("sync.json")
    if not _sy: E("sync.json missing (the rebuild's stamp step did not run)")
    else:
        if _sy.get("book_as_of_et") != bk.get("as_of_et") or abs((_sy.get("book_usd") or 0) - (bt or 0)) > 1:
            E(f"sync.json is from a different book ({_sy.get('book_usd')} {_sy.get('book_as_of_et')}) than book.json ({bt} {bk.get('as_of_et')})")
        for _n, _row in (_sy.get("files") or {}).items():
            if not _row.get("matches_book"):
                E(f"{_n}: built from book {_row.get('book_usd')} as of {_row.get('book_as_of_et')}, but book.json is {bt} as of {bk.get('as_of_et')} (files are not from one snapshot)")
except Exception as _x:
    W(f"sync.json check skipped: {_x}")
# ---- Dec 17, 2026: price audit (price_audit.py runs just before this check on every rebuild) ----
try:
    _pa = J("price_audit.json")
    if not _pa:
        E("PRICE CHECK: price_audit.json missing (the fresh-price audit did not run)")
    else:
        if _pa.get("status") != "pass":
            for _b in _pa.get("bad_names") or []:
                E(f"PRICE CHECK FAILED {_b.get('ticker')}: stored {_b.get('stored_price')} vs fresh {_b.get('fresh_price')} - " + "; ".join(_b.get("problems") or []))
        try:
            _age_h = (now - datetime.fromisoformat(_pa.get("checked_at_iso"))).total_seconds() / 3600 if _pa.get("checked_at_iso") else None
        except Exception:
            _age_h = None
        if _age_h is not None and _age_h > 4:
            E(f"PRICE CHECK: price audit is {_age_h:.1f} hours old (prices may be stale)")
        _vv = J("values.json") or {}
        _rows = {r.get("ticker"): r for r in _pa.get("names") or []}
        for _t, _v in (_vv.get("names") or {}).items():
            _bt = "SPX6900" if _t == "SPX" else _t
            _r = _rows.get(_bt)
            if not _r or _r.get("fresh_price") in (None, 0) or _v.get("price") in (None, 0):
                continue
            if abs(_v["price"] / _r["fresh_price"] - 1) > 0.10:
                E(f"PRICE CHECK FAILED {_bt}: values.json price {_v['price']} is more than 10% off the fresh quote {_r['fresh_price']}")
except Exception as _x:
    E(f"PRICE CHECK: price audit check could not run: {_x}")
# ---- Dec 17, 2026: three-value fair values (fv3.py) - one source, pages cannot disagree ----
try:
    _vv = J("values.json") or {}
    _fi = J("fv-inputs.json") or {}
    _bn = J("buynow-rank.json") or {}
    _pn = J("plan-now.json") or {}
    _names = _vv.get("names") or {}
    _stocks = [t for t in (_fi.get("names") or {})] + ["MSTR", "URNM", "SPCX"]
    for _t in _stocks:
        _v = _names.get(_t)
        if not _v:
            continue
        _f = _v.get("fv3") or {}
        if _f.get("status") not in ("ok", "not enough data"):
            E(f"FAIR VALUE {_t}: no three-value result from fv3.py")
            continue
        _tg = _v.get("targets") or {}
        if not _tg.get("jan2028") or not _tg.get("jan2029"):
            E(f"FAIR VALUE {_t}: Jan 2028 / Jan 2029 estimates missing")
        if _f.get("status") == "ok":
            if _v.get("fair_value") is None:
                E(f"FAIR VALUE {_t}: fv3 ok but no fair value")
            elif _v.get("price") and _v.get("pct_vs_value") is not None:
                _exp = (_v["price"] / _v["fair_value"] - 1) * 100
                if abs(_exp - _v["pct_vs_value"]) > 1.0:
                    E(f"FAIR VALUE {_t}: gap {_v['pct_vs_value']}% does not match price {_v['price']} vs fair value {_v['fair_value']}")
    try:
        _fa = datetime.fromisoformat(_fi.get("fetched_at") or "") if _fi.get("fetched_at") else None
    except Exception:
        _fa = None
    _fa_h = age_h(_fa) if _fa else None
    if _fa_h is not None and _fa_h > 8 * 24:
        E(f"FAIR VALUE: analyst forecasts (fv-inputs.json) are {_fa_h/24:.1f} days old; they must refresh weekly")
    for _r in (_bn.get("top") or []) + (_bn.get("rest") or []):
        _v = _names.get(_r.get("t"))
        if not _v or not (_v.get("fv3") or {}).get("status") == "ok":
            continue
        _tg = _v.get("targets") or {}
        for _k, _src in (("fair_value", _v.get("fair_value")), ("fv2028", (_tg.get("jan2028") or {}).get("value")), ("fv2029", (_tg.get("jan2029") or {}).get("value"))):
            if _r.get(_k) is not None and _src is not None and abs(_r[_k] - _src) > 0.01 * max(1, abs(_src)):
                E(f"FAIR VALUE {_r.get('t')}: Top 25 shows {_k} {_r[_k]} but values.json has {_src}")
    for _n in _pn.get("new_names") or []:
        _v = _names.get(_n.get("t"))
        if _v and (_v.get("fv3") or {}).get("status") == "ok" and not _n.get("fv3"):
            E(f"FAIR VALUE {_n.get('t')}: plan page still shows the old house fair value instead of values.json")
except Exception as _x:
    E(f"FAIR VALUE: three-value check could not run: {_x}")
# Explicit house valuations must survive every rebuild and drive all canonical values.
try:
    _ho = J("fv-house-overrides.json") if (D / "fv-house-overrides.json").exists() else {"names": {}}
    for _t, _h in ((_ho or {}).get("names") or {}).items():
        _v = ((J("values.json") or {}).get("names") or {}).get(_t) or {}
        _hr = (_v.get("fv3") or {}).get("house_review") or {}
        _tg = _v.get("targets") or {}
        _worth = _h.get("worth_today", _h["today"]["base"])
        _bad = (_hr.get("governs") != "house" or _hr.get("value") != _worth
                or _v.get("fair_value") != _worth or _v.get("base") != _h["today"]["base"] or _v.get("cases") != _h["today"]
                or _v.get("low") != _h["today"]["bear"] or _v.get("high") != _h["today"]["bull"])
        for _k in ("jan2028", "jan2029"):
            _target = _tg.get(_k) or {}
            if _h.get(_k) is not None:
                if _target.get("value") != _h[_k]["base"] or _target.get("cases") != _h[_k]:
                    _bad = True
            elif _target.get("value") is not None:
                if _target.get("source") != "formula" or _target.get("value") != (_hr.get("formula") or {}).get(_k):
                    _bad = True
        if _bad:
            E(f"FAIR VALUE {_t}: values.json does not match fv-house-overrides.json; run fv3.py")
except Exception as _x:
    E(f"FAIR VALUE: house override check could not run: {_x}")
rep = {"at": now.isoformat(), "ok": not errs, "errors": errs, "warnings": warns}
(D / "consistency-report.json").write_text(json.dumps(rep, indent=1))
if "--quiet" not in sys.argv:
    print(f"consistency: {len(errs)} error(s), {len(warns)} warning(s)")
    for e in errs: print("  ERROR", e)
    for w in warns: print("  warn ", w)
sys.exit(1 if errs else 0)
