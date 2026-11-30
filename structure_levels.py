#!/usr/bin/env python3
"""Structural weekly-close cut + three buy points for Charts names that have no weekly-close cut.

House rules: every position/watchlist name carries three buy points plus a weekly-close cut (Nov 24);
adds go between price and the cut, never below it (Nov 25); weekly bars only (4h+ rule); buy points
only arm on a closed-week weekly Max Buy. Levels come from weekly structure on real price history:
  cut   = a weekly close under the most recent weekly swing low (3 weeks each side) that sits
          12-40% under price (stocks) or 18-55% (crypto), minus 2%; if none sits in that band,
          the swing low nearest the band.
  buys  = weekly swing lows / prior swing highs / 50- and 100-week averages between the cut (+6%)
          and price (-4%), clustered 3%; buy 1 = highest, buy 3 = lowest, buy 2 = nearest the middle.
          Gaps are filled evenly and said so.
Bars: engine/data_live/<T>.json (Yahoo v8 / Coinbase / Binance / GeckoTerminal daily), meme watch pull
for the rest. Crypto weeks close Sunday 7 PM ET (00:00 UTC Monday); the open week is dropped.
Usage: python3 structure_levels.py [--write] [--only A,B]   (write = append via plans.py)"""
import json, os, sys, math, datetime as dt
import pandas as pd

C = "/workspace/conviction"
D = f"{C}/cockpit-deploy"
MEME = f"{C}/tmp-meme-watch/2026-11-29-2021/ohlcv_bars.json"
CRYPTO_OPEN = pd.Timestamp("2026-11-30")
STOCK_LAST = pd.Timestamp("2026-11-27")
SKIP = {"SN51+SN4": "no public price feed (no chart data), so no structural levels",
        "SKHY": "trades only in Korea (KRW); house verdict untradeable, MU is the way in, so no levels"}


def bars(t):
    p = f"{C}/engine/data_live/{t}.json"
    if os.path.exists(p):
        d = json.load(open(p)); rows = d["rows"]; src = d["meta"]["src"]
    else:
        m = json.load(open(MEME))
        if t not in m:
            return None, None
        rows = [r[:6] for r in m[t]["day"]]; src = "GeckoTerminal daily (meme watch pull Nov 29 8:24 PM ET)"
    df = pd.DataFrame(rows, columns=["ts", "o", "h", "l", "c", "v"])
    df["date"] = pd.to_datetime(df.ts, unit="s").dt.normalize()
    df = df.drop_duplicates("date", keep="last").set_index("date").sort_index()[["o", "h", "l", "c"]].astype(float)
    return df[(df.c > 0)].dropna(), src


def weekly(df, crypto):
    if crypto:
        df = df[df.index < CRYPTO_OPEN]
        w = df.resample("W-SUN").agg({"o": "first", "h": "max", "l": "min", "c": "last"})
    else:
        df = df[df.index <= STOCK_LAST]
        w = df.resample("W-FRI").agg({"o": "first", "h": "max", "l": "min", "c": "last"})
    return w.dropna()


def nice(x):
    if x <= 0:
        return x
    e = math.floor(math.log10(x))
    step = 10 ** (e - 2)          # 3 significant figures
    return round(round(x / step) * step, max(0, 2 - e))


def pivots(w, k=3, right_min=2):
    right_min = min(right_min, k)
    lo, hi = [], []
    L, H = w.l.values, w.h.values
    n = len(w)
    for i in range(k, n - right_min):
        a, b = max(0, i - k), min(n, i + k + 1)
        if L[i] == L[a:b].min():
            lo.append((w.index[i], float(L[i])))
        if H[i] == H[a:b].max():
            hi.append((w.index[i], float(H[i])))
    return lo, hi


def atr(w, n=14):
    pc = w.c.shift(1)
    tr = pd.concat([w.h - w.l, (w.h - pc).abs(), (w.l - pc).abs()], axis=1).max(axis=1)
    return float(tr.iloc[-n:].mean())


def propose(t, cls):
    df, src = bars(t)
    if df is None or len(df) < 60:
        return None, f"not enough price history ({0 if df is None else len(df)} daily bars)"
    crypto = cls == "crypto"
    w = weekly(df, crypto).iloc[-260:]
    px = float(w.c.iloc[-1]); last = w.index[-1]
    A = atr(w)
    band = (0.18, 0.55) if crypto else (0.12, 0.40)
    lo3, _ = pivots(w, 3)
    lo2, hi2 = pivots(w, 2)
    dep = lambda v: (px - v) / px
    inb = [(d, v) for d, v in lo3 if band[0] <= dep(v) <= band[1]]
    deeper = [(d, v) for d, v in lo3 if dep(v) > band[1]]
    note_cut = ""
    if inb:
        cd, cv = max(inb, key=lambda x: x[0])          # most recent structural low in the band
        cut = nice(cv * 0.98)
        cut_txt = f"just under the {cd:%b %-d, %Y} weekly swing low {fmt(cv)}"
    elif deeper and dep(min(deeper, key=lambda x: dep(x[1]))[1]) <= band[1] + 0.12:
        cd, cv = min(deeper, key=lambda x: dep(x[1]))
        cut = nice(cv * 0.98)
        cut_txt = f"just under the {cd:%b %-d, %Y} weekly swing low {fmt(cv)} (the nearest one under the usual band)"
    else:
        cd, cv = None, None
        m = min(max(3.0 * A / px, band[0]), band[1])
        cut = nice(px * (1 - m))
        cut_txt = (f"{m*100:.0f}% under price (3 weekly ATRs of {fmt(A)}, kept inside the {band[0]*100:.0f}-{band[1]*100:.0f}% band), "
                   "because there is no weekly swing low in a usable range under the price")
    # buy candidates between cut+6% and price-4%
    cands = [(v, f"{d:%b %Y} weekly swing low") for d, v in lo2] + [(v, f"{d:%b %Y} weekly swing high (old resistance)") for d, v in hi2]
    for n_ in (50, 100, 200):
        if len(w) >= n_:
            cands.append((float(w.c.iloc[-n_:].mean()), f"{n_}-week average"))
    lo_b, hi_b = cut * 1.06, px * 0.96
    cands = sorted([c for c in cands if lo_b <= c[0] <= hi_b], key=lambda c: -c[0])
    cl = []
    for v, why in cands:
        if cl and abs(v - cl[-1][0]) / cl[-1][0] < 0.03:
            if why.split(" (")[0] not in cl[-1][1]:
                cl[-1] = (cl[-1][0], cl[-1][1] + " + " + why.split(" (")[0])
            continue
        cl.append((v, why))
    picks = []
    if cl:
        picks = [cl[0]] if len(cl) == 1 else [cl[0], cl[-1]]
        if len(cl) >= 3:
            mid = math.sqrt(cl[0][0] * cl[-1][0])
            picks.insert(1, min(cl[1:-1], key=lambda c: abs(c[0] - mid)))
    filled = 0
    k = 1.0
    while len(picks) < 3 and k <= 6:
        v = px - k * A
        if lo_b * 0.97 <= v <= hi_b and all(abs(v - p[0]) / p[0] >= 0.04 for p in picks):
            picks.append((v, f"{k:g} weekly ATR under price (no weekly level there)")); filled += 1
        k += 0.5
    while len(picks) < 3:   # very tight range: split the gap to the cut
        pts = sorted([p[0] for p in picks] + [hi_b], reverse=True)
        v = (min(pts) + cut * 1.03) / 2
        picks.append((v, "midway to the cut (no weekly level there)")); filled += 1
    picks = sorted([(nice(v), why) for v, why in picks], key=lambda p: -p[0])
    for i in range(1, 3):
        if picks[i][0] >= picks[i - 1][0]:
            picks[i] = (nice(picks[i - 1][0] * 0.96), picks[i][1])
    if any(picks[i][0] > picks[i - 1][0] * 0.965 for i in (1, 2)) or picks[2][0] <= cut * 1.03:
        top = picks[0]
        bot_v = max(min(p[0] for p in picks), cut * 1.04)
        if top[0] / bot_v < 1.08:
            top, bot_v = (hi_b, "4% under price (weekly levels too bunched)"), cut * 1.04
        m_v = math.sqrt(top[0] * bot_v)
        tag = "spaced evenly between buy 1 and the cut (weekly levels too bunched)"
        picks = [(nice(top[0]), top[1]), (nice(m_v), tag), (nice(bot_v), tag)]
    ok = picks[2][0] > cut * 1.02 and picks[1][0] < picks[0][0] and picks[2][0] < picks[1][0]
    reason = (f"Cut: a weekly close under {fmt(cut)}, {cut_txt}; {dep(cut)*100:.0f}% below the {fmt(px)} close for the week ending {last:%b %-d}{note_cut}. "
              + "Buys: " + "; ".join(f"{fmt(v)} = {why}" for v, why in picks) + ".")
    if not crypto and df.index[-1] < STOCK_LAST:
        reason += f" Price history on file ends {df.index[-1]:%b %-d}; recheck at the next rescore."
    return dict(t=t, cls=cls, px=px, last=str(last.date()), cut=cut, cut_pivot=cv, cut_pivot_date=str(cd.date()) if cd is not None else None,
                atr=A, buys=[p[0] for p in picks], buy_why=[p[1] for p in picks], filled=filled, src=src, reason=reason, ok=ok,
                stale=(not crypto and df.index[-1] < STOCK_LAST)), None


def fmt(x):
    if x >= 1000: return f"${x:,.0f}"
    if x >= 1: return f"${x:,.2f}"
    return f"${x:.4g}"


def main():
    only = set(sys.argv[sys.argv.index("--only") + 1].upper().split(",")) if "--only" in sys.argv else None
    BN = json.load(open(f"{D}/buynow-rank.json"))
    R = {b["tk"]: b for b in json.load(open(f"{D}/ranking.json"))["board"]}
    rows = BN["top"] + BN["rest"]
    need = [r for r in rows if not r.get("cut") and (not only or r["t"] in only)]
    out, skipped = [], {}
    for r in need:
        t = r["t"]
        if t in SKIP:
            skipped[t] = SKIP[t]; continue
        b = R.get(t) or R.get({"SPX": "SPX6900"}.get(t, t)) or {}
        cls = b.get("cls") or "stock"
        p, err = propose(t, cls)
        if not p:
            skipped[t] = err; continue
        p["seat"] = b.get("seat"); p["held"] = (b.get("held") or "").strip(); p["status"] = r.get("status")
        out.append(p)
        print(f"{t:8} {cls:6} px {fmt(p['px']):>10} cut {fmt(p['cut']):>10} buys " + " / ".join(fmt(x) for x in p["buys"]) + (f"  [atr-fill {p['filled']}]" if p["filled"] else "") + ("" if p["ok"] else " BAD-ORDER") + f"  {p['cut_pivot_date'] or 'ATR cut'}" + (" STALE" if p["stale"] else ""))
    for t, why in skipped.items():
        print(f"{t:8} SKIP {why}")
    json.dump(dict(proposals=out, skipped=skipped), open("/workspace/conviction/ranking/structure_levels_1129.json", "w"), indent=1, default=str)
    if "--write" in sys.argv:
        write(out)


def write(props):
    sys.path.insert(0, D)
    import plans as PL
    db = PL.load()
    at = "2026-11-29T22:30:00-05:00"
    for p in props:
        t = p["t"]; seat = (p.get("seat") or "").lower()
        meme = "meme" in seat
        passed = "house: pass" in seat
        pre = ("Meme rules: no new money, so these are reference levels only. " if meme else
               "House passed on Nov 29: this only arms if the house verdict flips to own AND a closed-week weekly Max Buy confirms. " if passed else "")
        held = (p.get("held") or "").lower().startswith("held")
        at_type = "crypto" if p["cls"] == "crypto" else "stock"
        sid = f"{t}-structure-20261129"
        lab = "STRUCTURE LEVELS · Nov 29 weekly review · 3 buy points + weekly-close cut · PLANNED, NOT PLACED"
        src = f"structure_levels.py on weekly bars from {p['src']} (last closed week {p['last']}); Nov 24/25 house level rules"
        for i, (v, why) in enumerate(zip(p["buys"], p["buy_why"]), 1):
            PL.add_entry(db, t, "buy_rung", price=v, trigger=(f"{pre}Buy {i} of 3, PLANNED, NOT PLACED: only after a closed-week Gemini weekly Max Buy confirms (house recipe); "
                                                             f"then a limit at {fmt(v)}. Level: {why}. Above the {fmt(p['cut'])} weekly-close cut (adds never go below the cut)."),
                         notes=p["reason"], asset_type=at_type, set_id=sid, set_label=lab, at=at, source=src,
                         size_note="Sized at the qualifying weekly close from the seat budget (none set yet)")
        PL.add_entry(db, t, "kill_line", price=p["cut"], trigger=(f"{pre}Weekly-close cut, PLANNED, NOT PLACED: if a week closes under {fmt(p['cut'])} the plan is void"
                                                                + (" and the position is sold by hand (alert only; no resting stop)." if held else "; not held, so this applies after any entry (alert only; no resting stop).")),
                     notes=p["reason"], asset_type=at_type, set_id=sid, set_label=lab, at=at, source=src)
    PL.review(db, [p["t"] for p in props], note="Nov 29 structure review: weekly-close cut + three buy points from weekly structure (structure_levels.py). PLANNED, NOT PLACED.", at=at)
    PL.add_event(db, "ALL", f"Structure levels added for {len(props)} names (weekly-close cut + 3 buy points each). PLANNED, NOT PLACED.", at=at)
    PL.save(db)
    print("wrote", len(props), "names")


if __name__ == "__main__":
    main()
