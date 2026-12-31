#!/usr/bin/env python3
"""Builds sizing.json (data behind sizing.html) and, with --md, the journal markdown copy.
LIVE: book.json (every holding on every venue), ranking.json (scores, house fair values), Hyperliquid public
read-only info API (resting orders, marks). CALLS and sizes live in sizing-config.json (hand-edited).
Read-only. Never places, cancels or changes an order."""
import json, math, re, sys, urllib.request
from datetime import datetime, date, timezone, timedelta
from pathlib import Path

D = Path(__file__).resolve().parent
def L(n, d=None):
    try: return json.loads((D / n).read_text())
    except Exception: return d
ET = timezone(timedelta(hours=-5))

OPT = re.compile(r"^([A-Z.]+)\s+(\d{2})(\d{2})(\d{2})([CP])(\d{8})$")
def opt(sym):
    m = OPT.match(str(sym or ""))
    return dict(u=m.group(1), exp="20%s-%s-%s" % m.group(2, 3, 4), cp=m.group(5), strike=int(m.group(6)) / 1000) if m else None

def ncdf(x): return 0.5 * (1 + math.erf(x / math.sqrt(2)))
def bs_call(S, K, T, r, v):
    if T <= 0: return max(S - K, 0)
    d1 = (math.log(S / K) + (r + v * v / 2) * T) / (v * math.sqrt(T)); d2 = d1 - v * math.sqrt(T)
    return S * ncdf(d1) - K * math.exp(-r * T) * ncdf(d2)

def hl_read(bk):
    out = dict(orders=None, mids={}, err=None)
    try:
        addr = next(v["account"] for v in (bk.get("venue_pnl") or {}).get("venues", []) if v.get("id") == "hyperliquid" and re.match(r"^0x[0-9a-fA-F]{40}$", v.get("account") or ""))
        def post(b):
            req = urllib.request.Request("https://api.hyperliquid.xyz/info", data=json.dumps(b).encode(), headers={"Content-Type": "application/json"})
            return json.load(urllib.request.urlopen(req, timeout=20))
        orders = []
        for dex in ("", "xyz"):
            out["mids"].update(post({"type": "allMids", "dex": dex}))
            for x in post({"type": "frontendOpenOrders", "user": addr, "dex": dex}):
                _tk = str(x.get("coin", "")).replace("xyz:", ""); _tk = "HYPE" if _tk == "@107" else _tk
                orders.append(dict(t=_tk, side="buy" if x.get("side") == "B" else "sell", sz=float(x.get("sz") or 0), px=float(x.get("limitPx") or 0),
                                   reduce=bool(x.get("reduceOnly")), trigger=bool(x.get("isTrigger")), trigger_px=float(x.get("triggerPx") or 0), otype=x.get("orderType")))
        out["orders"] = orders
    except Exception as e:
        out["err"] = str(e)[:160]
    return out

def build(hl=None):
    bk, rk, vals, cfg = L("book.json", {}), L("ranking.json", {}), L("values.json", {}), L("sizing-config.json", {})
    R = cfg["rules"]; book = float(bk["totals"]["book_usd"]); now = datetime.now(ET)
    board = {r["tk"]: r for r in rk.get("board", [])}
    V = (vals or {}).get("names", {})
    PL = cfg["platform_names"]; MK = cfg["merge_keys"]; DISP = cfg["display"]
    CORE = set(cfg["core"]); KEPT = set(cfg["kept_names"]); EXIT = set(cfg["exit_names"]); BOARD_KEEP = set(cfg.get("board_keep_names") or [])
    # Dec 14: roles come from the master plan (plan-config.json names). sizing-config lists are synced copies.
    _MP = {t: r for t, r in (L("plan-config.json", {}).get("names") or {}).items() if not t.startswith("_")}
    if _MP:
        CORE = {t for t, r in _MP.items() if r["role"] == "core"}; KEPT = {t for t, r in _MP.items() if r["role"] == "kept"}
        EXIT = {t for t, r in _MP.items() if r["role"] in ("exiting", "waiting_on_adriano")}
        BOARD_KEEP = BOARD_KEEP | {t for t, r in _MP.items() if r["role"] == "board"}  # held crypto names that are Board, never lottery (VVV, Dec 14)
    hl = hl if hl is not None else hl_read(bk)
    mids = hl.get("mids", {})

    def key_of(sym):
        s = str(sym).upper().strip()
        if s in MK: return MK[s]
        s2 = re.sub(r"\s*\(STAKED\)", "", s)
        s2 = re.sub(r"-PERP$", "", s2)
        if s2 in MK: return MK[s2]
        return DISP.get(s2, s2)

    names = {}; cash = []; puts = []; opts = []
    def N(k):
        return names.setdefault(k, dict(name=k, value=0.0, exposure=0.0, parts=[], platforms={}, buyers=set(), upnl=0.0, cost=0.0, has_cost=True, kinds=set()))
    for ac, ps in (bk.get("positions") or {}).items():
        for p in ps or []:
            sym, mv, kind = str(p.get("symbol") or ""), float(p.get("mv") or 0), p.get("kind")
            plat = PL.get(ac, ac)
            if kind in ("cash", "fiat") or key_of(sym) in ("USDC", "USD", "USDT", "USDG", "PYUSD", "DAI"):
                cash.append(dict(platform=plat, symbol=sym, usd=mv)); continue
            if kind == "option":
                o = opt(sym)
                if o and o["cp"] == "P" and (p.get("qty") or 0) < 0:
                    n = abs(p["qty"]); credit = abs(p.get("cost_basis") or 0); mark = abs(p.get("mark") or 0)
                    puts.append(dict(u=o["u"], strike=o["strike"], exp=o["exp"], dte=(date.fromisoformat(o["exp"]) - now.date()).days, qty=int(n), coll=o["strike"] * 100 * n,
                                     left_usd=mark * 100 * n, credit_usd=credit * 100 * n, captured=round((1 - mark / credit) * 100) if credit else None, platform=plat, buyer=p.get("buyer")))
                    continue
                if o and (p.get("qty") or 0) > 0:
                    opts.append(dict(u=o["u"], cp=o["cp"], strike=o["strike"], exp=o["exp"], qty=int(p["qty"]), mark=float(p.get("mark") or 0), mv=mv, cost=float(p.get("cost_basis") or 0), platform=plat, buyer=p.get("buyer"), upnl=float(p.get("uPnL") or 0)))
                    n_ = N(o["u"]); n_["value"] += mv; n_["exposure"] += mv; n_["parts"].append(dict(platform=plat, what="%d %s $%g %s" % (p["qty"], "call" if o["cp"] == "C" else "put", o["strike"], o["exp"]), usd=round(mv))); n_["platforms"][plat] = n_["platforms"].get(plat, 0) + mv
                    n_["buyers"].add(p.get("buyer")); n_["upnl"] += float(p.get("uPnL") or 0)
                    continue
                continue
            k = key_of(sym); n_ = N(k); n_["kinds"].add(kind)
            if kind == "perp":
                expo = abs(float(p.get("notional") or (p.get("qty", 0) * p.get("mark", 0))))
                n_["exposure"] += expo; n_["value"] += expo
                n_["parts"].append(dict(platform=plat, what="%s perp %s %g from $%g (%s×)" % ("long" if p.get("side") == "long" else "short", k, p.get("qty"), p.get("entry"), p.get("leverage")), usd=round(expo)))
                n_["platforms"][plat] = n_["platforms"].get(plat, 0) + expo; n_["upnl"] += float(p.get("uPnL") or 0); n_["buyers"].add(p.get("buyer")); n_["has_cost"] = False
                continue
            n_["value"] += mv; n_["exposure"] += mv
            n_["parts"].append(dict(platform=plat, what="%s %s" % (("%g" % round(p.get("qty") or 0, 4)), sym), usd=round(mv)))
            n_["platforms"][plat] = n_["platforms"].get(plat, 0) + mv
            n_["buyers"].add(p.get("buyer")); n_["upnl"] += float(p.get("uPnL") or 0) if p.get("uPnL") is not None else 0
            if p.get("cost_total") is not None: n_["cost"] += float(p["cost_total"])
            elif p.get("cost_basis") is not None and p.get("qty"): n_["cost"] += float(p["cost_basis"]) * float(p["qty"])
            else: n_["has_cost"] = False

    def ladder_fv(t):
        b = board.get(t) or {}; fv = (b.get("ladder") or {}).get("fv") or {}
        if fv.get("base"): return fv["base"], "house review"
        if fv.get("lo") and fv.get("hi"): return (fv["lo"] + fv["hi"]) / 2, "house band midpoint"
        return None, None
    def live_px(t):
        for kk in (("xyz:" + t), t):
            if mids.get(kk): return float(mids[kk])
        return (board.get(t) or {}).get("px")

    # ---- holdings table ----
    rows = []; lottery = dict(name="LOTTERY AND DUST", value=0.0, parts=[], platforms={}, count=0)
    for k, n in names.items():
        tokenish = bool(n["kinds"]) and n["kinds"] <= {"crypto", "defi"} and k not in CORE and k not in KEPT and k not in EXIT and k not in BOARD_KEEP
        if (n["value"] < 1000 and k not in CORE and k not in KEPT) or tokenish:
            if not (k in EXIT):
                lottery["value"] += n["value"]; lottery["count"] += 1; lottery["parts"].append(dict(name=k, usd=round(n["value"]), platform=", ".join(sorted(n["platforms"])))); continue
        rows.append(n)
    rows.sort(key=lambda r: -r["value"])
    adr = lambda n: ("A" in n["buyers"])
    out_rows = []
    for n in rows:
        k = n["name"]; value = n["value"]; px_ = live_px(k)
        fv, fvsrc = ladder_fv(k)
        up, basis = R["default_move"], "a 20% move"
        if fv and px_ and fv > px_:
            up = min(fv / px_ - 1, R["fv_cap"]); basis = "a move to fair value (+%d%%)" % round(up * 100) + (", capped" if fv / px_ - 1 > R["fv_cap"] else "")
        good = value * up
        # CRDO calls: model the long calls
        extra = None
        if k == "CRDO":
            calls = [o for o in opts if o["u"] == "CRDO" and o["cp"] == "C"]
            if calls and px_:
                c = calls[0]; T = (date.fromisoformat(c["exp"]) - now.date()).days / 365.0
                target = fv or px_ * 1.2
                v_now = bs_call(px_, c["strike"], T, 0.0425, 0.89); v_t = bs_call(target, c["strike"], T, 0.0425, 0.89)
                good = max(0.0, (v_t - v_now)) * 100 * c["qty"]
                basis = "model estimate if CRDO reaches the house fair value (~$%d); not a quote" % round(target)
                extra = dict(paid_usd=round(c["cost"] * 100 * c["qty"]), exposure_shares=100 * c["qty"])
        call = dict(cfg["calls"].get(k) or cfg["calls"].get("LOTTERY"))
        if adr(n) and k not in CORE and k not in KEPT: call["call"] = "talk_adriano"
        if k in KEPT: call["call"] = "kept"
        if call.get("call") == "talk_adriano": call.setdefault("why", "Adriano bought this. Since Dec 18 Pablo decides what to do with it. No sale decided yet.")
        row = dict(name=k, role="Core" if k in CORE else ("Kept" if k in KEPT else ("Bought by Adriano" if call.get("call") == "talk_adriano" else ("Exit list" if k in EXIT else "Active pick"))),  # roles from plan-config names via master_plan.py sync
                   value=round(value), pct=round(value / book * 100, 2), platforms=[p for p, _ in sorted(n["platforms"].items(), key=lambda x: -x[1])],
                   good_usd=round(good), good_basis=basis, upnl=round(n["upnl"]) if n["has_cost"] or n["upnl"] else None, score=(board.get(k) or {}).get("score"),
                   price=px_, buyer="A" if adr(n) else ("++" if "++" in n["buyers"] else ("P" if "P" in n["buyers"] else "untagged")), parts=n["parts"],
                   small_dollars=good < R["min_good_usd"], small_pct=value / book * 100 < R["min_pct_book"], extra=extra)
        row.update(call)
        # size-up math
        if call.get("target_units") and px_:
            tv = call["target_units"] * px_
            row["target_usd"] = round(tv); row["target_pct"] = round(tv / book * 100, 1); row["add_usd"] = round(max(0, tv - value))
            row["good_at_target"] = round(tv * up)
        out_rows.append(row)
    for pt in puts:
        u = pt["u"]; row = next((r for r in out_rows if r["name"] == u), None)
        part = dict(platform=pt["platform"], what="short %d × $%g put, %s" % (pt["qty"], pt["strike"], pt["exp"]), usd=round(pt["coll"]))
        if row is None:
            b = board.get(u) or {}
            row = dict(name=u, role="Put sleeve", value=0, pct=0, platforms=[], good_usd=0, good_basis="", upnl=None, score=b.get("score"), price=live_px(u), buyer=pt.get("buyer") or "P", parts=[], small_dollars=False, small_pct=False, extra=None)
            row.update(dict(cfg["calls"].get(u) or dict(call="keep", why="")))
            out_rows.append(row); row["_new"] = True
        row["value"] += round(pt["coll"]); row["pct"] = round(row["value"] / book * 100, 2); row["parts"].append(part)
        if pt["platform"] not in row["platforms"]: row["platforms"].append(pt["platform"])
        extra_good = round(pt["left_usd"])
        if row.get("_new"):
            row["good_usd"] = extra_good; row["good_basis"] = "keeping the premium still left on the put (the most it can make)"
        else:
            row["good_usd"] += extra_good; row["good_basis"] += " + the put premium still left ($%s)" % format(extra_good, ",")
        row["small_dollars"] = row["good_usd"] < R["min_good_usd"]; row["small_pct"] = row["value"] / book * 100 < R["min_pct_book"]
        row["put"] = dict(strike=pt["strike"], exp=pt["exp"], dte=pt["dte"], captured=pt["captured"], coll=round(pt["coll"]), left_usd=extra_good)
    out_rows.sort(key=lambda r: -r["value"])
    lot_call = dict(cfg["calls"]["LOTTERY"])
    lot_row = dict(name="Lottery and dust (%d tokens)" % lottery["count"], role="Lottery", value=round(lottery["value"]), pct=round(lottery["value"] / book * 100, 2), platforms=["Coinbase", "Solana wallet", "EVM wallet"],
                   good_usd=round(lottery["value"] * R["default_move"]), good_basis="a 20% move", small_dollars=True, small_pct=True, parts=sorted(lottery["parts"], key=lambda x: -x["usd"]), buyer="P", score=None, price=None, extra=None)
    lot_row.update(lot_call)

    # ---- resting orders (Hyperliquid, live) ----
    ords = []
    if hl.get("orders") is not None:
        by = {}
        for o in hl["orders"]:
            by.setdefault(o["t"], []).append(o)
        for t, os_ in by.items():
            buys = [o for o in os_ if o["side"] == "buy" and not o["trigger"]]; sells = [o for o in os_ if o["side"] == "sell" and not o["trigger"]]; trig = [o for o in os_ if o["trigger"]]
            fv, _ = ladder_fv(t); px_ = live_px(t)
            if buys:
                notional = sum(o["sz"] * o["px"] for o in buys)
                avgbid = notional / sum(o["sz"] for o in buys)
                up = min(fv / avgbid - 1, R["fv_cap"]) if (fv and fv > avgbid) else R["default_move"]
                good = notional * up
                c = dict(cfg["orders"].get(t) or dict(call="keep", why=""))
                ords.append(dict(name=t + " bids", ticker=t, kind="buy", notional=round(notional), pct=round(notional / book * 100, 2), platform="Hyperliquid", good_usd=round(good),
                                 good_basis=("a move from the bid to house fair value (capped at +50%)" if (fv and fv > avgbid) else "a 20% move from the bid"),
                                 detail=[("buy %g @ $%g" % (o["sz"], o["px"])) for o in buys], mark=px_, below_mark_pct=round((1 - max(o["px"] for o in buys) / px_) * 100, 1) if px_ else None,
                                 small_dollars=good < R["min_good_usd"], small_pct=notional / book * 100 < R["min_pct_book"], **c))
            if sells:
                notional = sum(o["sz"] * o["px"] for o in sells)
                c = dict(cfg["orders"].get(t) or dict(call="keep", why=""))
                ords.append(dict(name=t + " take-profit", ticker=t, kind="sell", notional=round(notional), pct=round(notional / book * 100, 2), platform="Hyperliquid", good_usd=None, good_basis="Closes part of an open position",
                                 detail=[("sell %g @ $%g%s" % (o["sz"], o["px"], " (sell-only)" if o["reduce"] else "")) for o in sells], mark=px_, small_dollars=False, small_pct=False, **c))
            for o in trig:
                if o.get("side") == "buy" and not o.get("reduce"):
                    _tn = round(float(o.get("sz") or 0) * float(o.get("px") or o.get("trigger_px") or 0))
                    _tg = round(_tn * 0.20)
                    _tc = dict(cfg["orders"].get(t) or dict(call="keep", why="Conditional breakout buy order."))
                    ords.append(dict(name=t + " conditional buy", ticker=t, kind="trigger_buy", notional=_tn, pct=round(_tn / book * 100, 2) if book else 0, platform="Hyperliquid", good_usd=_tg, good_basis="a 20% move from the entry",
                                     detail=["buy %g @ $%g, trigger $%g" % (o["sz"], o["px"], o["trigger_px"])], mark=live_px(t), small_dollars=_tg < R["min_good_usd"], small_pct=(_tn / book * 100 < R["min_pct_book"]) if book else False, **_tc))
                else:
                    ords.append(dict(name=t + " stop-market order", ticker=t, kind="trigger", notional=None, pct=None, platform="Hyperliquid", good_usd=None, good_basis="Rule check",
                                     detail=["stop-market, trigger $%g (sell-only)" % o["trigger_px"]], call="rule", why="Pablo's rule is mental stops only. This stop is resting in the market. Cancel it by hand if you want it gone.", mark=live_px(t), small_dollars=False, small_pct=False))
    # ---- resting orders (Coinbase, live from book.json) ----
    _cb_by_t = {}
    for _co in (bk.get("cb_open_orders") or []):
        _t = str(_co.get("t") or "")
        if _t:
            _cb_by_t.setdefault(_t, []).append(_co)
    for _t, _rows in sorted(_cb_by_t.items()):
        _notional = sum(float(r.get("sz") or 0) * float(r.get("px") or 0) for r in _rows)
        _det = ["%s %g @ $%s" % (r.get("side", "buy"), float(r.get("sz") or 0), format(float(r.get("px") or 0), ",.2f")) for r in _rows]
        _good = _notional * 0.20
        _c = dict(cfg["orders"].get(_t) or dict(call="keep", why="Coinbase GTC post-only scale-in rung (Dec 31 tax-reset plan)."))
        ords.append(dict(name=_t + " bids (Coinbase)", ticker=_t, kind="buy", notional=round(_notional), pct=round(_notional / book * 100, 2) if book else 0, platform="Coinbase", good_usd=round(_good), good_basis="a 20% move from the bid", detail=_det, **_c))

    # ---- puts ----
    puts_sorted = sorted(puts, key=lambda x: -x["coll"])
    put_total = sum(p["coll"] for p in puts)
    crdo_legs = [o for o in opts if o["u"] == "CRDO"]
    crdo_put_in_book = False  # a short CRDO put would be in puts
    crdo_put_in_book = any(p["u"] == "CRDO" for p in puts)

    # ---- planned tickets ----
    planned = []
    for t in cfg["planned"]:
        p = dict(t); tk = t["ticker"]; px_ = live_px(tk); p.setdefault("status", "PLANNED, NOT PLACED")
        if t["kind"] == "synthetic":
            coll = t["contracts"] * t["strike"] * 100
            p.update(notional=coll, pct=round(coll / book * 100, 2), good_usd=None, good_basis="Backs the put sleeve; not an extra cash outlay if cash-secured", filled=crdo_put_in_book,
                     detail=["sell %d × June 17, 2027 $%g puts (%s)" % (t["contracts"], t["strike"], "in the account" if crdo_put_in_book else "not in the account yet"), "collateral $%s (%.1f%% of the book); third pair would be $%s" % (format(coll, ","), coll / book * 100, format(coll * 3 // 2, ","))],
                     small_dollars=False, small_pct=False)
            planned.append(p); continue
        if t["kind"] == "short":
            notional = t["units"] * t["entry"]; reward = t["units"] * (t["entry"] - t["target"]); risk = t["units"] * (t["cut"] - t["entry"])
            p.update(notional=round(notional), pct=round(notional / book * 100, 2), good_usd=round(reward), good_basis="to the first target ($%g)" % t["target"], risk_usd=round(risk), mark=px_ if px_ else None,
                     small_dollars=reward < R["min_good_usd"], small_pct=notional / book * 100 < R["min_pct_book"], detail=["sell short %d @ $%g, mental stop on a daily close above $%g, first target $%g" % (t["units"], t["entry"], t["cut"], t["target"])])
            planned.append(p); continue
        notional = t["units"] * t["entry"]; good = t["units"] * (t["fv"] - t["entry"]); risk = t["units"] * (t["entry"] - t["cut"])
        p.update(notional=round(notional), pct=round(notional / book * 100, 2), good_usd=round(good), good_basis="to house fair value ($%g)" % t["fv"], risk_usd=round(risk), mark=px_,
                 small_dollars=good < R["min_good_usd"], small_pct=notional / book * 100 < R["min_pct_book"], detail=["buy %d @ $%g, cut on a weekly close under $%g" % (t["units"], t["entry"], t["cut"])])
        if t.get("size_to"):
            sz = t["size_to"]; p.update(size_to_notional=round(sz * t["entry"]), size_to_good=round(sz * (t["fv"] - t["entry"])), size_to_risk=round(sz * (t["entry"] - t["cut"])), size_to_pct=round(sz * t["entry"] / book * 100, 1))
            p["risk_ok"] = p["size_to_risk"] <= R["risk_pct_book"] / 100 * book
        planned.append(p)
    # CSP sleeve row
    csp = dict(name="Put sleeve (cash-secured puts)", kind="sleeve", platform="E*TRADE + Robinhood", names=len(puts), coll=round(put_total), pct=round(put_total / book * 100, 1),
               lo=R["put_total_lo"], hi=R["put_total_hi"], cap_each=round(book * R["put_cap_pct_book"] / 100 if False else book * R["put_cap_pct_book"] / 100),
               over_cap=[p["u"] for p in puts if p["coll"] > book * R["put_cap_pct_book"] / 100], with_crdo=round(put_total + 17000), with_crdo3=round(put_total + 25500),
               left_usd=round(sum(p["left_usd"] for p in puts)))

    # ---- cash and totals ----
    cash_total = float(bk["totals"].get("cash_usd") or sum(c["usd"] for c in cash))
    hl_free = float((bk.get("hl_live") or {}).get("free_usd") or 0)
    bids_total = sum(o["notional"] for o in ords if o["kind"] == "buy")

    # ---- counts (one definition, shared with The Plan page and Sleeves) ----
    held_names = [r for r in out_rows]
    core_n = len([c for c in cfg["core"] if any(r["name"] == c for r in held_names) or any(p["u"] == c for p in puts)])
    put_only = []
    keepers_board = [r["name"] for r in held_names if r["role"] in ("Board", "Active pick", "Put sleeve")]
    kept_n = [r["name"] for r in held_names if r["role"] == "Kept"]
    exit_n = [r["name"] for r in held_names if r["role"] == "Exit list"]
    adriano_n = [r["name"] for r in held_names if r["role"] == "Waiting on Adriano" or (r["buyer"] == "A" and r["role"] not in ("Kept", "Core", "Exit list"))]
    count = dict(core=core_n, board=len(keepers_board) + len(put_only), board_names=keepers_board + put_only, kept=len(kept_n), exit=len(exit_n), exit_names=exit_n, adriano=len(adriano_n), adriano_names=adriano_n,
                 lottery_tokens=lottery["count"], held_total=core_n + len(keepers_board) + len(put_only) + len(kept_n) + len(exit_n) + len([n for n in adriano_n if n not in exit_n]))
    # end state
    es = []; es_total = 0.0
    byname = {r["name"]: r for r in out_rows}
    for e in cfg["end_state"]:
        r = byname.get(e["name"]); usd = e.get("target_usd")
        if usd is None:
            if e["name"] == "CBRS": usd = next((p["coll"] for p in puts if p["u"] == "CBRS"), None)
            elif e["name"] == "AVGO": usd = (r["value"] if r else 0) + next((p["coll"] for p in puts if p["u"] == "AVGO"), 0)
            elif e["name"] == "ETH":
                px_ = live_px("ETH") or (board.get("ETH") or {}).get("px"); usd = round(2 * px_) if px_ else None
            else: usd = r["value"] if r else None
        es.append(dict(e, usd=round(usd) if usd is not None else None, pct=round(usd / book * 100, 1) if usd else None, today=r["value"] if r else None))
        es_total += usd or 0

    # ---- freed vs deploy ----
    def val(nm): return (byname.get(nm) or {}).get("value", 0)
    eth_px = live_px("ETH") or 0
    eth_tot = byname.get("ETH", {}).get("value", 0)
    eth_sell = max(0, eth_tot - 2 * eth_px)
    # Dec 18, 2026 (Pablo): HOOD is kept, and DOWGE (DJI6930), OTK, ZCAT and STONK are kept as lottery tickets. None of them count as money to free.
    KEPT_LOTTERY = {"DJI6930", "OTK", "ZCAT", "STONK"}
    kept_lot_usd = sum(p["usd"] for p in lottery["parts"] if p["name"] in KEPT_LOTTERY)
    kept_lot_n = sum(1 for p in lottery["parts"] if p["name"] in KEPT_LOTTERY)
    freed_now = dict(ETH=round(eth_sell), LOTTERY=round(lottery["value"] - kept_lot_usd))  # VVV is held (Board), not exiting (Pablo, Dec 14)
    freed_adr = {n: val(n) for n in adriano_n}
    deploy = dict(
        crdo_puts_collateral=17000, planned_stock_tickets=0, bids_total=round(bids_total),
        size_ups=dict(HYPE=byname.get("HYPE", {}).get("add_usd", 0), SPCX=byname.get("SPCX", {}).get("add_usd", 0)), nu_size_to=next((p.get("size_to_notional") for p in planned if p["name"] == "NU"), 0))
    freed_sum = sum(freed_now.values()); freed_adr_sum = sum(freed_adr.values())
    # bids kept (after dropping TSM)
    kept_bids = sum(o["notional"] for o in ords if o["kind"] == "buy" and o.get("call") != "merge")
    drop_bids = sum(o["notional"] for o in ords if o["kind"] == "buy" and o.get("call") == "merge")
    deploy_new = dict(NU=deploy["nu_size_to"], HYPE=deploy["size_ups"]["HYPE"], SPCX_beyond_bid=max(0, deploy["size_ups"]["SPCX"] - next((o["notional"] for o in ords if o["ticker"] == "SPCX" and o["kind"] == "buy"), 0)), CRDO_put_collateral=17000)
    deploy_sum = sum(deploy_new.values())

    flags_small = [r["name"] for r in out_rows if r["small_dollars"] or r["small_pct"]]
    n_small_holdings = len([r for r in out_rows if (r["small_dollars"] or r["small_pct"]) and r.get("call") not in ("talk_adriano",)])
    K = lambda v: ("$%.1fk" % (v / 1000)) if v >= 1000 else "$%d" % round(v)
    hy = byname.get("HYPE", {}); sp = byname.get("SPCX", {}); nu = next((p for p in planned if p["name"] == "NU"), {})
    crdo_calls = [o for o in opts if o["u"] == "CRDO" and o["cp"] == "C"]
    top = []
    if crdo_calls and not crdo_put_in_book:
        c = crdo_calls[0]
        top.append(dict(n=1, title="Finish the CRDO synthetic", text="The %d Jan 2028 $%g calls are in the account (%s paid). The June $85 puts are not. Until they fill it is only half the structure. Two puts would back %s and take the put sleeve to %s." % (c["qty"], c["strike"], K(c["cost"] * 100 * c["qty"]), K(17000), K(put_total + 17000))))
    elif crdo_calls:
        top.append(dict(n=1, title="CRDO synthetic is on", text="Both legs show in the accounts. Next: the third pair only on a daily close above $96.25 or a weekly close above $102.25."))
    else:
        top.append(dict(n=1, title="CRDO synthetic", text="No CRDO position shows in the accounts yet."))
    tsm = next((o for o in ords if o["ticker"] == "TSM" and o["kind"] == "buy"), None)
    top.append(dict(n=2, title="Merge the small AI and grid tickets", text=(("Cancel the TSM bid by hand (%s), " % K(tsm["notional"])) if tsm else "No TSM buy order is open, so there is no TSM bid to cancel. ") + "Skip FIX (same theme as POWL). Keep CLS only as a slow four-step plan, bigger only if it gets cheaper. That leaves CRDO, MRVL, MU and CLS as the chip names next to core AVGO."))
    pcts = [x for x in (nu.get("size_to_pct"), hy.get("target_pct"), sp.get("target_pct")) if x]
    top.append(dict(n=3, title="Size up the three that are too small", text="NU to %d shares (%s), HYPE to %d (about %s more) and SPCX to about %d shares (about %s more). At those sizes each is %.1f%% to %.1f%% of the book." % (nu.get("size_to", 0), K(nu.get("size_to_notional", 0)), hy.get("target_units", 0), K(hy.get("add_usd", 0)), sp.get("target_units", 0), K(sp.get("add_usd", 0)), min(pcts or [0]), max(pcts or [0]))))
    top.append(dict(n=4, title="Clean up the small stuff", text="About %s of small holdings can go: ETH (already underway) and %d small leftover tokens. HOOD and the lottery tickets DOWGE, OTK, ZCAT and STONK are kept, with no sale planned." % (K(freed_sum), lottery["count"] - kept_lot_n)))
    top.append(dict(n=5, title="Decide on the names Adriano bought", text="%d names he bought, %s in all. Since Dec 18 Pablo decides on them (Adriano told him to do what he thinks is best). No sale decided yet. This also decides how many names the book ends up with." % (len(adriano_n), K(freed_adr_sum))))
    cash_need = deploy_sum - 17000 + kept_bids
    out = dict(
        generated_et=now.strftime("%b %-d, %Y %-I:%M %p ET"), generated_iso=now.isoformat(timespec="seconds"), book_as_of_et=bk.get("as_of_et"), ranking_as_of=rk.get("as_of"),
        decisions_as_of=cfg["decisions_as_of"], book_usd=round(book), cash_usd=round(cash_total), hl_free_usd=round(hl_free), rules=R,
        holdings=out_rows + [lot_row], orders=ords, orders_error=hl.get("err"), puts=puts_sorted, csp=csp, planned=planned, count=count, end_state=es, end_state_total=round(es_total),
        platform_proposal=cfg["platform_proposal"], tail_note=cfg["tail_note"], top_actions=top, cash_check=dict(new_money=round(deploy_sum - 17000), put_backing=17000, bids_kept=round(kept_bids), need=round(cash_need + 17000), cash=round(cash_total), freed=round(freed_sum)),
        freed=dict(now=freed_now, now_total=round(freed_sum), adriano=freed_adr, adriano_total=round(freed_adr_sum)),
        deploy=dict(items=deploy_new, total=round(deploy_sum), resting_bids=round(bids_total), bids_kept=round(kept_bids), bids_dropped=round(drop_bids)),
        small=dict(holdings=n_small_holdings, holdings_names=[r["name"] for r in out_rows if (r["small_dollars"] or r["small_pct"]) and r.get("call") != "talk_adriano"],
                   orders=len([o for o in ords if o.get("small_dollars") or o.get("small_pct")]), tickets=len([p for p in planned if p.get("small_dollars") or p.get("small_pct")])),
    )
    return out

def to_md(o):
    m = lambda v: "n/a" if v is None else ("-$" if v < 0 else "$") + format(abs(round(v)), ",")
    L_ = ["# Sizing audit, Dec 14, 2026", "", "Book %s (as of %s). Cash %s. Built %s. Live data only: book.json plus Hyperliquid read-only. Nothing here places or changes an order." % (m(o["book_usd"]), o["book_as_of_et"], m(o["cash_usd"]), o["generated_et"]), "",
          "## Summary", "",
          "- Names held today: **%d** (%d core, %d board or put names, %d kept, %d on the exit list). Target 15-18. Lottery tokens (%d) are counted separately. Exit-list names ARE counted." % (o["count"]["held_total"], o["count"]["core"], o["count"]["board"], o["count"]["kept"], o["count"]["exit"], o["count"]["lottery_tokens"]),
          "- Too small to matter: **%d holdings**, **%d planned tickets**, **%d resting order** (a good outcome under $2.5k, or under 1%% of the book). %d more names are Adriano's and wait for the talk." % (o["small"]["holdings"], o["small"]["tickets"], o["small"]["orders"], len([h for h in o["holdings"] if h.get("call") == "talk_adriano"])),
          "- Dollars freed: **%s** now (own holdings), **%s** more if Pablo decides to sell the names Adriano bought. New money to deploy: **%s** plus **%s** of put backing. Resting bids that stay: **%s**. Cash today: %s." % (m(o["freed"]["now_total"]), m(o["freed"]["adriano_total"]), m(o["deploy"]["total"] - 17000), m(17000), m(o["deploy"]["bids_kept"]), m(o["cash_usd"])), "", "### Top 5 actions", ""]
    for a in o["top_actions"]: L_.append("%d. **%s.** %s" % (a["n"], a["title"], a["text"]))
    L_ += ["", "## Holdings (value, share of book, good outcome, call)", "", "Good outcome = move to house fair value (capped at +50%) when the house has one above the price, otherwise a 20% move. Puts: the premium still left. CRDO calls: a model estimate.", "", "| Name | Platform | Value | % book | Good outcome | Flags | Call |", "|---|---|---|---|---|---|---|"]
    for h in o["holdings"]:
        fl = ", ".join(x for x, f in (("under $2.5k", h["small_dollars"]), ("under 1%", h["small_pct"])) if f) or "ok"
        L_.append("| %s | %s | %s | %.2f%% | %s | %s | %s |" % (h["name"], ", ".join(h["platforms"]), m(h["value"]), h["pct"], m(h.get("good_usd")), fl, h.get("call", "").replace("_", " ")))
    L_ += ["", "## Resting orders on Hyperliquid (live)", "", "| Order | Notional | % book | Good outcome | Call |", "|---|---|---|---|---|"]
    for r in o["orders"]: L_.append("| %s: %s | %s | %s | %s | %s |" % (r["name"], "; ".join(r["detail"]), m(r.get("notional")), "" if r.get("pct") is None else "%.2f%%" % r["pct"], m(r.get("good_usd")), r["call"].replace("_", " ")))
    L_ += ["", "## Planned tickets (all PLANNED, NOT PLACED)", "", "| Ticket | Platform | Notional | Good outcome | Risk | Call |", "|---|---|---|---|---|---|"]
    for p in o["planned"]: L_.append("| %s | %s | %s | %s | %s | %s |" % (p["name"], p["platform"], m(p.get("notional")), m(p.get("good_usd")), m(p.get("risk_usd")), p["call"].replace("_", " ")))
    c = o["csp"]
    L_ += ["", "Put sleeve: %d puts back %s (goal %s-%s). AVGO alone is over the 5%% per-name cap (%s). Adding the 2 CRDO puts takes it to %s; a third pair to %s." % (c["names"], m(c["coll"]), m(c["lo"]), m(c["hi"]), m(c["cap_each"]), m(c["with_crdo"]), m(c["with_crdo3"])), "", "## Proposed end state (proposal, not decided)", "", "| # | Name | Role | Platform | About |", "|---|---|---|---|---|"]
    for i, e in enumerate(o["end_state"], 1): L_.append("| %d | %s | %s | %s | %s |" % (i, e["name"], e["role"], e["platform"], m(e["usd"])))
    L_ += ["", "%d names, about %s. %s" % (len(o["end_state"]), m(o["end_state_total"]), o["tail_note"]), "", "### Platforms (proposal)", ""] + ["- " + x for x in o["platform_proposal"]]
    L_ += ["", "### Calls, in words", ""] + ["- **%s**: %s" % (h["name"], h.get("why", "")) for h in o["holdings"] if h.get("why")]
    return "\n".join(L_) + "\n"

if __name__ == "__main__":
    out = build()
    (D / "sizing.json").write_text(json.dumps(out, indent=1, ensure_ascii=False, default=str))
    if "--md" in sys.argv:
        Path("/workspace/conviction/journal/2026-12-14-sizing-audit.md").write_text(to_md(out)); print("md written")
    print("sizing.json: book $%s, %d holdings, %d orders, %d planned, names held %d, small %s" % (format(out["book_usd"], ","), len(out["holdings"]), len(out["orders"]), len(out["planned"]), out["count"]["held_total"], out["small"]))
