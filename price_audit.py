#!/usr/bin/env python3
"""Fresh-price pull + price audit for every scored/ranked name (Dec 17, 2026).

  python3 price_audit.py [--dir DIR] [--no-fix]

Runs on every cockpit rebuild (master_plan.py rebuild, which the 3-hourly refresh_orch.py runs), after the
engine, fair-value marks and candle bake, and before the consistency check.

1. Pulls a fresh quote for every name in values.json / ranking.json:
     US stocks/ETFs : Yahoo chart meta regularMarketPrice + regularMarketTime (the latest trade or close,
                      even when Yahoo's daily bar list is missing the latest session, which happened on the
                      ~9 PM ET refresh on Dec 14, 15 and 16), checked against Nasdaq's quote.
     crypto         : CoinGecko (same ids as fair_values.py), DexScreener for the DEX-only meme tokens.
2. Repairs (unless --no-fix): values.json price + % vs fair value, engine.json px (only when it is off the
   fresh quote), and a missing latest daily bar in candles/<T>.json. Fair values themselves are never changed.
3. Audits every name: stored price older than 1 trading day, or more than 10% off the fresh quote, or no fresh
   quote -> bad. Writes price_audit.json (pass/fail + bad names) and exits 1 on fail so the refresh reports it.
Nothing here places or changes an order, and no plan decision is touched.
"""
import json, os, sys, time, datetime as dt, urllib.request, statistics
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dex_quotes import best_pool, consistent_pools, positive, agrees, liquidity, MAX_POOL_RATIO

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
YSYM = {"SKHY": "000660.KS", "BRK.B": "BRK-B"}
CG = {"BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple", "HYPE": "hyperliquid", "UNI": "uniswap",
      "DRIFT": "drift-protocol", "LIT": "lighter", "NEAR": "near", "RENDER": "render-token", "SUI": "sui", "TAO": "bittensor",
      "ZEC": "zcash", "AKT": "akash-network", "VVV": "venice-token", "SPX": "spx6900",
      "LINK": "chainlink", "ENA": "ethena", "ASTER": "aster-2", "MORPHO": "morpho", "PUMP": "pump-fun", "JUP": "jupiter-exchange-solana",
      "CAKE": "pancakeswap-token", "DRV": "derive", "FET": "fetch-ai", "SEI": "sei-network", "VIRTUAL": "virtual-protocol", "BP": "backpack",
      "SN53": "efficientfrontier"}   # engy, Bittensor SN53 (kept on watch Dec 21, 2026)
FLOOR = {"SPX": "0xe0f63a424a4439cbe457d80e4f4b51ad25b2c56c", "DJI6930": "DQnkBM4eYYMnVE8Qy2K3BB7uts1fh2EwBVktEz6jpump",
         "WOOD": "0xf8bc08092c06db6148114dcf82af881f1085f92b", "ZCM": "0x975fAEd559B45fEB8A5c5CeB940e614302947777",
         "STONK": "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx", "DRIFT": "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7",
         "ZCAT": "HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR", "SI": "DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP",
         "FONE": "CTPoyCwkjMvoJwU4xvZZqoD8tiYk6yDchySiN5gGpump", "PENGO": "F2k82EcxLtzekq1bfoGVdgp6EXZ5dLT1jE7g3LvQpump",
         "BP": "BPxxfRCXkUVhig4HS1Lh7kZqV6SPJhzfEk4x6fVBjPCy"}
ALIAS = {"SPX6900": "SPX"}          # board ticker -> values ticker
NO_FEED = {"SN51+SN4"}               # subnet basket: no public price feed
OFF_PCT = 10.0
ENGINE_FIX_PCT = 3.0


def now_et():
    return dt.datetime.now(ET)


def fmt_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {d.year} {h}:{d.strftime('%M')} {d.strftime('%p')} ET"


def short_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {h}:{d.strftime('%M')} {d.strftime('%p')} ET"


def get(url, tries=3, timeout=25, data=None, headers=None):
    last = None
    for i in range(tries):
        try:
            h = headers or {"User-Agent": "Mozilla/5.0"}
            req = urllib.request.Request(url, headers=h, data=data)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8", "ignore"))
        except Exception as e:
            last = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"{url.split('?')[0]}: {last}")


def num(s):
    if s is None: return None
    if isinstance(s, (int, float)): return float(s)
    s = str(s).strip().replace("$", "").replace(",", "")
    try: return float(s)
    except ValueError: return None


def load(p):
    with open(p) as f:
        return json.load(f)


def save(p, obj, indent=1):
    tmp = p + ".tmp"
    with open(tmp, "w") as f:
        json.dump(obj, f, ensure_ascii=False, indent=indent)
    os.replace(tmp, p)


def prev_trading_day(d):
    d = d - dt.timedelta(days=1)
    while d.weekday() >= 5:
        d -= dt.timedelta(days=1)
    return d


# ------------------------------------------------------------------ fresh quotes
def yahoo_quote(t):
    s = YSYM.get(t, t)
    for host in ("query1", "query2"):
        try:
            j = get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{s}?range=5d&interval=1d", tries=2)
            r = j["chart"]["result"][0]
            m = r["meta"]
            tz = ZoneInfo(m.get("exchangeTimezoneName") or "America/New_York")
            rmt = m.get("regularMarketTime")
            q = r["indicators"]["quote"][0]
            bars = []
            for i, ts in enumerate(r.get("timestamp") or []):
                o, h, l, c, v = (q[k][i] for k in ("open", "high", "low", "close", "volume"))
                if None in (o, h, l, c):
                    continue
                bars.append([dt.datetime.fromtimestamp(ts, tz).date().isoformat(), o, h, l, c, v or 0])
            return dict(price=m.get("regularMarketPrice"), time=dt.datetime.fromtimestamp(rmt, ET) if rmt else None,
                        session=dt.datetime.fromtimestamp(rmt, tz).date().isoformat() if rmt else None,
                        currency=m.get("currency"), source=f"Yahoo Finance ({s})", bars=bars,
                        tz=str(tz), exchange=m.get("fullExchangeName") or m.get("exchangeName"))
        except Exception:
            continue
    return None


def nasdaq_quote(t):
    try:
        j = get(f"https://api.nasdaq.com/api/quote/{t}/info?assetclass=stocks", tries=2, timeout=15,
                headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
        d = j.get("data") or {}
        pd_ = d.get("primaryData") or {}
        sd = d.get("secondaryData") or {}
        # after hours primaryData is the after-hours trade; secondaryData is the regular-session close
        p = num(sd.get("lastSalePrice")) if sd.get("lastSalePrice") else num(pd_.get("lastSalePrice"))
        return p
    except Exception:
        return None


def coingecko(ids):
    out = {}
    try:
        j = get("https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&include_last_updated_at=true&ids=" + ",".join(sorted(set(ids))))
        for k, v in j.items():
            if v.get("usd"):
                out[k] = (float(v["usd"]), dt.datetime.fromtimestamp(v.get("last_updated_at") or time.time(), ET))
    except Exception as e:
        print("CoinGecko unavailable:", e, file=sys.stderr)
    return out


def dexscreener_quote(addr):
    try:
        d = get(f"https://api.dexscreener.com/latest/dex/tokens/{addr}", tries=2, timeout=15)
        good, rejected_pools = consistent_pools(d.get("pairs") or [], addr)
        if not good:
            return None
        top = max(good, key=liquidity)
        p = num(top.get("priceUsd"))
        mc = positive(top.get("marketCap")) or positive(top.get("fdv"))

        def describe(pool):
            return dict(chain=pool.get("chainId"), dex=pool.get("dexId"),
                        pair=pool.get("pairAddress"),
                        quote_token=(pool.get("quoteToken") or {}).get("symbol"),
                        price=num(pool.get("priceUsd")), liquidity_usd=liquidity(pool))

        return dict(price=p, market_cap=mc, pool=describe(top),
                    rejected_pools=[describe(x) for x in rejected_pools])
    except Exception:
        return None


def dexscreener(addr):
    q = dexscreener_quote(addr)
    return q["price"] if q else None


EXTREME_RATIO = 5.0


def extreme(a, b):
    a, b = positive(a), positive(b)
    return bool(a and b and (a / b >= EXTREME_RATIO or b / a >= EXTREME_RATIO))


def independent_references(book, bt, e, cls):
    """References independent of the fresh quote: recent chart closes and broker marks."""
    refs = []
    chart = (e.get("chart") or {}).get("c") or []
    closes = [positive(x) for x in chart[-7:]]
    closes = [x for x in closes if x is not None]
    if closes:
        refs.append(("recent chart closes", statistics.median(closes)))
    marks = []
    positions = (book or {}).get("positions") or {}
    if isinstance(positions, dict):
        for ps in positions.values():
            if not isinstance(ps, list):
                continue
            for pos in ps:
                if not isinstance(pos, dict) or pos.get("kind") not in ("crypto", "stock"):
                    continue
                if pos.get("written_off"):
                    continue
                sym = pos.get("symbol")
                if sym and ALIAS.get(sym, sym) == ALIAS.get(bt, bt):
                    m = positive(pos.get("mark"))
                    if m is not None:
                        marks.append(m)
    if marks:
        refs.append(("book mark", statistics.median(marks)))
    return refs


def extreme_problems(label, price, refs):
    price = positive(price)
    if price is None or not refs:
        return []
    # Flag only when the price disagrees extremely with every available reference.
    bad = [(name, ref) for name, ref in refs if extreme(price, ref)]
    if len(bad) != len(refs):
        return []
    return [f"extreme price mismatch: {label} {price:.8g} vs {name} {ref:.8g} (at least {EXTREME_RATIO:g}x apart)"
            for name, ref in bad]


def dex_reference_problems(label, price, refs):
    """DEX quotes must agree with at least one independent current/recent mark."""
    price = positive(price)
    if price is None or not refs:
        return []
    if any(agrees(price, ref) for _, ref in refs):
        return []
    return [f"DEX price mismatch: {label} {price:.8g} vs {name} {ref:.8g} (more than {MAX_POOL_RATIO:g}x apart)"
            for name, ref in refs]


def alternate_contract_quote(addr, chain):
    """Fetch a fresh independent contract price only after a DEX disagreement."""
    if not addr or not chain:
        return None
    try:
        if chain == "solana":
            d = get(f"https://lite-api.jup.ag/price/v3?ids={addr}", tries=1, timeout=15)
            p = positive((d.get(addr) or {}).get("usdPrice"))
            if p:
                return dict(price=p, time=now_et(), source="Jupiter")
    except Exception:
        pass
    try:
        key = f"{chain}:{addr}"
        d = get(f"https://coins.llama.fi/prices/current/{key}", tries=1, timeout=15)
        c = (d.get("coins") or {}).get(key) or {}
        p = positive(c.get("price"))
        ts = positive(c.get("timestamp"))
        confidence = c.get("confidence")
        if p and ts and -300 <= time.time() - ts <= 3600 and (confidence is None or confidence >= 0.9):
            return dict(price=p, time=dt.datetime.fromtimestamp(ts, ET), source="DefiLlama")
    except Exception:
        pass
    return None


def sync_dex_market_cap(v):
    """Keep the DEX liquidity-floor market cap consistent with its displayed price."""
    inputs = v.get("inputs") or []
    by = {i.get("label"): i for i in inputs if isinstance(i, dict)}
    if "DEX pools for this contract" not in by:
        return False
    mc, supply = by.get("Market cap"), by.get("Supply (market cap ÷ price)")
    p = positive(v.get("price"))
    if not mc or not supply or p is None:
        return False
    s = positive(num(supply.get("value")))
    if s is None:
        return False
    value = "$" + f"{s * p:,.0f}"
    if mc.get("value") == value:
        return False
    mc["value"] = value
    return True


def audit_coinbase_holdings(book, resolver=None):
    """Audit Coinbase holdings themselves, independently of the scored-name audit."""
    import coinbase_quotes as cq
    resolver = resolver or cq.Resolver()
    held = {}
    for p in ((book or {}).get("positions") or {}).get("coinbase") or []:
        if p.get("kind") != "crypto" or p.get("position_type") not in (None, "staked"):
            continue
        sym = str(p.get("symbol") or "")
        if p.get("position_type") == "staked" and sym.endswith(" (staked)"):
            sym = sym[:-len(" (staked)")]
        if not sym or sym in ("USD", "USDC", "USDT"):
            continue
        held.setdefault(sym, []).append(p)
    recorded = (book or {}).get("coinbase_quotes") or {}
    out = []
    for sym, positions in sorted(held.items()):
        q = resolver.resolve(sym)
        rec = recorded.get(sym) or {}
        if q["status"] == "coinbase" and rec.get("status") != "unresolved":
            continue
        issues = list(q.get("issues") or [])
        if rec.get("status") == "unresolved":
            issues += [i for i in rec.get("issues") or [] if i not in issues]
        cb_time = cq.timestamp(q.get("coinbase_time") or rec.get("coinbase_time"))
        for p in positions:
            book_px = cq.positive(p.get("mark"))
            problems = []
            live = cq.positive(q.get("price"))
            used_fallback = rec.get("status") == "fallback" and bool(p.get("mark_source")) and not str(p.get("mark_source")).startswith("Coinbase")
            description = sym + ": " + "; ".join(issues or ["Coinbase quote unavailable"])
            if q.get("coinbase_price") is not None:
                description += f" (Coinbase {q['coinbase_price']:.8g}"
                description += f", last trade {fmt_et(cb_time.astimezone(ET))})" if cb_time else ")"
            if live is None:
                problems.append("no fresh alternative quote could be pulled; Coinbase holding price is unverified")
            elif not used_fallback:
                problems.append(f"book holding is still marked at {book_px}; stale Coinbase quote was not replaced (live alternative {live:.8g})")
            elif book_px is None or abs(book_px / live - 1) > 0.03:
                problems.append(f"book holding mark {book_px} differs by more than 3% from live alternative {live:.8g}")
            if live is not None and used_fallback:
                description += f". Book uses {p.get('mark_source')}: {book_px}"
            out.append(dict(
                ticker=sym, symbol=p.get("symbol"),
                status=q["status"],
                coinbase_price=q.get("coinbase_price", rec.get("coinbase_price")),
                coinbase_time_et=fmt_et(cb_time.astimezone(ET)) if cb_time else None,
                issues=issues,
                book_price=book_px,
                book_source=p.get("mark_source"),
                book_time=p.get("mark_time"),
                alternative_price=live,
                alternative_source=q.get("source"),
                alternative_time_et=fmt_et(cq.timestamp(q["time"]).astimezone(ET)) if q.get("time") else None,
                fallback_used=used_fallback,
                warning=description,
                problems=problems,
            ))
    return out


def apply_coinbase_audit(rows, bad, corrections):
    by_ticker = {r.get("ticker"): r for r in rows}
    by_bad = {r.get("ticker"): r for r in bad}
    for c in corrections:
        t = c["ticker"]
        row = by_ticker.get(t)
        if row is None:
            row = dict(ticker=t, cls="crypto", stored_price=c["book_price"], stored_as_of=None,
                       fresh_price=c["alternative_price"], fresh_time_et=c["alternative_time_et"],
                       fresh_source=c["alternative_source"], engine_price=None, fair_value=None,
                       pct_vs_value=None, problems=[])
            rows.append(row)
            by_ticker[t] = row
        row.setdefault("warnings", []).append(c["warning"])
        row["coinbase_quote"] = {k: v for k, v in c.items() if k not in ("problems", "warning")}
        for problem in c["problems"]:
            row["problems"].append(problem)
            if t not in by_bad:
                by_bad[t] = dict(ticker=t, problems=[], stored_price=row.get("stored_price"), fresh_price=row.get("fresh_price"))
                bad.append(by_bad[t])
            by_bad[t]["problems"].append(problem)


def main():
    a = sys.argv[1:]
    dirp = a[a.index("--dir") + 1] if "--dir" in a else HERE
    fix = "--no-fix" not in a
    now = now_et()
    V = load(os.path.join(dirp, "values.json"))
    RK = load(os.path.join(dirp, "ranking.json"))
    EN = load(os.path.join(dirp, "engine.json"))
    board = {x["tk"]: x for x in RK.get("board", [])}
    eng = {x["t"]: x for x in EN.get("names", [])}
    names = {}  # values ticker -> cls
    for t, v in (V.get("names") or {}).items():
        bt = "SPX6900" if t == "SPX" else t
        names[t] = (board.get(bt) or {}).get("cls") or ("crypto" if t in CG or t in FLOOR else "stock")
    for bt, b in board.items():
        t = ALIAS.get(bt, bt)
        names.setdefault(t, b.get("cls"))

    stocks = [t for t, c in names.items() if c not in ("crypto",) and t not in NO_FEED]
    with ThreadPoolExecutor(8) as ex:
        yq = dict(zip(stocks, ex.map(yahoo_quote, stocks)))
    cg_ids = [CG[t] for t, c in names.items() if c == "crypto" and t in CG]
    cgm = coingecko(cg_ids) if cg_ids else {}

    fresh = {}
    for t, c in names.items():
        if t in NO_FEED:
            continue
        if c == "crypto":
            if t in CG and CG[t] in cgm:
                p, tm = cgm[CG[t]]
                fresh[t] = dict(price=p, time=tm, source=f"CoinGecko ({CG[t]})")
            elif t in FLOOR:
                q = dexscreener_quote(FLOOR[t])
                if q and q.get("price"):
                    fresh[t] = dict(price=q["price"], time=now, source="DexScreener", market_cap=q.get("market_cap"), pool=q.get("pool"), rejected_pools=q.get("rejected_pools", []))
        else:
            q = yq.get(t)
            if q and q.get("price"):
                fresh[t] = q

    repairs = []
    rows = []
    bad = []
    book_path = os.path.join(dirp, "book.json")
    book = load(book_path) if os.path.exists(book_path) else {}
    references = {}
    rejected = {}
    dex_details = {}
    dex_warnings = {}
    for t, c in names.items():
        bt = "SPX6900" if t == "SPX" else t
        refs = independent_references(book, bt, eng.get(bt) or {}, c)
        references[t] = refs
        f = fresh.get(t)
        if f and t not in NO_FEED:
            issues = extreme_problems("fresh quote", f.get("price"), refs)
            if t in FLOOR and f.get("source") == "DexScreener":
                dex_details[t] = {k: f[k] for k in ("pool", "rejected_pools") if k in f}
                dex_issues = dex_reference_problems("fresh quote", f.get("price"), refs)
                if dex_issues:
                    chain = (f.get("pool") or {}).get("chain")
                    alt = alternate_contract_quote(FLOOR[t], chain)
                    if alt and agrees(alt["price"], f["price"]):
                        # A real market move can outrun an older book mark or chart.
                        dex_warnings[t] = "; ".join(dex_issues) + f". Confirmed by {alt['source']} at {alt['price']:.8g}."
                    elif alt and any(agrees(alt["price"], ref) for _, ref in refs):
                        dex_warnings[t] = "; ".join(dex_issues) + f". Rejected DexScreener; using {alt['source']} at {alt['price']:.8g}."
                        dex_details[t]["rejected_quote"] = dict(price=f["price"], source=f["source"], problems=dex_issues)
                        fresh[t] = f = alt
                        issues = extreme_problems("fresh quote", f["price"], refs)
                    else:
                        issues = issues or dex_issues
                if issues:
                    rejected[t] = dict(price=f.get("price"), source=f.get("source"), problems=issues)
                    del fresh[t]
                else:
                    continue
            if issues:
                rejected[t] = dict(price=f.get("price"), source=f.get("source"), problems=issues)
                del fresh[t]
    # ---------------- repairs ----------------
    if fix:
        changed = False
        for t, v in (V.get("names") or {}).items():
            f = fresh.get(t)
            if not f or not f.get("price"):
                continue
            p = f["price"]
            old = v.get("price")
            asof = stock_asof(t, f, names.get(t)) if names.get(t) != "crypto" else fmt_et(f["time"])
            if old is None or abs(old / p - 1) > 0.0005 or v.get("as_of") != asof:
                if old is not None and abs(old / p - 1) > 0.005:
                    repairs.append(dict(ticker=t, file="values.json", old=old, new=sig(p), old_as_of=v.get("as_of")))
                v["price"] = sig(p)
                v["as_of"] = asof
                fv = v.get("fair_value")
                v["pct_vs_value"] = round((p / fv - 1) * 100, 1) if fv else None
                if v.get("optionality") and fv is not None:
                    hi = max(0.0, p - fv)
                    o = v["optionality"]
                    o["high"] = sig(hi)
                changed = True
            if sync_dex_market_cap(v):
                changed = True
            v["price_source"] = f["source"]
            v["price_time_et"] = fmt_et(f["time"]) if f.get("time") else None
        if changed or True:
            V["prices_marked_et"] = fmt_et(now)
            save(os.path.join(dirp, "values.json"), V)
        # engine px
        ech = False
        for bt, e in eng.items():
            t = ALIAS.get(bt, bt)
            f = fresh.get(t)
            if not f or not f.get("price") or not e.get("px"):
                continue
            tolerance = 0.05 if t in FLOOR and f.get("source") in ("DexScreener", "Jupiter", "DefiLlama") else ENGINE_FIX_PCT
            if abs(e["px"] / f["price"] - 1) * 100 > tolerance:
                repairs.append(dict(ticker=bt, file="engine.json", old=e["px"], new=f["price"], why="engine price off the fresh quote"))
                e["px_before_audit"] = e["px"]
                e["px"] = f["price"]
                ech = True
        if ech:
            save(os.path.join(dirp, "engine.json"), EN, indent=None)
        # candles: add the latest session if Yahoo's bar list dropped it
        cdir = os.path.join(dirp, "candles")
        for t in stocks:
            f = fresh.get(t)
            if not f or not f.get("session"):
                continue
            cp = os.path.join(cdir, f"{t}.json")
            if not os.path.exists(cp):
                continue
            try:
                c = load(cp)
            except Exception:
                continue
            bars = c.get("bars") or []
            if not bars or bars[-1][0] >= f["session"]:
                continue
            yb = [b for b in f.get("bars") or [] if b[0] == f["session"]]
            if yb:
                nb = [yb[0][0]] + [round(x, 6) for x in yb[0][1:]]
            else:
                p = f["price"]
                nb = [f["session"], p, p, p, p, 0]
            repairs.append(dict(ticker=t, file=f"candles/{t}.json", old=bars[-1][0], new=nb[0], why="latest daily bar missing"))
            bars.append(nb)
            c["bars"] = bars
            save(cp, c, indent=None)

    coinbase_stale = audit_coinbase_holdings(book)

    # Engine-only holdings (for example PYR) are not in values.json. Repair their
    # current engine price too; historical candles remain the recorded Coinbase bars.
    if fix:
        ech = False
        for c in coinbase_stale:
            e = eng.get(c["ticker"])
            live = positive(c.get("alternative_price"))
            if e is not None and live:
                chosen = positive(c.get("book_price")) if c["fallback_used"] and not c["problems"] else live
                old_px = positive(e.get("px"))
                if old_px is None or abs(old_px / chosen - 1) > 0.0005:
                    e["px_before_audit"] = e.get("px")
                    e["px"] = chosen
                    repairs.append(dict(ticker=c["ticker"], file="engine.json", old=old_px, new=chosen,
                                        why="Coinbase stale or suspended; engine uses " + str(c.get("book_source") if c["fallback_used"] and not c["problems"] else c.get("alternative_source"))))
                    ech = True
        if ech:
            save(os.path.join(dirp, "engine.json"), EN, indent=None)

    # ---------------- audit ----------------
    for t in sorted(names):
        bt = "SPX6900" if t == "SPX" else t
        cls = names[t]
        v = (V.get("names") or {}).get(t) or {}
        f = fresh.get(t)
        stored = v.get("price")
        e = eng.get(bt) or {}
        row = dict(ticker=bt, cls=cls, stored_price=stored, stored_as_of=v.get("as_of"),
                   fresh_price=sig(f["price"]) if f else None,
                   fresh_time_et=fmt_et(f["time"]) if f and f.get("time") else None,
                   fresh_source=f["source"] if f else None,
                   engine_price=e.get("px"), fair_value=v.get("fair_value"), pct_vs_value=v.get("pct_vs_value"),
                   problems=[])
        if t in NO_FEED:
            row["note"] = "No public price feed for this basket; price not verified."
            rows.append(row)
            continue
        refs = references.get(t) or []
        if t in rejected:
            row["rejected_quote"] = rejected[t]
            row["problems"].extend(rejected[t]["problems"])
        row["problems"].extend(extreme_problems("stored price", stored, refs))
        row["problems"].extend(extreme_problems("engine price", e.get("px"), refs))
        if t in FLOOR:
            if t in dex_details:
                row["dex_quote"] = dex_details[t]
            if t in dex_warnings:
                row.setdefault("warnings", []).append(dex_warnings[t])
            if cls == "crypto" and (t not in CG or (f and f.get("source") in ("DexScreener", "Jupiter", "DefiLlama")) or (t in rejected and rejected[t].get("source") == "DexScreener")):
                # Use the current audit quote when an independent source confirmed a
                # genuine move; otherwise compare against independent book/chart marks.
                dex_refs = refs
                confirmed = bool(f and t in dex_warnings and "Confirmed by" in dex_warnings[t])
                if confirmed:
                    dex_refs = [("confirmed audit quote", f["price"])]
                for label, px in (("stored price", stored), ("engine price", e.get("px"))):
                    if not extreme_problems(label, px, refs):
                        row["problems"].extend(dex_reference_problems(label, px, dex_refs))
        if t in FLOOR:
            by = {i.get("label"): i.get("value") for i in (v.get("inputs") or []) if isinstance(i, dict)}
            cap = positive(num(by.get("Market cap")))
            supply = positive(num(by.get("Supply (market cap ÷ price)")))
            px = positive(stored)
            implied = cap / supply if cap and supply else None
            if implied and ((px and extreme(implied, px)) or extreme_problems("market cap", implied, refs)):
                expected = px if px and extreme(implied, px) else refs[0][1]
                row["problems"].append(
                    "extreme market cap mismatch: market cap " + f"{cap:,.0f} USD vs {supply * expected:,.0f} USD from supply and price")
        if not f:
            if t not in rejected:
                row["problems"].append("no fresh quote could be pulled")
        else:
            if stored is None:
                row["problems"].append("no stored price")
            else:
                d = (stored / f["price"] - 1) * 100
                row["diff_pct"] = round(d, 2)
                if abs(d) > OFF_PCT:
                    row["problems"].append(f"stored price is {d:+.1f}% off the fresh quote")
            if e.get("px") and f["price"]:
                de = (e["px"] / f["price"] - 1) * 100
                row["engine_diff_pct"] = round(de, 2)
                if abs(de) > OFF_PCT:
                    row["problems"].append(f"Charts/engine price is {de:+.1f}% off the fresh quote")
            # staleness
            if cls != "crypto":
                sd = parse_asof(v.get("as_of"))
                sess = dt.date.fromisoformat(f["session"]) if f.get("session") else None
                # a stored stock price must be from the latest session (the ~9 PM ET refresh kept showing the prior day close)
                if sd and sess and sd < sess:
                    # Foreign listings (e.g. .HK) carry the exchange's own session date, which can be one day
                    # ahead of the ET date on a US evening/Sunday night. Compare in the exchange's time zone:
                    # a stored ET timestamp on the same exchange-local day as the fresh quote is current.
                    tzname = (f or {}).get("tz") or "America/New_York"
                    same_session = False
                    try:
                        if tzname != "America/New_York":
                            parts = str(v.get("as_of") or "").replace(",", "").split()
                            if len(parts) >= 6 and parts[5] == "ET":
                                sdt = dt.datetime.strptime(" ".join(parts[:6]), "%b %d %Y %I:%M %p ET").replace(tzinfo=ET)
                                same_session = sdt.astimezone(ZoneInfo(tzname)).date() >= sess
                    except Exception:
                        same_session = False
                    if not same_session:
                        row["problems"].append(f"stored price is from {v.get('as_of')}, which is before the latest session {sess}")
                cp = os.path.join(dirp, "candles", f"{t}.json")
                if os.path.exists(cp) and sess:
                    try:
                        lb = load(cp)["bars"][-1][0]
                        row["chart_last_bar"] = lb
                        if dt.date.fromisoformat(lb) < prev_trading_day(sess):
                            row["problems"].append(f"chart candles end {lb}, more than 1 trading day old")
                    except Exception:
                        pass
                # second source for US stocks
                if t not in YSYM and cls != "crypto":
                    nq = nasdaq_quote(t)
                    if nq:
                        row["nasdaq_price"] = nq
                        if abs(nq / f["price"] - 1) * 100 > OFF_PCT:
                            row["problems"].append(f"Yahoo quote {f['price']} and Nasdaq quote {nq} disagree by more than 10%")
            else:
                if f.get("time") and (now - f["time"]).total_seconds() > 26 * 3600:
                    row["problems"].append(f"fresh crypto quote itself is older than a day ({fmt_et(f['time'])})")
        if row["problems"]:
            bad.append(dict(ticker=bt, problems=row["problems"], stored_price=stored, fresh_price=row["fresh_price"]))
        rows.append(row)

    apply_coinbase_audit(rows, bad, coinbase_stale)

    # US-listed stocks only: SK Hynix (Korea) closes on Korean time and would skew the label
    # Hong Kong listings (.HK) trade on Hong Kong time: on a US Sunday night their Monday session is already open
    stock_times = [fresh[t]["time"] for t in stocks if t in fresh and fresh[t].get("time") and t not in YSYM and not t.endswith(".HK")]
    latest_stock = max(stock_times) if stock_times else None
    label = prices_label(latest_stock, now)
    out = dict(
        about="Fresh-price audit for every scored/ranked name. Written by price_audit.py on every cockpit rebuild (3-hourly refresh). pass = every stored price is within 10% of a fresh quote and no more than 1 trading day old.",
        checked_et=fmt_et(now),
        checked_at_iso=now.isoformat(timespec="seconds"),
        status="fail" if bad else "pass",
        prices_as_of_label=label,
        stocks_as_of_et=fmt_et(latest_stock) if latest_stock else None,
        crypto_as_of_et=fmt_et(now),
        names_checked=len(rows),
        bad_count=len(bad),
        bad_names=bad,
        repairs=repairs,
        coinbase_stale_quotes=coinbase_stale,
        not_verified=[t for t in names if t in NO_FEED],
        names=rows,
    )
    save(os.path.join(dirp, "price_audit.json"), out)
    print(f"price_audit: {out['status'].upper()} | {len(rows)} names checked | bad {len(bad)} | repairs {len(repairs)} | {label}")
    for b in bad:
        print("  BAD", b["ticker"], "; ".join(b["problems"]))
    return 1 if bad else 0


def sig(v):
    if v is None: return None
    if v == 0: return 0.0
    if abs(v) >= 1: return round(v, 2)
    return float(f"{v:.4g}")


def parse_asof(s):
    if not s: return None
    try:
        parts = str(s).replace(",", "").split()
        return dt.datetime.strptime(" ".join(parts[:3]), "%b %d %Y").date()
    except Exception:
        return None


def stock_asof(t, f, cls):
    tm = f.get("time")
    if not tm:
        return fmt_et(now_et())
    sess = dt.date.fromisoformat(f["session"]) if f.get("session") else tm.date()
    # regular session finished? quote time at/after the close -> "close"
    if t in YSYM:
        return f"{sess.strftime('%b')} {sess.day}, {sess.year} close"
    close_dt = dt.datetime.combine(sess, dt.time(16, 0), ET)
    if tm >= close_dt - dt.timedelta(minutes=1):
        return f"{sess.strftime('%b')} {sess.day}, {sess.year} close"
    return fmt_et(tm)


def prices_label(latest_stock, now):
    if not latest_stock:
        return f"Prices as of {short_et(now)}"
    d = latest_stock.astimezone(ET)
    close_dt = dt.datetime.combine(d.date(), dt.time(16, 0), ET)
    if d >= close_dt - dt.timedelta(minutes=1):
        s = f"stock close {d.strftime('%b')} {d.day}, 4:00 PM ET"
    else:
        s = f"stocks {short_et(d)}"
    return f"Prices as of {s}; crypto {short_et(now)}"


if __name__ == "__main__":
    sys.exit(main())
