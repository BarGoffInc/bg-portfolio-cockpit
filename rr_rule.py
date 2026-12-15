"""House rule (Pablo t1806u, Nov 29 10:18 PM ET): every trade risks ~1% of the book (1R) with a
MINIMUM 3:1 reward-to-risk to the first expected target. Shared by buynow_rank.py and strategy_compare.py.

First expected target, first that exists and sits above the entry:
  1. the first planned scale-out in plans.json (active sell_target / runner)
  2. the nearest prior weekly swing high above the entry (2 weeks each side, last 104 closed weeks)
  3. fair value (values.json)
  4. the house +40% first-trim rule
R:R (spot) = (target - entry) / (entry - cut). Qualifying entry for 3:1 with the same cut and target
= (target + 3 x cut) / 4. Cut lines are never moved to make a setup pass."""
import json, os
import datetime as dt

MIN_RR = 3.0
RISK_PCT = 1.0
ACTIVE = {"planned", "armed", "partially filled"}
DATA = "/workspace/conviction/engine/data_live"


def _perp_desk(e):
    s = " ".join(str(e.get(k) or "") for k in ("set_label", "set")).lower()
    return "perp desk" in s or "hl isolated" in s


def weekly_highs(t, d, crypto):
    """Pivot highs on closed weekly bars from the engine's daily files (or the page candles)."""
    rows = None
    p = os.path.join(DATA, f"{t}.json")
    try:
        if os.path.exists(p):
            rows = [(r[0], r[2], r[3], r[4]) for r in json.load(open(p))["rows"]]
            rows = [(dt.datetime.fromtimestamp(ts, dt.timezone.utc).date(), h, l, c) for ts, h, l, c in rows]
        else:
            cp = os.path.join(d, "candles", f"{t}.json")
            if os.path.exists(cp):
                rows = [(dt.date.fromisoformat(b[0]), b[2], b[3], b[4]) for b in json.load(open(cp))["bars"]]
    except Exception:
        rows = None
    if not rows:
        return []
    today = dt.date.today()
    wk = {}
    for day, h, l, c in rows:
        if crypto:
            key = day + dt.timedelta(days=(6 - day.weekday()))        # week ends Sunday (UTC days)
        else:
            key = day + dt.timedelta(days=(4 - day.weekday()) % 7)    # week ends Friday
        w = wk.setdefault(key, [h, l, c])
        w[0] = max(w[0], h); w[1] = min(w[1], l); w[2] = c
    ks = sorted(wk)
    if not crypto:
        ks = [k for k in ks if k <= today]
    else:
        ks = [k for k in ks if k < today or (k == today and dt.datetime.now().hour >= 19)]
    ks = ks[-104:]
    H = [wk[k][0] for k in ks]
    out = []
    for i in range(2, len(H) - 2):
        if H[i] == max(H[i - 2:i + 3]):
            out.append((ks[i], float(H[i])))
    return out


def first_target(t, entry, plan_entries, fv, d, crypto):
    tg = sorted(float(e["price"]) for e in plan_entries
                if e.get("kind") in ("sell_target", "runner") and e.get("status") in ACTIVE
                and e.get("price") and not _perp_desk(e) and float(e["price"]) > entry * 1.005)
    if tg:
        return tg[0], "first planned scale-out (plans.json)"
    hs = sorted(v for k, v in weekly_highs(t, d, crypto) if v > entry * 1.02)
    if hs:
        return hs[0], "nearest prior weekly swing high"
    if fv and float(fv) > entry * 1.005:
        return float(fv), "fair value"
    return round(entry * 1.4, 8), "+40% first-trim rule"


def assess(entry, cut, target):
    if not (entry and cut and target) or entry <= cut:
        return None
    rr = (target - entry) / (entry - cut)
    q = (target + MIN_RR * cut) / (MIN_RR + 1)
    return dict(rr=round(rr, 2), passes=rr >= MIN_RR - 1e-9, qualifying_entry=round(q, 8),
                qualifying_above_cut=q > cut, qualifying_pct_below_entry=round((entry - q) / entry * 100, 1))


def book_risk(d, state_path=None):
    """1R = 1% of the latest good book total. 'Good' = book.json has a total and no stale venues;
    otherwise the last good figure saved in state_path is reused."""
    state_path = state_path or os.path.join(d, "risk-unit.json")
    prev = None
    try:
        prev = json.load(open(state_path))
    except Exception:
        pass
    try:
        b = json.load(open(os.path.join(d, "book.json")))
        tot = (b.get("totals") or {}).get("book_usd")
        # Dec 15 sync fix: a venue with a stale feed (E*TRADE, disabled) still carries its last-known value inside the book
        # total, so the total is the figure every page shows. Requiring "no stale venues" froze risk-unit.json for 15 hours
        # while every other page moved. Only a missing total or a >30% one-refresh drop counts as a bad pull.
        good = bool(tot)
        if good and prev and prev.get("book_usd") and tot < prev["book_usd"] * 0.7:
            good = False      # a >30% one-refresh drop is treated as a bad pull, not a real move
        if good:
            cur = dict(book_usd=round(float(tot), 2), as_of=b.get("as_of"), as_of_et=b.get("as_of_et"),
                       risk_pct=RISK_PCT, R=round(float(tot) * RISK_PCT / 100, 2), source="book.json")
            json.dump(cur, open(state_path, "w"), indent=1)
            return cur
    except Exception:
        pass
    if prev:
        prev = dict(prev); prev["source"] = "last good book total (current book.json not usable)"
        return prev
    return None


# ---------- guideposts (Pablo t1807u: 1% risk and 3:1 are guideposts, not hard blocks) ----------
def _g(name, grade, text):
    return dict(check=name, grade=grade, text=text)


def _money(x):
    if x is None:
        return "—"
    a = abs(x)
    if a >= 1000: return f"${x:,.0f}"
    if a >= 1: return f"${x:,.2f}"
    if a >= 0.01: return f"${x:.4g}"
    return "$" + (f"{x:.10f}".rstrip("0").rstrip(".") if a else "0")  # never 1e-05 notation


def guideposts(mb_live, mb_note, score, gate_pass, core, px, fv, fv_conf, entry, cut, target, target_src, risk, hold=None, cls="stock"):
    """Each check graded pass / near / miss, then one weighed verdict line."""
    ch = []
    ch.append(_g("Max Buy", "pass" if mb_live else "miss", mb_note or ("Confirmed closed-week weekly Max Buy" if mb_live else "No confirmed closed-week weekly Max Buy")))
    if core:
        ch.append(_g("Score/gate", "pass", f"Core name{f' (score {score})' if score is not None else ''}: the core plan governs"))
    elif score is None:
        ch.append(_g("Score/gate", "near", "No Conviction score yet"))
    elif gate_pass is not False and score >= 60:
        ch.append(_g("Score/gate", "pass", f"Score {score}, passes the gate"))
    elif score >= 55 and gate_pass is not False:
        ch.append(_g("Score/gate", "near", f"Score {score}, just under the 60 floor"))
    else:
        ch.append(_g("Score/gate", "miss", f"Score {score}" + (", fails the gate" if gate_pass is False else ", under 60")))
    lowc = (fv_conf or "").lower() == "low"
    if fv and px:
        prem = (px / float(fv) - 1) * 100
        g = "pass" if prem <= 0 else ("near" if prem <= 25 else "miss")
        ch.append(_g("Fair value", g, f"{abs(prem):.0f}% {'below' if prem <= 0 else 'above'} fair value {_money(float(fv))}" + (" (low confidence)" if lowc else "")))
    else:
        ch.append(_g("Fair value", "near", "No fair value on file"))
    a = assess(entry, cut, target)
    R = (risk or {}).get("R"); book = (risk or {}).get("book_usd")
    if a and R and book:
        units = R / (entry - cut); notional = units * entry; pct = notional / book * 100
        g = "pass" if pct <= 15 else ("near" if pct <= 25 else "miss")
        ch.append(_g("1% risk sizing", g, f"1R {_money(R)} = {units:,.4g} {'shares' if cls == 'stock' else 'units'} ≈ {_money(notional)} ({pct:.0f}% of the book) to the {_money(cut)} cut"))
    else:
        ch.append(_g("1% risk sizing", "miss", "No weekly-close cut, so 1% risk can't be sized" if not cut else "Can't size (entry at or under the cut)"))
        units = notional = pct = None
    if a:
        rr = a["rr"]; g = "pass" if rr >= MIN_RR else ("near" if rr >= 2.0 else "miss")
        ch.append(_g("R:R vs 3:1", g, f"{rr:.1f}:1 to {_money(target)} ({target_src})"))
        q = a["qualifying_entry"]
        gq = "pass" if a["passes"] else ("near" if a["qualifying_pct_below_entry"] <= 10 else "miss")
        ch.append(_g("Qualifying entry", gq, (f"Already passes; 3:1 holds down from {_money(q)}" if a["passes"] else
                                             f"{_money(q)} for 3:1 ({a['qualifying_pct_below_entry']:.0f}% under the {_money(entry)} entry, {'above' if q > cut else 'not above'} the cut)")))
    W = {"Max Buy": 3, "Score/gate": 2, "Fair value": 1, "1% risk sizing": 1, "R:R vs 3:1": 2, "Qualifying entry": 0}
    P = {"pass": 2, "near": 1, "miss": 0}
    tot = sum(W[c["check"]] * P[c["grade"]] for c in ch); mx = sum(W[c["check"]] * 2 for c in ch)
    sc = tot / mx if mx else 0
    by = {c["check"]: c for c in ch}
    pos = [x for x in (
        "confirmed Max Buy" if by["Max Buy"]["grade"] == "pass" else None,
        by["Score/gate"]["text"].split(",")[0].lower() + " passes the gate" if by["Score/gate"]["grade"] == "pass" and not core else ("core plan" if core else None),
        "below fair value" if by["Fair value"]["grade"] == "pass" else None,
        f"R:R {a['rr']:.1f}:1" if a and a["passes"] else None) if x]
    neg = [x for x in (
        f"misses 3:1 ({a['rr']:.1f}:1)" if a and not a["passes"] else None,
        by["Fair value"]["text"].split(" fair")[0] + " fair value" if by["Fair value"]["grade"] == "miss" else None,
        by["Score/gate"]["text"].lower() if by["Score/gate"]["grade"] == "miss" else None,
        f"1R is {pct:.0f}% of the book in exposure" if pct and by["1% risk sizing"]["grade"] != "pass" else None) if x]
    qtxt = f"; 3:1 at {_money(a['qualifying_entry'])}" if a and not a["passes"] else ""
    if hold:
        under = guideposts(mb_live, mb_note, score, gate_pass, core, px, fv, fv_conf, entry, cut, target, target_src, risk, None, cls)["verdict"]
        verdict = f"On hold — {hold.get('short') or 'owner hold'}. Underlying call: {under}"
        kind = "hold"
    elif not mb_live:
        verdict = "Wait — no confirmed weekly Max Buy" + (f" ({', '.join(neg)})" if neg else "") + qtxt
        kind = "wait"
    elif by["Score/gate"]["grade"] == "miss":
        verdict = "Wait — Max Buy, but " + by["Score/gate"]["text"].lower() + qtxt
        kind = "wait"
    elif sc >= 0.6 or (a and a["passes"]):
        verdict = "Buy" + (f" — {', '.join(neg)} but {' + '.join(pos)}" if neg else f" — {' + '.join(pos)}") + qtxt
        kind = "buy"
    else:
        verdict = "Lean wait — " + ", ".join(neg or ["weak setup"]) + (f"; {' + '.join(pos)}" if pos else "") + qtxt
        kind = "lean_wait"
    if core and kind in ("buy", "lean_wait") and a and not a["passes"]:
        verdict += " (core add: flagged, the core plan governs)"
    return dict(checks=ch, verdict=verdict, verdict_kind=kind, weighed=round(sc, 2), rr=a,
                sizing=dict(units=units, notional=notional, pct_book=pct) if units else None)
