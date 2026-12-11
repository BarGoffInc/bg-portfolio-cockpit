#!/usr/bin/env python3
"""turnaround.py - the "Turnaround / Green-Light" (offense) signals for the cockpit Market Threat page.

Called by threat.py on every refresh; threat.json gets a fresh "turnaround" object. Read-only, no keys, places no orders.
Seven live signals, all real data (nothing hardcoded):
  1 Fed net liquidity      FRED WALCL (millions $) - WTREGEN (millions $) - RRPONTSYD (BILLIONS $ x1000 -> millions)
  2 High-yield credit      FRED BAMLH0A0HYM2 (percent)
  3 VIX panic cleared      Yahoo ^VIX / ^VIX3M
  4 Copper / gold          Yahoo HG=F / GC=F
  5 Semis vs S&P           Yahoo SMH / SPY
  6 Breadth                Yahoo 11 SPDR sector ETFs vs their 50-day averages (+ RSP/SPY note)
  7 Crypto dry powder      DefiLlama USDT+USDC 30-day supply (from calamity-watch last-macro.json) + Hyperliquid BTC/SOL funding
A signal that cannot be fetched falls back to its last good reading (marked stale) or shows NO DATA; it never breaks threat.py.
"""
import csv, io, json, re, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
CW = "/workspace/conviction/calamity-watch"
UA = {"User-Agent": "Mozilla/5.0"}
SECTORS = ["XLK", "XLF", "XLI", "XLV", "XLY", "XLP", "XLE", "XLU", "XLB", "XLRE", "XLC"]
FIRING, WARMING, WAITING, NODATA = "FIRING", "WARMING", "WAITING", "NO DATA"


def _get(url, data=None, headers=None, timeout=20, tries=3):
    last = None
    for i in range(tries):
        try:
            h = dict(UA); h.update(headers or {})
            req = urllib.request.Request(url, data=data, headers=h)
            return urllib.request.urlopen(req, timeout=timeout).read()
        except Exception as e:
            last = e; time.sleep(1.5 * (i + 1))
    raise RuntimeError("fetch failed: %s (%s)" % (url[:70], last))


_FRED = {}
def fred(series_id, since):
    if series_id in _FRED: return _FRED[series_id]
    url = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=%s&cosd=%s" % (series_id, since)
    rows = list(csv.reader(io.StringIO(_get(url, headers={"User-Agent": "curl/8.5.0"}, timeout=45, tries=3).decode())))   # FRED stalls on browser-style user agents
    out = []
    for r in rows[1:]:
        try: out.append((r[0], float(r[1])))
        except Exception: continue          # FRED prints "." for holidays
    if not out: raise RuntimeError("FRED %s empty" % series_id)
    _FRED[series_id] = out
    return out


def yahoo_daily(sym):
    url = "https://query1.finance.yahoo.com/v8/finance/chart/%s?range=1y&interval=1d&includePrePost=false" % urllib.parse.quote(sym)
    d = json.loads(_get(url))
    r = d["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", 0)
    out = []
    for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]):
        if c is None: continue
        out.append((datetime.fromtimestamp(t + off, timezone.utc).strftime("%Y-%m-%d"), float(c)))
    out = sorted(dict(out).items())          # one close per day
    if len(out) < 60: raise RuntimeError("Yahoo %s: only %d bars" % (sym, len(out)))
    return out


def ratio(a, b):
    db = dict(b)
    return [(d, x / db[d]) for d, x in a if d in db and db[d]]


def sma(vals, n):
    return sum(vals[-n:]) / n


def pct(a, b):
    return (a / b - 1) * 100


def sg(x, d=1):
    return ("+" if x > 0 else ("-" if x < 0 else "")) + ("%." + str(d) + "f") % abs(x)


def sig(key, name, question, status, reading, trend, asof, source, metrics, rule):
    return {"key": key, "name": name, "question": question, "status": status, "reading": reading, "trend": trend,
            "as_of": asof, "source": source, "metrics": metrics, "rule": rule}


# ---------------------------------------------------------------------------------------------
def s_netliq(today):
    since = (today - timedelta(days=200)).strftime("%Y-%m-%d")
    wal, tga, rrp = fred("WALCL", since), fred("WTREGEN", since), fred("RRPONTSYD", since)   # WALCL, WTREGEN = $ millions; RRPONTSYD = $ billions
    tg, rr = dict(tga), sorted(rrp)
    def rrp_at(d):
        v = None
        for dd, x in rr:
            if dd <= d: v = x
        return v
    pts = []
    for d, w in wal:
        if d in tg and rrp_at(d) is not None:
            pts.append((d, w - tg[d] - rrp_at(d) * 1000.0))     # millions $
    if len(pts) < 14: raise RuntimeError("net liquidity: too few weekly points (%d)" % len(pts))
    now, p4, p13 = pts[-1][1], pts[-5][1], pts[-14][1]
    c4, c13 = (now - p4) / 1000.0, (now - p13) / 1000.0     # $B
    c4p, c13p = pct(now, p4), pct(now, p13)
    if c4 > 50 and c13 > 0: st = FIRING
    elif c4 > 0 or c13 > 50: st = WARMING
    else: st = WAITING
    wi = [x for x in wal if x[0] == pts[-1][0]][0][1]
    return sig("net_liquidity", "Fed net liquidity", "Is Fed money in the system growing again?", st,
               "$%.2fT" % (now / 1e6),
               "4 weeks %s$%.0fB (%s%%) · 13 weeks %s$%.0fB (%s%%)" % ("+" if c4 >= 0 else "-", abs(c4), sg(c4p, 2), "+" if c13 >= 0 else "-", abs(c13), sg(c13p, 2)),
               pts[-1][0], "FRED WALCL - WTREGEN - RRPONTSYD",
               {"net_liq_usd_t": round(now / 1e6, 4), "fed_assets_t": round(wi / 1e6, 4), "tga_t": round(tg[pts[-1][0]] / 1e6, 4),
                "rrp_b": round(rrp_at(pts[-1][0]), 3), "chg_4w_b": round(c4, 1), "chg_4w_pct": round(c4p, 3),
                "chg_13w_b": round(c13, 1), "chg_13w_pct": round(c13p, 3)},
               "Firing: 4-week change above +$50B and 13-week above 0. Warming: 4-week up, or 13-week above +$50B.")


def s_hy(today):
    h = fred("BAMLH0A0HYM2", (today - timedelta(days=130)).strftime("%Y-%m-%d"))
    v = [x for _, x in h]
    last, peak60 = v[-1], max(v[-60:])
    drop = peak60 - last
    c20 = last - v[-21]
    if (drop >= 0.30 and c20 < 0) or (last < 3.5 and c20 < 0): st = FIRING
    elif 0.10 <= drop < 0.30: st = WARMING
    else: st = WAITING
    return sig("hy_credit", "High-yield credit healing", "Are junk-bond spreads tightening off a peak?", st,
               "%.2f%% spread" % last,
               "%.2f pts under its 60-day peak (%.2f%%) · 20-day change %s pts" % (drop, peak60, sg(c20, 2)),
               h[-1][0], "FRED BAMLH0A0HYM2",
               {"oas": last, "peak_60d": peak60, "below_peak_pts": round(drop, 2), "chg_20d_pts": round(c20, 2)},
               "Firing: 0.30+ pts under the 60-day peak and falling over 20 days (or under 3.5% and falling). Warming: 0.10-0.29 under the peak.")


def s_vix(y):
    r = ratio(y["^VIX"], y["^VIX3M"])[-45:]
    v = [x for _, x in r]
    last, mx30, hi10 = v[-1], max(v[-30:]), max(v[-10:])
    if (last < 0.95 and mx30 >= 1.0) or last < 0.88: st = FIRING
    elif last < 0.95: st = WARMING            # calm already, but no recent panic to clear
    elif last < 1.0 and last < hi10: st = WARMING
    else: st = WAITING
    vx = dict(y["^VIX"])[r[-1][0]]; v3 = dict(y["^VIX3M"])[r[-1][0]]
    return sig("vix_panic", "VIX panic cleared", "Has fear in the options market calmed?", st,
               "VIX %.1f / VIX3M %.1f = %.2f" % (vx, v3, last),
               "30-day high %.2f · 10-day high %.2f%s" % (mx30, hi10, " · panic (1.00+) has cleared" if (last < 0.95 and mx30 >= 1.0) else ""),
               r[-1][0], "Yahoo ^VIX, ^VIX3M",
               {"vix": round(vx, 2), "vix3m": round(v3, 2), "ratio": round(last, 3), "max_30d": round(mx30, 3), "max_10d": round(hi10, 3)},
               "Firing: ratio under 0.95 after touching 1.00 in the last 30 days, or under 0.88. Warming: 0.95-1.00 and off its 10-day high. Waiting: 1.00+.")


def ma_signal(key, name, question, a, b, src, label, fire_chg, warm_chg):
    r = ratio(a, b)[-90:]
    v = [x for _, x in r]
    last, ma50 = v[-1], sma(v, 50)
    c20 = pct(last, v[-21])
    above = last > ma50
    if above and c20 > fire_chg: st = FIRING
    elif above or c20 > warm_chg: st = WARMING
    else: st = WAITING
    return sig(key, name, question, st, label % last,
               "%s its 50-day average (%.4g) by %s%% · 20-day change %s%%" % ("above" if above else "below", ma50, "%.1f" % abs(pct(last, ma50)), sg(c20, 1)),
               r[-1][0], src,
               {"ratio": round(last, 5), "ma50": round(ma50, 5), "vs_ma50_pct": round(pct(last, ma50), 2), "chg_20d_pct": round(c20, 2)},
               "Firing: above the 50-day average and up more than %s%% in 20 days. Warming: above the average, or up more than %s%%." % (fire_chg, warm_chg))


def s_copper(y):
    s = ma_signal("copper_gold", "Copper / gold growth pulse", "Is industry demand rising against the safe haven?", y["HG=F"], y["GC=F"],
                  "Yahoo HG=F / GC=F", "Copper/gold %.3f", 2.0, 1.0)
    m = s["metrics"]; hg, gc = dict(y["HG=F"]), dict(y["GC=F"]); d = s["as_of"]
    s["reading"] = "Copper $%.2f / gold $%s = %.5f" % (hg[d], format(round(gc[d]), ","), m["ratio"])
    return s


def s_semis(y):
    s = ma_signal("semis_spy", "Semis leading the S&P", "Are chip stocks outrunning the market?", y["SMH"], y["SPY"],
                  "Yahoo SMH / SPY", "SMH/SPY %.4f", 1.5, 0.0)
    return s


def s_breadth(y):
    ser = {s: y[s] for s in SECTORS}
    dates = sorted(set.intersection(*[set(d for d, _ in v) for v in ser.values()]))
    cl = {s: dict(v) for s, v in ser.items()}
    def count_at(i):          # sectors above their own 50-day average as of dates[i]
        n = 0
        for s in SECTORS:
            vals = [cl[s][d] for d in dates[i - 49:i + 1]]
            if cl[s][dates[i]] > sum(vals) / 50: n += 1
        return n
    N = len(dates) - 1
    now, c5 = count_at(N), count_at(N - 5)
    hist10 = [count_at(N - k) for k in range(0, 10)]
    low10 = min(hist10)
    thrust = low10 <= 3 and now - low10 >= 3
    if now >= 7 or thrust: st = FIRING
    elif 4 <= now <= 6 and now > c5: st = WARMING
    else: st = WAITING
    rs = ratio(y["RSP"], y["SPY"]); rsp20 = pct(rs[-1][1], rs[-21][1])
    zone = " · washed-out zone (3 or fewer)" if now <= 3 else ""
    above = [s for s in SECTORS if cl[s][dates[N]] > sum(cl[s][d] for d in dates[N - 49:N + 1]) / 50]
    return sig("breadth", "Market breadth", "Is the rally broad, or just a few names?", st,
               "%d of 11 sectors above their 50-day average" % now,
               "5 days ago: %d of 11 (%s) · 10-day low %d%s · equal-weight vs cap-weight S&P 20-day %s%%" % (c5, "expanding" if now > c5 else ("shrinking" if now < c5 else "unchanged"), low10, zone, sg(rsp20, 1)),
               dates[N], "Yahoo 11 sector ETFs, RSP/SPY",
               {"above_50d": now, "five_days_ago": c5, "low_10d": low10, "thrust": bool(thrust), "rsp_spy_20d_pct": round(rsp20, 2), "sectors_above": above},
               "Firing: 7+ of 11 above the 50-day, or a jump of 3+ off a low of 3 or fewer. Warming: 4-6 and rising vs 5 days ago.")


def hl_funding():
    d = json.loads(_get("https://api.hyperliquid.xyz/info", data=json.dumps({"type": "metaAndAssetCtxs"}).encode(), headers={"Content-Type": "application/json"}))
    out = {}
    for u, c in zip(d[0]["universe"], d[1]):
        if u["name"] in ("BTC", "SOL"):
            out[u["name"]] = float(c["funding"]) * 24 * 365 * 100      # hourly rate -> annualized %
    if set(out) != {"BTC", "SOL"}: raise RuntimeError("Hyperliquid funding: BTC/SOL missing")
    return out


def s_crypto():
    mac = json.load(open(CW + "/state/last-macro.json"))
    ind = {i["key"]: i for i in mac["indicators"]}
    tt, uc = ind["supply_usdt"], ind["supply_usdc"]
    nums = []
    for i in (tt, uc):
        m = re.search(r"([\d.]+)bn vs ([\d.]+)bn", i.get("note", ""))
        if not m: raise RuntimeError("stablecoin note unparsable: " + i.get("note", ""))
        nums.append((float(m.group(1)), float(m.group(2))))
    now_b, ago_b = sum(n[0] for n in nums), sum(n[1] for n in nums)
    chg_b, chg_p = now_b - ago_b, pct(now_b, ago_b)
    f = hl_funding()
    neg_both, neg_any = f["BTC"] < 0 and f["SOL"] < 0, f["BTC"] < 0 or f["SOL"] < 0
    if chg_p > 1.0 or (chg_p >= 0 and neg_both): st = FIRING
    elif chg_p > 0 or neg_any: st = WARMING
    else: st = WAITING
    return sig("crypto_dry_powder", "Crypto dry powder & funding", "Is fresh cash returning, and are shorts crowded?", st,
               "USDT+USDC $%.1fB, 30-day %s$%.1fB (%s%%)" % (now_b, "+" if chg_b >= 0 else "-", abs(chg_b), sg(chg_p, 2)),
               "Funding (annualized) BTC %s%% · SOL %s%% (Hyperliquid's neutral default is about +11%%)" % (sg(f["BTC"], 1), sg(f["SOL"], 1)),
               tt.get("as_of", ""), "DefiLlama (via threat monitor) + Hyperliquid",
               {"stable_now_b": round(now_b, 1), "stable_30d_ago_b": round(ago_b, 1), "chg_30d_b": round(chg_b, 2), "chg_30d_pct": round(chg_p, 2),
                "btc_funding_ann_pct": round(f["BTC"], 2), "sol_funding_ann_pct": round(f["SOL"], 2)},
               "Firing: stablecoin supply up more than 1% in 30 days, or flat/up with BTC and SOL funding both negative. Warming: supply up, or either funding negative.")


# ---------------------------------------------------------------------------------------------
def build(prev=None):
    """Returns the turnaround dict. prev = last turnaround block (for per-signal stale fallback)."""
    now = datetime.now(ET); today = now.date()
    prev_sig = {s["key"]: s for s in ((prev or {}).get("signals") or [])}
    syms = ["^VIX", "^VIX3M", "HG=F", "GC=F", "SMH", "SPY", "RSP"] + SECTORS
    y, yerr = {}, {}
    def one(s):
        try: y[s] = yahoo_daily(s)
        except Exception as e: yerr[s] = str(e)
    since = (today - timedelta(days=200)).strftime("%Y-%m-%d")
    def pre(sid):
        try: fred(sid, since)
        except Exception: pass     # the signal itself will retry and fall back cleanly
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(pre, ["WALCL", "WTREGEN", "RRPONTSYD", "BAMLH0A0HYM2"]) if False else [])
        futs = [ex.submit(pre, x) for x in ["WALCL", "WTREGEN", "RRPONTSYD", "BAMLH0A0HYM2"]] + [ex.submit(one, x) for x in syms]
        for fu in futs: fu.result()
    def need(*s):
        miss = [x for x in s if x not in y]
        if miss: raise RuntimeError("missing Yahoo data: " + ", ".join(miss))
    def guard(fn, deps=()):
        def run():
            need(*deps); return fn()
        return run
    jobs = [("net_liquidity", "Fed net liquidity", lambda: s_netliq(today)),
            ("hy_credit", "High-yield credit healing", lambda: s_hy(today)),
            ("vix_panic", "VIX panic cleared", guard(lambda: s_vix(y), ["^VIX", "^VIX3M"])),
            ("copper_gold", "Copper / gold growth pulse", guard(lambda: s_copper(y), ["HG=F", "GC=F"])),
            ("semis_spy", "Semis leading the S&P", guard(lambda: s_semis(y), ["SMH", "SPY"])),
            ("breadth", "Market breadth", guard(lambda: s_breadth(y), SECTORS + ["RSP", "SPY"])),
            ("crypto_dry_powder", "Crypto dry powder & funding", s_crypto)]
    sigs = []
    for key, name, fn in jobs:
        try:
            sigs.append(fn())
        except Exception as e:
            old = prev_sig.get(key)
            if old and old.get("status") in (FIRING, WARMING, WAITING):
                old = dict(old); old["stale"] = True; old["error"] = str(e)[:160]
                old["trend"] = "Live fetch failed; showing last good reading from " + str(old.get("as_of")) + ". " + old.get("trend", "")
                sigs.append(old)
            else:
                sigs.append(sig(key, name, "", NODATA, "No live data right now", str(e)[:160], "", "", {}, ""))
    f = sum(s["status"] == FIRING for s in sigs); w = sum(s["status"] == WARMING for s in sigs)
    wt = sum(s["status"] == WAITING for s in sigs); nd = sum(s["status"] == NODATA for s in sigs)
    if f >= 5: stage, line = "GREEN LIGHT", "Turnaround confirmed — deploy cash into conviction runs"
    elif 3 <= f <= 4 or (f >= 2 and f + w >= 4): stage, line = "EARLY TURN", "Early green shoots — start scaling starters, keep stops tight"
    else: stage, line = "WAIT / PATIENCE", "Not turned yet — keep cash dry and wait for confirmation"
    names = lambda st: ", ".join(s["name"] for s in sigs if s["status"] == st)
    parts = []
    if f: parts.append("Firing: " + names(FIRING) + ".")
    if w: parts.append("Warming: " + names(WARMING) + ".")
    if not f and not w: parts.append("Nothing has started to turn yet.")
    return {"generated_et": now.isoformat(timespec="minutes"), "stage": stage, "verdict": line, "firing": f, "warming": w, "waiting": wt,
            "no_data": nd, "total": 7, "score": "%d / 7 firing" % f, "summary": " ".join(parts), "signals": sigs,
            "rules": "Green light: 5+ firing. Early turn: 3-4 firing, or 2+ firing with 4+ firing or warming. Otherwise wait. Signals only; nothing here places a trade.",
            "yahoo_errors": yerr}


if __name__ == "__main__":
    prev = None
    try: prev = json.load(open("threat.json")).get("turnaround")
    except Exception: pass
    print(json.dumps(build(prev), indent=1))
