#!/usr/bin/env python3
"""Builds plan-now.json, the data behind plan.html (The plan page).

LIVE on every refresh (never typed in): book value/cash/as-of (book.json), scores and prices (ranking.json),
positions, puts and perps (book.json), Hyperliquid resting orders (public read-only info API, best effort),
Oct 2028 model (projections-2028.json), 2x/5x targets (pace-anchor.json), short-idea text (plans.json).
DECISIONS (what Pablo decided, with dates) live in plan-config.json, hand-edited; this script stamps their age.
Read-only. Never places or changes an order. Run after book.json is refreshed (refresh_orch.py does this)."""
import json, re, sys, urllib.request
from datetime import datetime, date, timezone, timedelta
from pathlib import Path

D = Path(__file__).resolve().parent
def L(n, default=None):
    try: return json.loads((D / n).read_text())
    except Exception: return default

import regen_sizing
bk, rk, cfg, proj, anc, plans = L("book.json", {}), L("ranking.json", {}), L("plan-config.json", {}), L("projections-2028.json", {}), L("pace-anchor.json", {}), L("plans.json", {})
ET = timezone(timedelta(hours=-5))
now = datetime.now(ET)
fmt_et = lambda d: d.strftime("%b %-d, %Y %-I:%M %p ET")
book = float(bk.get("totals", {}).get("book_usd") or 0)
board = {r["tk"]: r for r in rk.get("board", [])}

def base(sym):
    s = re.sub(r"\s*\((staked)\)", "", str(sym or ""), flags=re.I)
    s = re.sub(r"-PERP$", "", s)
    s = re.sub(r"^W(ETH)$", r"\1", s)
    return s.split(" ")[0].upper()
OPT = re.compile(r"^([A-Z.]+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$")
def opt(sym):
    m = OPT.match(str(sym or ""))
    if not m: return None
    return dict(u=m.group(1), exp="20%s-%s-%s" % (m.group(2), m.group(3), m.group(4)), cp=m.group(5), strike=int(m.group(6)) / 1000)

CORE = set(cfg.get("core_names", []))
TAILSYM = {"PHYS", "GLD", "IAU", "SLV", "PSLV", "XLE", "USO", "DBA", "HYG", "QQQ", "SPY", "TLT"}
CASHSYM = {"USDC", "USD", "USDT", "USDG", "PYUSD", "DAI"}
CHALLENGED = {"UNI"}
# Dec 14: from the master plan (plan-config.json names via master_plan.py). VVV is Board, PONS is Kept.
_M = {t: r for t, r in (cfg.get("names") or {}).items() if not t.startswith("_")}
DEAD = {t for t, r in _M.items() if r.get("role") in ("exiting", "waiting_on_adriano")}
CHALLENGED = set()  # UNI is waiting on Adriano (master), not a separate bucket
BOARDSET = {t for t, r in _M.items() if r.get("role") in ("board", "kept")}
_ALIAS = {a.upper(): t for t, r in _M.items() for a in (r.get("aliases") or [])}

# ---- classify the book the same way the Sleeves page does ----
S = dict(core={}, board={}, tail={}, chal={}, dead={}, dust=0.0, puts=[], perps=[], cash=0.0)
def add(bucket, key, p, acct):
    r = S[bucket].setdefault(key, dict(t=key, mv=0.0, qty=0.0, accts=set(), buyer=set()))
    r["mv"] += float(p.get("mv") or 0); r["qty"] += float(p.get("qty") or 0); r["accts"].add(acct)
    if p.get("buyer"): r["buyer"].add(p["buyer"])
for ac, ps in (bk.get("positions") or {}).items():
    for p in ps or []:
        sym, mv, kind = str(p.get("symbol") or ""), float(p.get("mv") or 0), p.get("kind")
        if kind in ("cash", "fiat") or base(sym) in CASHSYM:
            S["cash"] += mv; continue
        if kind == "perp":
            S["perps"].append(dict(t=base(sym), side=p.get("side"), qty=p.get("qty"), entry=p.get("entry"), mark=p.get("mark"), upnl=p.get("uPnL"), lev=p.get("leverage"), liq=p.get("liq"), notional=p.get("notional"))); continue
        if kind == "option":
            o = opt(sym)
            if o and o["cp"] == "P" and (p.get("qty") or 0) < 0:
                n = abs(p["qty"]); credit = abs(p.get("cost_basis") or 0); mark = abs(p.get("mark") or 0)
                dte = (date.fromisoformat(o["exp"]) - now.date()).days
                S["puts"].append(dict(u=o["u"], strike=o["strike"], exp=o["exp"], dte=dte, qty=int(n), coll=o["strike"] * 100 * n, credit=credit, mark=mark,
                                      captured_pct=round((1 - mark / credit) * 100) if credit else None, upnl=p.get("uPnL"), acct=ac)); continue
            if o and o["u"] in DEAD: add("dead", o["u"], p, ac); continue
            if o and o["u"] in CORE: add("core", o["u"], p, ac); continue
            add("board", o["u"] if o else sym, p, ac); continue
        t = base(sym)
        if t.startswith("JUPSOL"): t = "SOL"
        t = _ALIAS.get(sym.upper(), t)
        if t in CORE: add("core", t, p, ac); continue
        if t in TAILSYM: add("tail", t, p, ac); continue
        if t in CHALLENGED: add("chal", t, p, ac); continue
        if kind == "stock" and t not in DEAD: add("board", t, p, ac); continue
        if t in DEAD: add("dead", t, p, ac); continue
        if t in BOARDSET: add("board", t, p, ac); continue
        if mv > 0.5: S["dust"] += mv
sum_mv = lambda b: sum(r["mv"] for r in S[b].values())
hl_pool = float((bk.get("hl_live") or {}).get("pool_usd") or bk.get("hl_account_value") or 0)
act = dict(Core=sum_mv("core"), Board=sum_mv("board"), Puts=sum(p["coll"] for p in S["puts"]), Perp=hl_pool, Tail=sum_mv("tail"))

# ---- Hyperliquid resting orders (public read-only info API, best effort) ----
orders, orders_err = [], None
try:
    addr = None
    for v in (bk.get("venue_pnl") or {}).get("venues", []):
        if v.get("id") == "hyperliquid" and re.match(r"^0x[0-9a-fA-F]{40}$", v.get("account") or ""): addr = v["account"]
    if not addr: raise RuntimeError("no Hyperliquid address in book.json")
    for dex in ("", "xyz"):
        req = urllib.request.Request("https://api.hyperliquid.xyz/info", data=json.dumps({"type": "frontendOpenOrders", "user": addr, "dex": dex}).encode(), headers={"Content-Type": "application/json"})
        for x in json.load(urllib.request.urlopen(req, timeout=20)):
            coin = str(x.get("coin", "")).replace("xyz:", "")
            if coin == "@107": coin = "HYPE"
            orders.append(dict(t=coin, side="buy" if x.get("side") == "B" else "sell", sz=float(x.get("sz") or 0), px=float(x.get("limitPx") or 0),
                               reduce=bool(x.get("reduceOnly")), trigger=bool(x.get("isTrigger")), trigger_px=float(x.get("triggerPx") or 0), otype=x.get("orderType"), venue="xyz" if dex else "main"))
except Exception as e:
    orders, orders_err = None, str(e)[:160]
for _co in (bk.get("cb_open_orders") or []):
    if orders is None: orders = []
    orders.append(dict(t=str(_co.get("t") or ""), side=str(_co.get("side") or "buy"), sz=float(_co.get("sz") or 0), px=float(_co.get("px") or 0),
                       reduce=False, trigger=False, trigger_px=0.0, otype="Limit GTC" + (" (post-only)" if _co.get("post_only") else ""), venue="coinbase"))

LIVE_PX = {}
# Dec 20 audit: a venue whose sync is stale (E*TRADE, disabled since Dec 15) carries an old mark;
# prefer a live venue's mark for the same name, and fall back to the stale mark only if no live one exists.
_STALE_AC = {v.get("id") for v in (bk.get("stale_venues") or []) if isinstance(v, dict)}
_STALE_PX = {}
for _ac, _ps in (bk.get("positions") or {}).items():
    for _p in _ps or []:
        if _p.get("kind") in ("stock", "crypto", "perp") and _p.get("mark"):
            _t = base(_p.get("symbol"))
            if _t.startswith("JUPSOL"): _t = "SOL"
            if _ac in _STALE_AC: _STALE_PX.setdefault(_t, float(_p["mark"]))
            else: LIVE_PX.setdefault(_t, float(_p["mark"]))
for _t, _v in _STALE_PX.items(): LIVE_PX.setdefault(_t, _v)
try:
    _req_m = urllib.request.Request("https://api.hyperliquid.xyz/info", data=json.dumps({"type": "allMids", "dex": "xyz"}).encode(), headers={"Content-Type": "application/json"})
    for _k, _v in (json.load(urllib.request.urlopen(_req_m, timeout=15)) or {}).items():
        _tk = str(_k).replace("xyz:", "")
        if _tk and _v is not None: LIVE_PX.setdefault(_tk, float(_v))
except Exception:
    pass
try:
    _vals = json.load(open(Path(__file__).resolve().parent / "values.json"))
    _vdict = _vals.get("names") or _vals.get("items") or _vals.get("values") or _vals
    if isinstance(_vdict, dict):
        for _k, _v in _vdict.items():
            if isinstance(_v, dict) and (_v.get("price") or _v.get("price_now")):
                LIVE_PX.setdefault(_k, float(_v.get("price") or _v.get("price_now")))
except Exception:
    pass
def price_of(t):
    if t in LIVE_PX: return LIVE_PX[t]
    r = board.get(t)
    return r.get("px") if r else None
def price_src(t):
    return "book" if t in LIVE_PX else ("rescore" if board.get(t) else None)
def score_of(t):
    r = board.get(t)
    return r.get("score") if r else None

# ---- core ----
core_rows = []
for t in cfg.get("core_names", []):
    r = S["core"].get(t)
    pr = [p for p in S["puts"] if p["u"] == t]
    pp = [p for p in S["perps"] if p["t"] == t]
    ords = [o for o in (orders or []) if o["t"] == t]
    core_rows.append(dict(t=t, score=score_of(t), mv=round(r["mv"]) if r else 0, pct=round(r["mv"] / book * 100, 1) if (r and book) else 0, held=bool(r),
        price=price_of(t), price_src=price_src(t), note=cfg.get("core_notes", {}).get(t),
        perps=[dict(side=x["side"], qty=x["qty"], entry=x["entry"], upnl=round(x["upnl"] or 0)) for x in pp],
        puts=[dict(strike=x["strike"], exp=x["exp"]) for x in pr],
        orders=[dict(side=o["side"], sz=o["sz"], px=o["px"], reduce=o["reduce"], trigger=o["trigger"], trigger_px=o["trigger_px"]) for o in ords]))

# ---- puts ----
total_coll = sum(p["coll"] for p in S["puts"])
puts = dict(rows=S["puts"], n=len(S["puts"]), coll=round(total_coll), coll_pct=round(total_coll / book * 100, 1) if book else None)
for p in puts["rows"]:
    p["underlying_price"] = price_of(p["u"]); p["price_src"] = price_src(p["u"]); p["vs_strike_pct"] = round((p["underlying_price"] / p["strike"] - 1) * 100, 1) if p.get("underlying_price") else None
    p["note"] = cfg.get("puts", {}).get("notes", {}).get(p["u"])
    p["coll"] = round(p["coll"])

# ---- active: open perps, resting orders, shorts ----
E = {e["id"]: e for e in plans.get("entries", [])}
shorts = []
for s in cfg.get("active", {}).get("shorts", []):
    row = dict(t=s["t"], score=score_of(s["t"]), price=price_of(s["t"]), price_src=price_src(s["t"]))
    ents = [E[i] for i in s.get("plan_ids", []) if i in E]
    if ents and all(e.get("status") == "planned" for e in ents):
        row["venue"] = s.get("venue"); row["levels"] = [e.get("trigger") for e in ents]; row["notes"] = ents[0].get("notes"); row["plan_as_of"] = ents[0].get("created_et")
    else:
        row["note"] = s.get("note") or "Plan levels were withdrawn or changed in the plan log. Re-check before using."
    shorts.append(row)

# ---- new and planned names ----
held_syms = {r_["t"] for b in ("core", "board") for r_ in S[b].values()}
opt_unders = {}
for ac, ps in (bk.get("positions") or {}).items():
    for p in ps or []:
        o = opt(p.get("symbol"))
        if o: opt_unders.setdefault(o["u"], []).append(p.get("symbol"))
new_rows = []
for n in cfg.get("new_names", []):
    t = n["t"]
    in_book = (t in held_syms) or (t in opt_unders and t not in {p["u"] for p in S["puts"]})
    row = dict(n, score=score_of(t), price=price_of(t), price_src=price_src(t), in_book=bool(in_book))
    try:
        _vv = (json.loads((D / "values.json").read_text()).get("names") or {}).get(t) or {}
    except Exception:
        _vv = {}
    if (_vv.get("fv3") or {}).get("status") == "ok":   # Dec 17, 2026: one number everywhere (values.json / fv3.py)
        _m = lambda x: ("$" + format(x, ",.0f")) if x and x >= 1000 else (("$%.2f" % x) if x is not None else "n/a")
        _t = _vv.get("targets") or {}
        row["house_fv"] = n.get("fv")
        row["fv3"] = "%s · Jan 2028 estimate %s · Jan 2029 estimate %s" % (_m(_vv.get("fair_value")), _m((_t.get("jan2028") or {}).get("value")), _m((_t.get("jan2029") or {}).get("value")))
        row["fv"] = _m(_vv.get("fair_value"))
    new_rows.append(row)

# ---- Adriano-bought, off limits ----
off = []
for ac, ps in (bk.get("positions") or {}).items():
    for p in ps or []:
        if p.get("buyer") == "A" and p.get("kind") != "cash" and abs(float(p.get("mv") or 0)) >= 50:
            off.append(dict(t=(base(p["symbol"]) if (" " not in re.sub(r"\s*\(staked\)", "", str(p["symbol"]), flags=re.I)) else re.sub(r"\s*\(staked\)", "", str(p["symbol"]), flags=re.I).title()[:30]), mv=round(p["mv"]), acct=ac))
agg = {}
for o in off:
    a = agg.setdefault(o["t"], dict(t=o["t"], mv=0)); a["mv"] += o["mv"]
off_rows = sorted(agg.values(), key=lambda x: -x["mv"])
for o in off_rows: o["keep"] = cfg.get("adriano", {}).get("keep", {}).get(o["t"])

# ---- sizing (one definition of "names" shared with sizing.html and sleeves.html) ----
SZ = regen_sizing.build()
(D / "sizing.json").write_text(json.dumps(SZ, indent=1, ensure_ascii=False, default=str))
# ---- names count ----
cnt = SZ["count"]
considering = [n["t"] for n in cfg.get("new_names", []) if n["kind"] in ("synthetic", "stock", "watch")]

# ---- sleeves table ----
P = proj or {}
sleeve_rows = []
for s in cfg.get("sleeves", []):
    k = s["key"]; base_end = ((P.get("scen", {}).get("Base", {}).get("sleeves", {}).get(k)) or {}).get("end")
    start = (P.get("starts") or {}).get(k)
    sleeve_rows.append(dict(s, today=round(act.get(k, 0)), today_pct=round(act.get(k, 0) / book * 100, 1) if book else None, model_start=start, model_base_end=base_end))
scen = {n: dict(end=v.get("end"), mult=v.get("mult")) for n, v in (P.get("scen") or {}).items()}

# ---- dated items still in window ----
today = now.date().isoformat()
dated = [i for i in cfg.get("dated_items", []) if i.get("from", "0") <= today <= i.get("until", "9999")]

# ---- CTA (top of page) ----
cta = []
crdo = next((n for n in new_rows if n["t"] == "CRDO"), None)
if crdo:
    cta.append(dict(k="crdo", text="CRDO synthetic: " + SZ["top_actions"][0]["text"] if crdo["in_book"] else "CRDO synthetic: limit orders are resting (per Pablo). Nothing shows in the account yet, so it stays planned until a fill appears."))
    if crdo["in_book"]:
        crdo["orders_note"] = "The calls show in the account. The two June $85 puts do not yet, so this is half built. Robinhood resting orders are not visible to us." if not any(p["u"] == "CRDO" for p in S["puts"]) else "Both legs show in the accounts."
av = next((p for p in puts["rows"] if p["u"] == "AVGO"), None)
if av:
    px_ = av.get("underlying_price")
    cta.append(dict(k="avgo", text="AVGO $%d put expires %s (%d days)%s. Talk through the roll this week." % (av["strike"], datetime.fromisoformat(av["exp"]).strftime("%b %-d"), av["dte"], (", AVGO is about %.0f%% above the strike" % ((px_ / av["strike"] - 1) * 100)) if px_ else "")))
for d in dated: cta.append(dict(k=d.get("tag", "dated"), text=d["text"]))
cw = next((s for s in shorts if s["t"] == "CRWV" and s.get("levels")), None)
if cw and cw.get("price"): cta.append(dict(k="crwv", text="CRWV short watch: %s at Friday's close. Only short a weak bounce into the $46–47 zone; stand down above a daily close of $49.50." % ("$%.2f" % cw["price"])))

# ---- age of decisions ----
dec_date = date.fromisoformat(cfg.get("decisions_as_of_date", today))
out = dict(
    generated_et=fmt_et(now), generated_iso=now.isoformat(timespec="seconds"),
    book_as_of_et=bk.get("as_of_et"), ranking_as_of=rk.get("as_of"),
    decisions_as_of_et=cfg.get("decisions_as_of_et"), decisions_age_days=(now.date() - dec_date).days,
    book_usd=round(book), cash_usd=round(float(bk.get("totals", {}).get("cash_usd") or 0)), cash_pct=bk.get("totals", {}).get("cash_pct"),
    goal=dict(cfg.get("goal", {}), x2_usd=(anc.get("targets") or {}).get("x2_usd"), x5_usd=(anc.get("targets") or {}).get("x5_usd"), end=(anc.get("targets") or {}).get("end"), anchor_day=anc.get("anchor_day")),
    cta=cta, core=dict(rule=cfg.get("core_rule"), rows=core_rows, mv=round(act["Core"]), pct=round(act["Core"] / book * 100, 1) if book else None),
    active=dict(intro=cfg.get("active", {}).get("intro"), stops_note=cfg.get("active", {}).get("stops_note"), shorts_rule=cfg.get("active", {}).get("shorts_rule"),
                perps=[dict(t=x["t"], side=x["side"], qty=x["qty"], entry=x["entry"], mark=x["mark"], upnl=round(x["upnl"] or 0), lev=x["lev"]) for x in S["perps"]],
                orders=orders, orders_error=orders_err, orders_as_of=fmt_et(now), shorts=shorts),
    puts=dict(puts, intro=cfg.get("puts", {}).get("intro"), rules=cfg.get("puts", {}).get("rules"), n_min=cfg["puts"]["n_min"], n_max=cfg["puts"]["n_max"], coll_lo=cfg["puts"]["coll_lo"], coll_hi=cfg["puts"]["coll_hi"]),
    sleeves=dict(rows=sleeve_rows, scen=scen, model_asof=P.get("asof"), note=cfg.get("sleeves_note")),
    names=dict(target_lo=cfg["book_size"]["target_lo"], target_hi=cfg["book_size"]["target_hi"], note=cfg["book_size"]["note"], core=cnt["core"], board=cnt["board"], kept=cnt["kept"], exiting=cnt["exit"],
               held_total=cnt["held_total"], adriano=cnt["adriano"], lottery_tokens=cnt["lottery_tokens"], end_state=len(SZ["end_state"]), considering=considering,
               counted="Exit-list names ARE counted. The %d lottery and dust tokens are not." % cnt["lottery_tokens"]),
    sizing=dict(too_small_holdings=SZ["small"]["holdings"], too_small_tickets=SZ["small"]["tickets"], too_small_orders=SZ["small"]["orders"], freed_now=SZ["freed"]["now_total"], freed_adriano=SZ["freed"]["adriano_total"],
                new_money=SZ["deploy"]["total"] - 17000, put_backing=17000, bids_kept=SZ["deploy"]["bids_kept"], top=SZ["top_actions"][:5], generated_et=SZ["generated_et"]),
    new_names=new_rows, new_names_source=cfg.get("new_names_source"), price_note="Prices and scores are from the %s house rescore." % (rk.get("as_of") or "latest"),
    off_limits=dict(rows=off_rows, note=cfg.get("adriano", {}).get("note")), rules=cfg.get("rules", []),
)
(D / "plan-now.json").write_text(json.dumps(out, indent=1, ensure_ascii=False, default=str))
print("plan-now.json: book $%s, %d core rows, %d puts, %s HL orders, %d CTA items, decisions %sd old" % (f"{out['book_usd']:,}", len(core_rows), len(S["puts"]), (len(orders) if orders is not None else "n/a"), len(cta), out["decisions_age_days"]))
