#!/usr/bin/env python3
"""Leveled strategy comparison for every Charts name -> strategy-compare.json.

Pablo, Nov 29: "level out your trade recommendations so that the dollars in play/at risk are
comparable ... precalculate our profit projections per strategy so it's all apples to apples."

Risk budget (1R), house rule Pablo t1806u (Nov 29 10:18 PM ET): 1R = 1% of the latest good book
  total (book.json totals.book_usd; rr_rule.book_risk keeps the last good figure if a pull is bad).
  The weekly-close cut stays the stop. No weekly-close cut -> no table.
  3:1 reward-to-risk to the first expected target is a guidepost (t1807u), graded pass/near/miss.
Every strategy is sized to that same R:
  Shares/spot : units x (entry - cut)
  C perp      : same units as spot (same exposure); loss to the cut. Leverage = the house
                max_leverage (liq below the cut with a 10% haircut), capped at the market max,
                then cut further until the estimated liquidation sits below the cut.
                Funding over the horizon is shown and charged against every P&L cell.
  A CSP       : contracts x 100 x (strike - premium - cut): the loss if assigned and the price
                then sits on the cut. Cash tied up (strike x 100) shown separately.
  B long call : contracts x premium (max loss). Options come in whole contracts, so when one
                contract is bigger than R the row says how many R it actually risks.
Scenarios: cut, now, every priced buy rung, any API-open order price, fair value, plan
sell targets (or the +40% first-trim rule when none). R:R = P&L at the first target / $ at risk.
Live data only: Nasdaq option chains, Hyperliquid metaAndAssetCtxs + 14-day fundingHistory +
frontendOpenOrders (public wallet address from book.json, read-only). Nothing is placed.

Usage: python3 strategy_compare.py [--dir DEPLOY] [--max-chain-age-h 3] [--only MRVL,TAO]
"""
import argparse, datetime as dt, json, math, os, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_rule  # 1R = 1% of the book, 3:1 guidepost (Pablo t1806u/t1807u)
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
RFR = 0.04
CACHE = "/workspace/conviction/strategy-chains"
HL = "https://api.hyperliquid.xyz/info"
ACTIVE = {"planned", "armed", "partially filled"}
ALIAS = {"SPX6900": "SPX"}
HL_NATIVE_ALIAS = {"SPX": "SPX"}   # HL native SPX is SPX6900
REF_R = 1000.0
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)", "Accept": "application/json"}


def load(d, n):
    try:
        return json.load(open(os.path.join(d, n)))
    except Exception:
        return None


def post(payload, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(HL, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
            return json.load(urllib.request.urlopen(req, timeout=20))
        except Exception as e:
            err = e
            time.sleep(1.5 * (i + 1))
    raise err


def num(s):
    if s in (None, "", "N/A", "--", "NA"):
        return None
    if isinstance(s, (int, float)):
        return float(s) if math.isfinite(s) else None
    try:
        return float(str(s).replace(",", "").replace("$", "").replace("%", "").strip())
    except Exception:
        return None


# ---------- Black-Scholes ----------
def ncdf(x):
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def bs(S, K, T, sig, call=True, r=RFR):
    if T <= 0 or sig <= 1e-8:
        return max((S - K) if call else (K - S), 0.0)
    d1 = (math.log(S / K) + (r + 0.5 * sig * sig) * T) / (sig * math.sqrt(T))
    d2 = d1 - sig * math.sqrt(T)
    if call:
        return S * ncdf(d1) - K * math.exp(-r * T) * ncdf(d2)
    return K * math.exp(-r * T) * ncdf(-d2) - S * ncdf(-d1)


def delta(S, K, T, sig):
    d1 = (math.log(S / K) + (RFR + 0.5 * sig * sig) * T) / (sig * math.sqrt(T))
    return ncdf(d1)


def iv(price, S, K, T, call=True):
    if not price or price <= 0 or T <= 0:
        return None
    intrinsic = max((S - K) if call else (K - S), 0.0)
    if price < intrinsic * 0.98:
        return None
    lo, hi = 1e-3, 6.0
    if bs(S, K, T, hi, call) < price:
        return None
    for _ in range(80):
        m = (lo + hi) / 2
        if bs(S, K, T, m, call) > price:
            hi = m
        else:
            lo = m
    return (lo + hi) / 2


# ---------- Nasdaq chain ----------
MON = {m: i + 1 for i, m in enumerate(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"])}


def parse_exp(s):
    m = re.match(r"([A-Za-z]+)\s+(\d{1,2}),\s+(\d{4})", s or "")
    if not m:
        return None
    mon = MON.get(m.group(1)) or MON.get(next((k for k in MON if k.startswith(m.group(1)[:3])), ""), None)
    return dt.date(int(m.group(3)), mon, int(m.group(2))) if mon else None


def fetch_chain(t, max_age_h):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, f"{t}.json")
    if os.path.exists(p) and (time.time() - os.path.getmtime(p)) < max_age_h * 3600:
        try:
            return json.load(open(p)), os.path.getmtime(p)
        except Exception:
            pass
    url = f"https://api.nasdaq.com/api/quote/{t}/option-chain?assetclass=stocks&limit=0&fromdate=all&money=all"
    try:
        d = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
        json.dump(d, open(p, "w"))
        time.sleep(0.6)
        return d, time.time()
    except Exception as e:
        if os.path.exists(p):
            return json.load(open(p)), os.path.getmtime(p)
        return {"error": str(e)[:200]}, None


def parse_chain(d):
    data = (d or {}).get("data") or {}
    rows = ((data.get("table") or {}).get("rows")) or []
    m = re.search(r"\$([0-9,.]+)\s*\(AS OF ([A-Z]{3}) (\d{1,2}), (\d{4})\)", data.get("lastTrade") or "")
    spot, asof = None, None
    if m:
        spot = num(m.group(1))
        asof = dt.date(int(m.group(4)), MON[next(k for k in MON if k.upper().startswith(m.group(2)))], int(m.group(3)))
    out, exp = [], None
    for r in rows:
        if r.get("expirygroup"):
            exp = parse_exp(r["expirygroup"])
        k = num(r.get("strike"))
        if not k or not exp:
            continue
        out.append(dict(exp=exp, k=k,
                        c=(num(r.get("c_Bid")), num(r.get("c_Ask")), num(r.get("c_Last")), int(num(r.get("c_Openinterest")) or 0)),
                        p=(num(r.get("p_Bid")), num(r.get("p_Ask")), num(r.get("p_Last")), int(num(r.get("p_Openinterest")) or 0))))
    if asof is None and out:
        # lastTrade text missing/unparseable: fall back to today so day-count filters cannot raise TypeError
        asof = dt.datetime.now(dt.timezone(dt.timedelta(hours=-5))).date()
    return spot, asof, out


def mid(q):
    b, a, l, oi = q
    if b and a and b > 0 and a > 0 and a >= b:
        return (b + a) / 2
    return None  # no two-sided market -> not usable (no invented prices)


def pick_put(rows, entry, cut, asof):
    best = None
    if asof is None:
        return None
    for r in rows:
        d = (r["exp"] - asof).days
        if not (25 <= d <= 95):
            continue
        m = mid(r["p"])
        if not m or r["p"][3] < 50:
            continue
        if not (0.85 * entry <= r["k"] <= entry * 1.005) or r["k"] - m <= cut:
            continue
        key = (0 if 30 <= d <= 75 else 1, abs(r["k"] - entry) / entry, -r["p"][3])
        if best is None or key < best[0]:
            best = (key, r, m, d)
    return best[1:] if best else None


def pick_call(rows, spot, asof, min_oi=100):
    best = None
    if asof is None:
        return None
    for r in rows:
        d = (r["exp"] - asof).days
        if not (300 <= d <= 760):
            continue
        m = mid(r["c"])
        if not m or r["c"][3] < min_oi:
            continue
        T = d / 365
        v = iv(m, spot, r["k"], T, True)
        if not v:
            continue
        de = delta(spot, r["k"], T, v)
        if not (0.5 <= de <= 0.8):
            continue
        key = (0 if 360 <= d <= 548 else 1, abs(de - 0.65), -r["c"][3])
        if best is None or key < best[0]:
            best = (key, r, m, d, v, de)
    if not best and min_oi > 10:
        return pick_call(rows, spot, asof, 10)
    return best[1:] if best else None


# ---------- helpers ----------
def money(x, signed=False):
    if x is None:
        return "—"
    a = abs(x)
    nd = 0 if a >= 1000 else (2 if a >= 1 else (4 if a >= 0.01 else 6))
    s = f"${a:,.{nd}f}"
    if x < 0:
        return "−" + s
    return ("+" + s) if signed and x > 0 else s


def pxs(x):
    if x is None:
        return "—"
    a = abs(x)
    nd = 0 if a >= 10000 else (2 if a >= 1 else (4 if a >= 0.01 else 6))
    return f"${x:,.{nd}f}"


def house_max_lev(entry, cut, mmr):
    raw = 1.0 / ((entry - cut) / entry + mmr)
    return max(1.0, math.floor(raw * 0.9 * 10) / 10)


def liq_long(entry, lev, mmr):
    # Hyperliquid isolated long: liq = entry - entry*(1/lev - mmr)/(1 - mmr)
    if lev <= 1.0 + 1e-9 and mmr <= 1 / lev:
        x = entry * (1 - (1 / lev - mmr) / (1 - mmr))
        return max(x, 0.0)
    return max(entry * (1 - (1 / lev - mmr) / (1 - mmr)), 0.0)


def units_for(notional, px, cls):
    raw = notional / px
    if cls == "stock" and px >= 20:
        return max(1, int(round(raw)))
    if raw >= 100:
        return round(raw)
    if raw >= 1:
        return round(raw, 2)
    return float(f"{raw:.4g}")


def rr_rule_contracts(R, per):
    """Whole contracts nearest 1R without going over 1.25R; 1 contract (flagged) if even one is over."""
    mx = int(math.floor(1.25 * R / per)) if per > 0 else 0
    if mx < 1:
        return 1, False
    n = min(range(1, mx + 1), key=lambda k: abs(k * per - R))
    return n, True


def build(d, max_age_h, only=None, log=print):
    now = dt.datetime.now(ET)
    P = load(d, "plans.json") or {}
    BN = load(d, "buynow-rank.json") or {}
    V = (load(d, "values.json") or {}).get("names") or {}
    R = load(d, "ranking.json") or {}
    B = load(d, "book.json") or {}
    ST = (load(d, "strategies.json") or {}).get("names") or {}
    board = {ALIAS.get(b["tk"], b["tk"]): b for b in R.get("board") or []}
    hidden = set(P.get("hidden_tickers") or []) | {"SUPER"}
    rows = {r["t"]: r for r in (BN.get("top") or []) + (BN.get("rest") or [])}
    excluded = {e["t"]: e["why"] for e in BN.get("excluded") or []}

    # ---- Hyperliquid (live) ----
    hl, hl_err = {}, None
    try:
        for dex in ("", "xyz"):
            meta, ctx = post({"type": "metaAndAssetCtxs", **({"dex": dex} if dex else {})})
            for a, c in zip(meta["universe"], ctx):
                if a.get("isDelisted"):
                    continue
                hl[a["name"]] = dict(name=a["name"], maxLev=a.get("maxLeverage") or 1, onlyIsolated=bool(a.get("onlyIsolated")),
                                     szDec=a.get("szDecimals"), mark=num(c.get("markPx")), funding=num(c.get("funding")),
                                     oi=num(c.get("openInterest")), vol=num(c.get("dayNtlVlm")))
    except Exception as e:
        hl_err = str(e)[:160]
    hl_at = now.strftime("%b %-d, %Y %-I:%M %p ET")

    # ---- API open orders (Hyperliquid, public read) + broker snapshot ----
    open_orders, oo_notes = [], []
    wallets = [a.get("wallet") for a in B.get("accounts") or [] if a.get("kind") == "perp" and a.get("wallet")]
    for w in wallets:
        for dex in ("", "xyz"):
            try:
                for o in post({"type": "frontendOpenOrders", "user": w, **({"dex": dex} if dex else {})}):
                    coin = o.get("coin", "")
                    open_orders.append(dict(venue="Hyperliquid", t=coin.split(":")[-1], coin=coin, side="buy" if o.get("side") == "B" else "sell",
                                            px=num(o.get("limitPx")), sz=num(o.get("sz")), tif=o.get("tif"), type=o.get("orderType")))
            except Exception as e:
                oo_notes.append(f"Hyperliquid {w[:6]}… {dex or 'main'}: {str(e)[:60]}")
    try:
        bo = json.load(open("/workspace/conviction/engine/results/open_orders.json"))
        for o in bo.get("orders") or []:
            if o.get("venue") != "Hyperliquid" and o.get("t"):
                open_orders.append(dict(venue=o["venue"], t=o["t"].upper(), side=o.get("side"), px=o.get("price"), sz=o.get("qty"), type=o.get("type"), option=o.get("option")))
        oo_notes.append(f"Broker open orders from the {bo.get('as_of','')} ET API pull")
    except Exception:
        pass

    def funding_avg(coin, cur):
        try:
            h = post({"type": "fundingHistory", "coin": coin, "startTime": int((time.time() - 14 * 86400) * 1000)})
            vals = [num(x.get("fundingRate")) for x in h if num(x.get("fundingRate")) is not None]
            if len(vals) >= 24:
                return sum(vals) / len(vals), f"14-day average of {len(vals)} hourly prints"
        except Exception:
            pass
        return cur, "current hourly rate (no 14-day history)"

    # ---- plan levels ----
    ents = [e for e in P.get("entries") or [] if e.get("status") in ACTIVE]
    by_t = {}
    for e in ents:
        by_t.setdefault(e["ticker"], []).append(e)

    def is_perp_desk(e):
        s = " ".join(str(e.get(k) or "") for k in ("set_label", "set")).lower()
        return "perp desk" in s or "hl isolated" in s

    risk_unit = rr_rule.book_risk(d)
    out = {}
    universe = sorted(set(rows) | set(excluded) | set(ST))
    if only:
        universe = [t for t in universe if t in only]
    for t in universe:
        if t in hidden:
            continue
        if t in excluded:
            out[t] = dict(t=t, show=False, status=excluded[t],
                          note=f"{t} is {excluded[t]}, so there are no buy strategies to compare.")
            continue
        r = rows.get(t) or {}
        b = board.get(t) or {}
        vd = r.get("verdict")
        seat = (b.get("seat") or "").lower()
        if vd == "meme" or "meme/micro-cap" in seat:
            out[t] = dict(t=t, show=False, status="meme", note="Meme rules: hold what is already owned, no new money, so there are no buy strategies to compare.")
            continue
        if vd == "hold":
            out[t] = dict(t=t, show=False, status="hold", note="Hold, no adds targeted, so there are no buy strategies to compare.")
            continue
        cls = b.get("cls") or ("crypto" if t in ("BTC", "SOL", "TAO") else "stock")
        my = [e for e in by_t.get(t, []) if not is_perp_desk(e)]
        cut = r.get("cut")
        if not cut:
            ks = [e for e in my if e["kind"] == "kill_line" and e.get("price")]
            cut = None
        if not cut:
            out[t] = dict(t=t, show=False, status="no_cut",
                          note="No weekly-close cut line is on file for this name, so dollars at risk can't be defined yet. The sized comparison appears once the plan has a cut.")
            continue
        # current price: chain last trade (stocks), values.json mark, rank px
        val = V.get(t) or {}
        chain_rows, chain_asof, chain_err, chain_spot = [], None, None, None
        if cls == "stock":
            raw, _ = fetch_chain(t, max_age_h)
            if raw.get("error") or not (raw.get("data") or {}).get("table"):
                chain_err = "No listed option chain returned by the Nasdaq option-chain API" + (f" ({raw.get('error')})" if raw.get("error") else "")
            else:
                chain_spot, chain_asof, chain_rows = parse_chain(raw)
                if not chain_rows:
                    chain_err = "Nasdaq returned an empty option chain"
        now_px = chain_spot or val.get("price") or r.get("px")
        if not now_px:
            out[t] = dict(t=t, show=False, status="no_price", note="No live price on file, so no comparison.")
            continue
        now_px = float(now_px)
        status = r.get("status") or "wait"
        buy1 = r.get("buy1")
        entry = float(buy1) if (status in ("buy", "hold") and buy1) else now_px
        if cut >= entry:
            out[t] = dict(t=t, show=False, status="below_cut",
                          note=f"The price is at or below the {pxs(cut)} weekly-close cut, so no new buy is sized.")
            continue
        drop = (entry - cut) / entry
        Rb = float(risk_unit["R"]) if risk_unit else REF_R
        budget = Rb / drop
        budget_src = (f"1% of the {money(risk_unit['book_usd'])} book ({risk_unit.get('as_of_et','')})" if risk_unit else "no usable book total: $1,000 reference risk")
        rule = (f"1R = {money(Rb)} = 1% of the {money(risk_unit['book_usd'])} book (as of {risk_unit.get('as_of_et','')}). "
                f"The stop is a weekly close under the {pxs(cut)} cut ({drop*100:.0f}% below the {pxs(entry)} entry), so 1R buys about {money(budget)} of exposure ({budget / risk_unit['book_usd'] * 100:.0f}% of the book). Every strategy is sized to about {money(Rb)} at risk."
                if risk_unit else f"No usable book total, so a $1,000 reference risk is used. Every strategy is sized to lose about $1,000 at the {pxs(cut)} cut.")
        # ---- scenarios ----
        sc = [("cut", f"Cut {pxs(cut)}", cut), ("now", f"Now {pxs(now_px)}", now_px)]
        if abs(entry - now_px) / now_px > 0.002:
            sc.append(("entry", f"Buy 1 {pxs(entry)}", entry))
        for e in sorted([e for e in my if e["kind"] in ("buy_rung", "rebuy_rung") and e.get("price")], key=lambda e: -e["price"]):
            sc.append(("buy", f"{'Bid' if e['status']=='armed' else 'Buy'} {pxs(e['price'])}", float(e["price"])))
        my_oo = [o for o in open_orders if o["t"] == t and not o.get("option")]
        for o in my_oo:
            if o.get("px"):
                sc = [x for x in sc if not (x[0] == "buy" and abs(x[2] - float(o["px"])) / float(o["px"]) < 0.003)]
                sc.append(("order", f"Open {o['side']} {pxs(o['px'])} (API)", float(o["px"])))
        fv = val.get("fair_value")
        if fv:
            sc.append(("fv", f"Fair value {pxs(fv)}", float(fv)))
        tg = sorted({float(e["price"]) for e in my if e["kind"] in ("sell_target", "runner") and e.get("price") and float(e["price"]) > entry})
        T1, T1src = (r.get("target"), r.get("target_src")) if r.get("target") and r.get("entry") and abs(float(r["entry"]) - entry) / entry < 0.005 else (None, None)
        if not T1:
            T1, T1src = rr_rule.first_target(t, entry, my, fv, d, cls == "crypto")
        sc.append(("target", f"1st target {pxs(T1)}", float(T1)))
        for i, p in enumerate([x for x in tg if x > T1 * 1.003][:3]):
            sc.append(("target", f"Target {i+2} {pxs(p)}", p))
        tg = [float(T1)]
        # dedupe within 0.3%
        ded = []
        for k, lab, p in sorted(sc, key=lambda x: x[2]):
            if ded and abs(p - ded[-1][2]) / max(p, 1e-12) < 0.003:
                if k == "buy" or ded[-1][0] == "buy":
                    keep = ded[-1] if k == "buy" else (k, lab, p)
                    ded[-1] = (keep[0], keep[1] if k == "buy" else lab, keep[2]) if k == "buy" else (k, lab + " · buy 1", p)
                    continue
                if k in ("cut", "now"):
                    ded[-1] = (k, ded[-1][1] + " · " + lab, p)
                else:
                    ded[-1] = (ded[-1][0], ded[-1][1] + " · " + lab, ded[-1][2])
                continue
            ded.append((k, lab, p))
        scen = [dict(key=k, label=lab, price=round(p, 8)) for k, lab, p in ded]
        first_target = tg[0]

        # horizon
        call = pick_call(chain_rows, now_px, chain_asof) if chain_rows else None
        H = call[2] if call else 365
        H_label = f"{H} days (to the long call's expiry)" if call else "365 days"

        strat = []

        def pnl_row(fn):
            return [round(fn(s["price"]), 2) for s in scen]

        def rr(pnl_at_target, risk):
            return round(pnl_at_target / risk, 2) if risk > 0 else None

        # Shares / spot
        u = units_for(budget, entry, cls)
        risk = u * (entry - cut)
        strat.append(dict(id="S", kind="spot", title="Shares" if cls == "stock" else "Spot",
                          size=f"{u:g} {'shares' if cls=='stock' else t} at {pxs(entry)}",
                          deployed=round(u * entry, 2), at_risk=round(risk, 2), at_risk_how="loss at the cut",
                          pnl=pnl_row(lambda s: u * (s - entry)), rr=rr(u * (first_target - entry), risk),
                          horizon="Any date (no carry cost)", venue="Broker / exchange spot"))

        # C perp
        coin = None
        if cls == "crypto":
            coin = HL_NATIVE_ALIAS.get(t, t) if HL_NATIVE_ALIAS.get(t, t) in hl else None
        else:
            coin = f"xyz:{t}" if f"xyz:{t}" in hl else None
        perp_note = None
        if coin:
            m = hl[coin]
            mmr = 1 / (2 * m["maxLev"])
            lev = min(float(m["maxLev"]), house_max_lev(entry, cut, mmr))
            lq = liq_long(entry, lev, mmr)
            while lev > 1.0 and lq >= cut:
                lev = round(lev - 0.1, 1)
                lq = liq_long(entry, lev, mmr)
            fr, fr_src = funding_avg(coin, m["funding"] or 0)
            notional = u * entry
            fund = notional * (fr or 0) * 24 * H
            margin = notional / lev
            strat.append(dict(id="C", kind="perp", title="Hyperliquid perp", venue=f"Hyperliquid {coin} (isolated)",
                              size=f"{u:g} {coin} long at {pxs(entry)}, {lev:g}x isolated",
                              deployed=round(margin, 2), notional=round(notional, 2), leverage=lev,
                              liq=round(lq, 8), liq_vs_cut=round((cut - lq) / cut * 100, 1) if lq else None,
                              at_risk=round(risk, 2), at_risk_how="loss at the cut, same exposure as shares",
                              funding=round(fund, 2), funding_rate_h=fr, funding_src=fr_src,
                              funding_apr=round((fr or 0) * 24 * 365 * 100, 2), mark=m["mark"],
                              pnl=pnl_row(lambda s: u * (s - entry) - fund), rr=rr(u * (first_target - entry) - fund, risk),
                              horizon=f"Held {H} days, funding charged"))
        else:
            perp_note = "No Hyperliquid perp lists this name, so C is omitted." if not hl_err else f"Hyperliquid API unavailable ({hl_err}); C not computed."

        # Options (A, B)
        opt_note = None
        if cls != "stock":
            opt_note = "No listed options for this coin, so A and B are omitted."
        elif chain_err:
            opt_note = chain_err + ", so A and B are omitted (no numbers invented)."
        else:
            put = pick_put(chain_rows, entry, cut, chain_asof)
            if put:
                pr, pm, pd = put
                K = pr["k"]
                per = (K - pm - cut) * 100
                n, fits = rr_rule_contracts(Rb, per)
                prem = pm * 100 * n
                ar = per * n
                strat.append(dict(id="A", kind="csp", title="Cash-secured put", venue="Broker (E*TRADE / Robinhood)",
                                  size=f"Sell {n} × {pr['exp'].strftime('%b %-d, %Y')} {pxs(K)} put at the {pxs(pm)} mid",
                                  contract=dict(exp=pr["exp"].isoformat(), strike=K, bid=pr["p"][0], ask=pr["p"][1], mid=round(pm, 2), oi=pr["p"][3], dte=pd),
                                  deployed=round(K * 100 * n, 2), deployed_how="Cash held to secure the put",
                                  premium=round(prem, 2), at_risk=round(ar, 2),
                                  at_risk_how="loss if assigned, then at the cut (net of premium)",
                                  pnl=pnl_row(lambda s: n * 100 * (pm - max(K - s, 0))),
                                  rr=rr(n * 100 * (pm - max(K - first_target, 0)), ar),
                                  horizon=f"At the put's expiry ({pd} days); above {pxs(K)} you keep the premium and own nothing",
                                  risk_ratio=round(ar / Rb, 2)))
            else:
                strat.append(dict(id="A", kind="csp", title="Cash-secured put", unavailable=True,
                                  why="No 25–95 day put with a two-sided market, 50+ open interest and a strike between 15% under the entry and the entry."))
            if call:
                cr, cm, cd, civ, cde = call
                K = cr["k"]
                n, fits = rr_rule_contracts(Rb, cm * 100)
                debit = cm * 100 * n
                T = cd / 365
                strat.append(dict(id="B", kind="call", title="Long call", venue="Broker (E*TRADE / Robinhood)",
                                  size=f"Buy {n} × {cr['exp'].strftime('%b %-d, %Y')} {pxs(K)} call at the {pxs(cm)} mid",
                                  contract=dict(exp=cr["exp"].isoformat(), strike=K, bid=cr["c"][0], ask=cr["c"][1], mid=round(cm, 2), oi=cr["c"][3], dte=cd, iv=round(civ * 100, 1), delta=round(cde, 2)),
                                  deployed=round(debit, 2), deployed_how="Premium paid", at_risk=round(debit, 2), at_risk_how="premium = max loss",
                                  pnl=pnl_row(lambda s: n * 100 * (max(s - K, 0) - cm)),
                                  pnl_today=pnl_row(lambda s: n * 100 * (bs(s, K, T, civ) - cm)),
                                  rr=rr(n * 100 * (max(first_target - K, 0) - cm), debit),
                                  rr_today=rr(n * 100 * (bs(first_target, K, T, civ) - cm), debit),
                                  horizon=f"At expiry ({cd} days); second line = if the price got there today, same {civ*100:.0f}% implied vol",
                                  risk_ratio=round(debit / Rb, 2)))
            else:
                strat.append(dict(id="B", kind="call", title="Long call", unavailable=True,
                                  why="No 10–25 month call with a two-sided market and a 0.5–0.8 delta on the Nasdaq chain."))
        for s in strat:
            if s.get("unavailable"):
                continue
            s["risk_ratio"] = round(s["at_risk"] / Rb, 2)
            s["leveled"] = s["risk_ratio"] <= 1.25 and (s["risk_ratio"] >= 0.75 or s["kind"] not in ("csp", "call"))
            if s["risk_ratio"] > 1.25:
                s["level_note"] = f"Not possible within 1.25R: 1 contract risks {s['risk_ratio']:.1f}R ({money(s['at_risk'])})."
            elif not s["leveled"]:
                s["level_note"] = f"Whole contracts land at {s['risk_ratio']:.2f}R (nearest to 1R without going over 1.25R)."
            s["rr_grade"] = None if s.get("rr") is None else ("pass" if s["rr"] >= rr_rule.MIN_RR else ("near" if s["rr"] >= 2 else "miss"))
            s["status"] = "PLANNED, NOT PLACED" + ("" if s["rr_grade"] == "pass" else f" · misses 3:1 ({s['rr']:.1f}:1)" if s.get("rr") is not None else "")
            if s.get("notional") or s["kind"] == "spot":
                s["pct_book"] = round((s.get("notional") or s["deployed"]) / risk_unit["book_usd"] * 100, 1) if risk_unit else None
        order_lines = []
        for o in my_oo:
            if o.get("px") and o.get("sz"):
                lr = o["sz"] * (o["px"] - cut) if o["side"] == "buy" else None
                oa = rr_rule.assess(o["px"], cut, T1) if o["side"] == "buy" else None
                order_lines.append(dict(text=f"OPEN ORDER (API, {o['venue']}): {o['side']} {o['sz']:g} {o.get('coin') or t} at {pxs(o['px'])} {o.get('tif') or ''}".strip()
                                         + (f" — if filled it risks {money(lr)} to the cut ({lr/Rb:.2f}R); R:R {oa['rr']:.1f}:1 to the {pxs(T1)} first target ({'passes' if oa['passes'] else 'misses'} 3:1)." if lr and oa else ""),
                                        at_risk=round(lr, 2) if lr else None, rr=oa["rr"] if oa else None, passes=oa["passes"] if oa else None, px=o["px"], sz=o["sz"]))
        notes = []
        if t == "ALAB":
            notes.append(f"Covered calls are only allowed above the $325.68 basis; at {pxs(now_px)} none are shown.")
        if "house: pass" in seat:
            notes.insert(0, "House passed on this name (Nov 29). The table is reference only: nothing arms unless the verdict flips to own and a closed-week weekly Max Buy confirms.")
        if status == "hold":
            h = r.get("hold") or {}
            notes.append(f"ON HOLD: {h.get('short') or 'owner hold'}. The confirmed weekly Max Buy stays valid, but this is not a buy today ({h.get('decided_by','owner')}).")
        elif status != "buy":
            notes.append("No closed-week weekly Max Buy yet, so this is not a buy. Sizes are pre-computed at today's price for when one prints.")
        else:
            notes.append(f"Confirmed closed-week weekly Max Buy: buy 1 at {pxs(entry)}.")
        if perp_note:
            notes.append(perp_note)
        if opt_note:
            notes.append(opt_note)
        pk = (ST.get(t) or {}).get("pick")
        setup = rr_rule.assess(entry, cut, float(T1))
        gp = rr_rule.guideposts(status in ("buy", "hold"), None, r.get("score"), r.get("gate_pass"), r.get("core"), now_px, fv, r.get("fv_conf"),
                                entry, cut, float(T1), T1src, risk_unit, hold=r.get("hold") if status == "hold" else None, cls=cls)
        avail = [x for x in strat if not x.get("unavailable") and x.get("leveled") and x.get("rr") is not None]
        best = max(avail, key=lambda x: x["rr"]) if avail else None
        out[t] = dict(t=t, show=True, status=status, cls=cls, entry=entry, first_target=float(T1), first_target_src=T1src,
                      setup=setup, checks=r.get("checks") or gp["checks"], house_call=r.get("house_call") or gp["verdict"], verdict_kind=r.get("verdict_kind") or gp["verdict_kind"],
                      best=dict(id=best["id"], title=best["title"], size=best["size"], deployed=best["deployed"], at_risk=best["at_risk"], rr=best["rr"]) if best else None,
                      risk_unit=risk_unit, core=bool(r.get("core")), now=now_px, cut=cut, drop_pct=round(drop * 100, 1),
                      budget=round(budget, 2), budget_src=budget_src, R=round(Rb, 2), rule=rule,
                      horizon_days=H, horizon=H_label,
                      scenarios=scen, strategies=strat, open_orders=order_lines, notes=notes, pick=pk,
                      quotes=dict(options=(f"Nasdaq option-chain API, last trade as of {chain_asof.strftime('%b %-d, %Y')} close" if chain_asof else None),
                                  hyperliquid=(f"Hyperliquid API {hl_at}" if hl and not hl_err else None),
                                  price=(f"Nasdaq last trade {chain_asof.strftime('%b %-d')}" if chain_spot else f"Cockpit mark {(load(d,'values.json') or {}).get('prices_marked_et','')}")))
        log(f"{t:8} {status:4} R={Rb:8.0f} entry={entry:<10g} cut={cut:<10g} " + " ".join(f"{s['id']}:{'-' if s.get('unavailable') else round(s['at_risk'])}" for s in strat))
    doc = dict(about=("Leveled strategy comparison per Charts name: every strategy sized to the same dollars at risk (1R), "
                      "P&L precomputed at the same price scenarios. Built by strategy_compare.py from live Nasdaq option chains and the Hyperliquid API. "
                      "Everything is PLANNED, NOT PLACED unless a line says OPEN ORDER (API)."),
               rule=("1R = 1% of the latest good book total (house rule, Pablo t1806u); 3:1 to the first expected target is a guidepost (t1807u). Shares/spot and perp risk the loss to the cut; "
                     "a cash-secured put risks the loss if assigned and the price sits on the cut, net of premium; a long call risks its premium."),
               updated_et=now.strftime("%b %-d, %Y %-I:%M %p ET"), names=out, open_order_notes=oo_notes)
    json.dump(doc, open(os.path.join(d, "strategy-compare.json"), "w"), indent=1, allow_nan=False)
    return doc


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--dir", default=os.path.dirname(os.path.abspath(__file__)))
    a.add_argument("--max-chain-age-h", type=float, default=3.0)
    a.add_argument("--only")
    o = a.parse_args()
    doc = build(o.dir, o.max_chain_age_h, set(o.only.upper().split(",")) if o.only else None)
    print(f"strategy-compare.json: {sum(1 for v in doc['names'].values() if v.get('show'))} tables, {len(doc['names'])} names")
