#!/usr/bin/env python3
"""threat.py - builds threat.json for the cockpit (index.html banner + threat.html chart).

Read-only on everything except threat.json and one small cache file. Places no orders, holds no keys.

Sources (all real, nothing invented):
  - tier history + 28 indicators + streak/confirmed : /workspace/conviction/calamity-watch/state/{calamity-state,last-macro}.json
  - what each tier calls for                         : /workspace/conviction/calamity-watch/PLAYBOOK.md (parsed)
  - portfolio NAV                                    : book.json totals.book_usd, read from every git commit of book.json
                                                       since the threat record started (cached by commit in state/threat-nav-cache.json)
  - owner deposits (removed from the portfolio line) : daily/nav-series.json external_flows
  - S&P 500 (^GSPC), QQQ, BTC-USD                    : Yahoo Finance chart API, 30-minute bars (1-hour if the record is older than ~55 days)
  - turnaround (offense) block                      : turnaround.py (FRED, Yahoo, DefiLlama via last-macro.json, Hyperliquid)
Threat history started Dec 9, 2026 and grows by itself: every refresh appends whatever calamity-state.json has recorded since.
"""
import json, os, re, subprocess, sys, time, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
CW = "/workspace/conviction/calamity-watch"
DEPLOY = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(DEPLOY, "threat.json")
NAV_CACHE = os.path.join(CW, "state", "threat-nav-cache.json")
TIERS = ["GREEN", "YELLOW", "ORANGE", "RED"]
RANK = {t: i for i, t in enumerate(TIERS)}
SHORT = {
    "hy_oas": "High-yield credit spread", "hy_oas_1m": "HY spread 1-month jump", "ig_oas": "Investment-grade spread",
    "vix": "VIX", "vix_term": "VIX term structure", "move": "MOVE (bond vol)",
    "curve_t10y3m": "Yield curve 10y-3m", "curve_t10y2y": "Yield curve 10y-2y", "bill_collapse": "T-bill panic cut",
    "us10y_spike": "10-year Treasury yield", "real10y": "10-year real yield (TIPS)",
    "sahm": "Sahm rule (jobs)", "claims": "Jobless claims", "spx": "S&P 500 vs 200-day", "ndx": "Nasdaq vs 200-day",
    "stlfsi": "St. Louis Fed stress", "nfci": "Chicago Fed conditions", "kre": "Regional banks (KRE)",
    "sofr_iorb": "Funding stress (SOFR-IORB)", "discount_window": "Fed discount window", "dxy": "US dollar spike",
    "oil": "Oil 3-month change", "btc_200w": "BTC vs 200-week avg", "btc_dd": "BTC drawdown from high",
    "peg_usdt": "USDT peg", "peg_usdc": "USDC peg", "supply_usdt": "USDT supply", "supply_usdc": "USDC supply",
}
# unit for the value column, so the page can print "-31.8%" instead of a bare number
UNIT = {"hy_oas": "%", "hy_oas_1m": " pts", "ig_oas": "%", "vix": "", "vix_term": "", "move": "", "curve_t10y3m": "%",
        "curve_t10y2y": "%", "bill_collapse": " pts", "us10y_spike": "%", "real10y": "%", "sahm": " pts", "claims": "%", "spx": "% down from high",
        "ndx": "% down from high", "stlfsi": "", "nfci": "", "kre": "% down", "sofr_iorb": " bp", "discount_window": " bn",
        "dxy": "%", "oil": "%", "btc_200w": "% vs 200W", "btc_dd": "% down from high", "peg_usdt": "% off $1",
        "peg_usdc": "% off $1", "supply_usdt": "% (30d)", "supply_usdc": "% (30d)"}

def jload(p, default=None):
    try:
        with open(p) as f: return json.load(f)
    except Exception:
        return default

def parse_ts(s):
    return datetime.fromisoformat(s).astimezone(ET)

def iso(dt):
    return dt.astimezone(ET).isoformat(timespec="minutes")

def strip_md(s):
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"[`]", "", s)
    s = re.sub(r"\[(.+?)\]\(.+?\)", r"\1", s)
    s = re.sub(r"(?<!\w)\*(\S[^*]*?)\*(?!\w)", r"\1", s)
    return s.strip()

def parse_playbook():
    """tier -> {name, trigger, actions:[{title, detail}]} straight from PLAYBOOK.md section 2."""
    try:
        txt = open(os.path.join(CW, "PLAYBOOK.md"), encoding="utf-8").read()
    except Exception:
        return {}
    sec = txt.split("## 2. The ladder", 1)[-1].split("\n## 3.", 1)[0]
    out = {}
    for block in re.split(r"\n### ", "\n" + sec)[1:]:
        head, _, body = block.partition("\n")
        m = re.match(r"([A-Z-]+):?\s*(?:\"([^\"]+)\")?", head.strip())
        if not m: continue
        tier = m.group(1)
        trig = re.search(r"\*\*Trigger:\*\*\s*(.+)", body)
        acts, cur = [], None
        for line in body.splitlines():
            n = re.match(r"^\d+\.\s+(.*)", line)
            if n:
                item = n.group(1)
                b = re.match(r"\*\*(.+?)\*\*\s*(.*)", item)
                title, detail = (b.group(1), b.group(2)) if b else (item, "")
                cur = {"title": strip_md(title).rstrip(":"), "detail": strip_md(detail)}
                acts.append(cur)
            elif line.startswith("**Action") and not acts:
                a = re.sub(r"^\*\*Actions?[^*]*\*\*:?\s*", "", line)
                if a.strip(): acts.append({"title": strip_md(a), "detail": ""})
        out[tier] = {"name": m.group(2) or "", "trigger": strip_md(trig.group(1)) if trig else "", "actions": acts}
    return out

# ---- portfolio NAV from git history of book.json -------------------------------------------------
def git(*a, cwd=DEPLOY, timeout=60):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True, timeout=timeout)

def nav_points(since_dt):
    cache = jload(NAV_CACHE, {}) or {}
    shas = git("log", "--since=" + since_dt.isoformat(), "--format=%H", "--", "book.json").stdout.split()
    changed = False
    for sha in shas:
        if sha in cache: continue
        r = git("show", sha + ":book.json", timeout=90)
        if r.returncode != 0: continue
        try:
            b = json.loads(r.stdout)
            cache[sha] = {"as_of": b["as_of"], "usd": round(float(b["totals"]["book_usd"]), 2)}
            changed = True
        except Exception:
            continue
    if changed:
        try:
            tmp = NAV_CACHE + ".tmp"
            json.dump(cache, open(tmp, "w")); os.replace(tmp, NAV_CACHE)
        except Exception:
            pass
    pts = {}
    for sha in shas:
        c = cache.get(sha)
        if c: pts[c["as_of"]] = c["usd"]
    live = jload(os.path.join(DEPLOY, "book.json"), {}) or {}
    try: pts[live["as_of"]] = round(float(live["totals"]["book_usd"]), 2)
    except Exception: pass
    out = []
    for k, v in pts.items():
        try: dt = datetime.fromisoformat(k.replace("Z", "+00:00")).astimezone(ET)
        except Exception: continue
        if dt >= since_dt: out.append((dt, v))
    out.sort()
    return out

def flows_since(day0):
    n = jload(os.path.join(DEPLOY, "daily", "nav-series.json"), {}) or {}
    return [f for f in n.get("external_flows", []) if f.get("day", "") >= day0]

# ---- market prices ---------------------------------------------------------------------------
def yahoo(sym, t0, t1, interval):
    q = urllib.parse.urlencode({"period1": int(t0.timestamp()), "period2": int(t1.timestamp()), "interval": interval, "includePrePost": "false"})
    url = "https://query1.finance.yahoo.com/v8/finance/chart/" + urllib.parse.quote(sym) + "?" + q
    last = None
    for _ in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            d = json.load(urllib.request.urlopen(req, timeout=25))
            r = d["chart"]["result"][0]
            ts, cl = r["timestamp"], r["indicators"]["quote"][0]["close"]
            step = 1800 if interval == "30m" else 3600
            out = []
            for t, c in zip(ts, cl):
                if c is None: continue
                end = datetime.fromtimestamp(t + step, ET)
                if sym != "BTC-USD" and end.hour * 60 + end.minute > 16 * 60 and end.date() == datetime.fromtimestamp(t, ET).date():
                    end = end.replace(hour=16, minute=0)   # last stock bar closes at 4:00 PM
                now = datetime.now(ET)
                if end > now: end = now                     # the bar in progress: price is "as of now"
                out.append([iso(end), round(float(c), 2)])
            return out
        except Exception as e:
            last = e; time.sleep(2)
    print("threat.py: price fetch failed for", sym, last, file=sys.stderr)
    return None

def trim(series, first_dt):
    """Keep one lead-in point before the record starts (the baseline), drop dupes, keep order."""
    seen, out = {}, []
    for p in series:
        seen[p[0] if isinstance(p, list) else p["ts"]] = p
    items = sorted(seen.values(), key=lambda p: parse_ts(p[0] if isinstance(p, list) else p["ts"]))
    before = [p for p in items if parse_ts(p[0] if isinstance(p, list) else p["ts"]) < first_dt]
    after = [p for p in items if parse_ts(p[0] if isinstance(p, list) else p["ts"]) >= first_dt]
    return (before[-1:] if before else []) + after

def main():
    st = jload(os.path.join(CW, "state", "calamity-state.json"), {}) or {}
    mac = jload(os.path.join(CW, "state", "last-macro.json"), {}) or {}
    hist = st.get("history") or []
    if not hist or not mac:
        print("threat.py: calamity state missing; leaving threat.json untouched"); return 1
    now = datetime.now(ET)
    tier = mac.get("tier") or hist[-1]["tier"]
    al = mac.get("alert") or {}
    inds = mac.get("indicators") or []
    for i in inds:
        i["short"] = SHORT.get(i["key"], i["name"]); i["unit"] = UNIT.get(i["key"], "")
    drivers = sorted([i for i in inds if i["rating"] in ("RED", "ORANGE", "YELLOW")], key=lambda i: -RANK[i["rating"]])
    groups = {t: [i["key"] for i in inds if i["rating"] == t] for t in ("RED", "ORANGE", "YELLOW", "GREEN")}
    # tier history: every recorded point, in order
    tier_pts = [{"ts": h["ts"], "tier": h["tier"]} for h in hist]
    first_dt = parse_ts(hist[0]["ts"])
    last_orange = [h for h in hist if RANK.get(h["tier"], 0) >= 2]
    episodes, prev = 0, False
    for h in hist:
        hot = RANK.get(h["tier"], 0) >= 2
        if hot and not prev: episodes += 1
        prev = hot
    # market lines
    t0 = first_dt - timedelta(days=4)  # a few days of lead-in so the baseline always has a prior close
    interval = "30m" if (now - t0).days < 55 else "1h"
    prices = {k: yahoo(sym, t0, now + timedelta(hours=1), interval) for k, sym in (("spx", "^GSPC"), ("qqq", "QQQ"), ("btc", "BTC-USD"))}
    old = jload(OUT, {}) or {}
    for k in prices:  # a failed fetch keeps the last good series rather than blanking the chart
        if prices[k] is None: prices[k] = (old.get("series") or {}).get(k) or []
    # portfolio
    nav = nav_points(t0)
    flows = flows_since(first_dt.strftime("%Y-%m-%d"))
    nav_out = []
    for dt, usd in nav:
        dep = sum(float(f.get("amount_usd") or 0) for f in flows if f["day"] < dt.strftime("%Y-%m-%d") or (f["day"] == dt.strftime("%Y-%m-%d")))
        nav_out.append({"ts": iso(dt), "usd": usd, "usd_adj": round(usd - dep, 2)})
    pb = parse_playbook()
    try:   # offense side: 7 live turnaround signals (turnaround.py); never allowed to break the threat build
        import turnaround
        ta = turnaround.build(old.get("turnaround"))
    except Exception as e:
        print("threat.py: turnaround failed:", e, file=sys.stderr)
        ta = old.get("turnaround")
    out = {
        "generated_et": iso(now),
        "updated_et": mac.get("generated_et") or st.get("updated"),
        "record_started_et": hist[0]["ts"],
        "points_recorded": len(hist),
        "history_note": "Threat-level history began Dec 9, 2026. It grows by itself: every refresh adds whatever the gauge has recorded since.",
        "tier": tier,
        "why": mac.get("why", ""),
        "counts": mac.get("counts", {}),
        "confirmed": bool(al.get("confirmed")),
        "streak_days": al.get("days_at_or_above_tier"),
        "consecutive_green_days": al.get("consecutive_green_days"),
        "previous_tier": al.get("previous_tier"),
        "tier_worsened": bool(al.get("tier_worsened")),
        "confirm_rule": "A tier counts once it has held on 2 separate days. A systemic RED may act intraday.",
        "orange_or_worse": {"episodes": episodes, "last_ts": last_orange[-1]["ts"] if last_orange else None,
                            "points": len(last_orange)},
        "drivers": [{"key": i["key"], "short": i["short"], "rating": i["rating"], "value": i["value"], "unit": i["unit"], "note": i.get("note", "")} for i in drivers],
        "groups": groups,
        "indicators": [{k: i.get(k) for k in ("key", "short", "name", "category", "value", "unit", "rating", "note", "thresholds", "as_of", "systemic")} for i in inds],
        "turnaround": ta,
        "playbook": {"source": "calamity-watch/PLAYBOOK.md", "tiers": pb,
                     "tao_at_orange": "TAO is a conviction seat: it is held at ORANGE and cut only on a thesis break, its own exit label, or at RED."},
        "series": {"tier": tier_pts, "nav": trim(nav_out, first_dt), "spx": trim(prices["spx"], first_dt), "qqq": trim(prices["qqq"], first_dt), "btc": trim(prices["btc"], first_dt)},
        "series_meta": {"interval": interval, "portfolio_deposits_removed": [f for f in flows],
                        "portfolio_note": "Book value from each 3-hourly refresh, with owner deposits since the record began taken out.",
                        "sources": {"tier": "calamity-state.json", "portfolio": "book.json history", "spx": "Yahoo ^GSPC", "qqq": "Yahoo QQQ", "btc": "Yahoo BTC-USD"}},
    }
    tmp = OUT + ".tmp"
    with open(tmp, "w") as f: json.dump(out, f, separators=(",", ":"))
    os.replace(tmp, OUT)
    print("threat.json:", tier, "confirmed" if out["confirmed"] else "unconfirmed", "| tier pts", len(tier_pts), "| nav", len(out["series"]["nav"]),
          "| spx", len(out["series"]["spx"]), "qqq", len(out["series"]["qqq"]), "btc", len(out["series"]["btc"]))
    return 0

if __name__ == "__main__":
    sys.exit(main())
