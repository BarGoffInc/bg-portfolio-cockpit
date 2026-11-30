#!/usr/bin/env python3
"""Build the accountability scorecard from dated snapshots.

    python3 scorecard.py [--dir DIR] [--offline]

For each weekly (or baseline) snapshot, measures equal-weight forward returns at
1w, 4w, 13w, 26w and 52w. Prices come first from later snapshots, then from
public Yahoo / Nasdaq (stocks) or Coinbase / CoinGecko (crypto). Windows that
have not yet elapsed are reported as 'not enough time elapsed yet'. Numbers are
never invented: a missing price is a missing price.

Official measurement uses weekly/baseline snapshots only. Daily snapshots are
used as price observations.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DIR = os.path.dirname(HERE)

WINDOWS = [
    ("1w", 7, "1 week"),
    ("4w", 28, "4 weeks"),
    ("13w", 91, "13 weeks"),
    ("26w", 182, "26 weeks"),
    ("52w", 364, "52 weeks"),
]

# Only fetch public prices for identifiers we are sure about. Ambiguous tickers
# (LIT, meme coins, subnet baskets) are measured only from later snapshots.
COINBASE_PRODUCT = {
    "BTC": "BTC-USD", "ETH": "ETH-USD", "SOL": "SOL-USD", "XRP": "XRP-USD",
    "LINK": "LINK-USD", "UNI": "UNI-USD", "NEAR": "NEAR-USD", "SEI": "SEI-USD",
    "SUI": "SUI-USD", "RENDER": "RENDER-USD", "FET": "FET-USD", "AKT": "AKT-USD",
    "ZEC": "ZEC-USD", "TAO": "TAO-USD", "ENA": "ENA-USD", "JUP": "JUP-USD",
    "MORPHO": "MORPHO-USD", "HYPE": "HYPE-USD", "VVV": "VVV-USD",
    "CAKE": "CAKE-USD", "VIRTUAL": "VIRTUAL-USD", "SPX": "SPX-USD",
    "SPX6900": "SPX-USD", "PUMP": "PUMP-USD",
}
COINGECKO_ID = {
    "BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple",
    "LINK": "chainlink", "UNI": "uniswap", "NEAR": "near", "SEI": "sei-network",
    "SUI": "sui", "RENDER": "render-token", "FET": "fetch-ai", "AKT": "akash-network",
    "ZEC": "zcash", "TAO": "bittensor", "ENA": "ethena", "JUP": "jupiter-exchange-solana",
    "MORPHO": "morpho", "HYPE": "hyperliquid", "VVV": "venice-token",
    "CAKE": "pancakeswap-token", "VIRTUAL": "virtual-protocol",
    "SPX": "spx6900", "SPX6900": "spx6900", "PUMP": "pump-fun",
}

UA = {"User-Agent": "Mozilla/5.0 BG-Accountability/1.0"}


def fmt_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {d.year} {h}:{d.strftime('%M')} {d.strftime('%p')} ET"


def fmt_day(s):
    d = date.fromisoformat(s)
    return f"{d.strftime('%b')} {d.day}, {d.year}"


def atomic_write(path, obj):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, path)


def http_json(url, timeout=12):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def rank_bucket(rank):
    if rank is None:
        return "unranked", "Not in the Top 25"
    if rank <= 5:
        return "1-5", "Ranks 1 to 5"
    if rank <= 10:
        return "6-10", "Ranks 6 to 10"
    if rank <= 25:
        return "11-25", "Ranks 11 to 25"
    return "unranked", "Not in the Top 25"


def score_bucket(score):
    if score is None:
        return "no-score", "No quality score"
    s = float(score)
    if s >= 70:
        return "70+", "Score 70 and up"
    if s >= 60:
        return "60-69", "Score 60 to 69"
    return "under-60", "Score under 60"


def fv_bucket(pct_vs):
    if pct_vs is None:
        return "no-fv", "No fair value"
    # pct_vs is (price/fv - 1)*100; negative means trading below fair value.
    if pct_vs <= -20:
        return "cheap-20", "20% or more below fair value"
    if pct_vs < 20:
        return "near", "Within 20% of fair value"
    return "rich-20", "20% or more above fair value"


def status_bucket(st, buy_now):
    if buy_now or st == "buy":
        return "buy", "Buy now (confirmed weekly Max Buy)"
    return "wait", "Waiting for weekly Max Buy"


# ---------- price cache & public fetches ----------

class Prices:
    def __init__(self, cache_path, offline=False):
        self.cache_path = cache_path
        self.offline = offline
        self.cache = {"about": "Public close cache for the accountability scorecard. Never a substitute for a missing number: only observed closes are stored.", "closes": {}}
        if os.path.exists(cache_path):
            try:
                with open(cache_path) as fh:
                    self.cache = json.load(fh)
                self.cache.setdefault("closes", {})
            except Exception:
                pass
        self._dirty = False

    def save(self):
        if self._dirty:
            self.cache["updated_et"] = fmt_et(datetime.now(ET))
            atomic_write(self.cache_path, self.cache)

    def _get(self, key, day):
        return (self.cache["closes"].get(key) or {}).get(day)

    def _put(self, key, day, px, source):
        if px is None:
            return
        self.cache["closes"].setdefault(key, {})
        self.cache["closes"][key][day] = {"price": float(px), "source": source}
        self._dirty = True

    def observe_snapshot(self, snap):
        day = snap["date"]
        for t, n in (snap.get("names") or {}).items():
            if n.get("price") not in (None, ""):
                self._put(t, day, n["price"], f"snapshot {day}")
        for t, b in (snap.get("benchmarks") or {}).items():
            if b and b.get("price") not in (None, ""):
                self._put(t, day, b["price"], b.get("source") or f"snapshot {day}")

    def close_on_or_after(self, ticker, target, cls, allow_public=True):
        """Return (day, price, source) for the close on target, or the next one within 5 days."""
        for i in range(0, 6):
            day = (date.fromisoformat(target) + timedelta(days=i)).isoformat()
            hit = self._get(ticker, day)
            if hit and hit.get("price") not in (None, ""):
                return day, float(hit["price"]), hit.get("source")
        if not allow_public or self.offline:
            return None, None, None
        fetched = self._fetch_range(ticker, target, cls)
        for i in range(0, 6):
            day = (date.fromisoformat(target) + timedelta(days=i)).isoformat()
            hit = self._get(ticker, day)
            if hit and hit.get("price") not in (None, ""):
                return day, float(hit["price"]), hit.get("source")
        return None, None, fetched and "fetched-none" or None

    def _fetch_range(self, ticker, target, cls):
        start = date.fromisoformat(target)
        end = start + timedelta(days=8)
        is_crypto = (cls == "crypto") or ticker in COINBASE_PRODUCT or ticker in ("BTC", "ETH")
        if ticker == "SPY":
            is_crypto = False
        if is_crypto:
            if self._coinbase(ticker, start, end):
                return True
            return self._coingecko(ticker, start, end)
        if self._yahoo(ticker, start, end):
            return True
        return self._nasdaq(ticker, start, end)

    def _yahoo(self, ticker, start, end):
        p1 = int(datetime(start.year, start.month, start.day, tzinfo=timezone.utc).timestamp())
        p2 = int(datetime(end.year, end.month, end.day, 23, 59, tzinfo=timezone.utc).timestamp())
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?interval=1d&period1={p1}&period2={p2}"
        try:
            d = http_json(url)
            res = ((d.get("chart") or {}).get("result") or [None])[0]
            if not res:
                return False
            ts = res.get("timestamp") or []
            closes = (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close") or [])
            ok = False
            for t, c in zip(ts, closes):
                if c in (None, ""):
                    continue
                day = datetime.fromtimestamp(int(t), tz=ET).date().isoformat()
                self._put(ticker, day, float(c), f"Yahoo {ticker}")
                ok = True
            return ok
        except Exception:
            return False

    def _nasdaq(self, ticker, start, end):
        # Historical chart: fromdate/todate inclusive. Nasdaq often wants a browser UA + json header.
        url = (
            f"https://api.nasdaq.com/api/quote/{ticker}/historical"
            f"?assetclass=stocks&fromdate={start.isoformat()}&todate={end.isoformat()}&limit=20"
        )
        try:
            req = urllib.request.Request(url, headers={
                **UA,
                "Accept": "application/json,text/plain,*/*",
                "Origin": "https://www.nasdaq.com",
                "Referer": f"https://www.nasdaq.com/market-activity/stocks/{ticker.lower()}/historical",
            })
            with urllib.request.urlopen(req, timeout=12) as r:
                d = json.loads(r.read().decode())
            rows = (((d.get("data") or {}).get("tradesTable") or {}).get("rows") or [])
            ok = False
            for row in rows:
                ds = (row.get("date") or "").strip()
                cl = row.get("close") or row.get("Close")
                if not ds or cl in (None, ""):
                    continue
                try:
                    day = datetime.strptime(ds, "%m/%d/%Y").date().isoformat()
                except Exception:
                    try:
                        day = date.fromisoformat(ds).isoformat()
                    except Exception:
                        continue
                try:
                    px = float(str(cl).replace("$", "").replace(",", ""))
                except Exception:
                    continue
                self._put(ticker, day, px, f"Nasdaq {ticker}")
                ok = True
            return ok
        except Exception:
            return False

    def _coinbase(self, ticker, start, end):
        product = COINBASE_PRODUCT.get(ticker)
        if not product:
            return False
        url = (
            f"https://api.exchange.coinbase.com/products/{product}/candles"
            f"?granularity=86400&start={start.isoformat()}T00:00:00Z&end={end.isoformat()}T23:59:59Z"
        )
        try:
            rows = http_json(url)
            if not isinstance(rows, list):
                return False
            ok = False
            for row in rows:
                # [time, low, high, open, close, volume]
                if not row or len(row) < 5:
                    continue
                day = datetime.fromtimestamp(int(row[0]), tz=timezone.utc).date().isoformat()
                self._put(ticker, day, float(row[4]), f"Coinbase {product}")
                ok = True
            return ok
        except Exception:
            return False

    def _coingecko(self, ticker, start, end):
        cid = COINGECKO_ID.get(ticker)
        if not cid:
            return False
        p1 = int(datetime(start.year, start.month, start.day, tzinfo=timezone.utc).timestamp())
        p2 = int(datetime(end.year, end.month, end.day, 23, 59, tzinfo=timezone.utc).timestamp()) + 86400
        url = f"https://api.coingecko.com/api/v3/coins/{cid}/market_chart/range?vs_currency=usd&from={p1}&to={p2}"
        try:
            d = http_json(url)
            pts = d.get("prices") or []
            by_day = {}
            for ts_ms, px in pts:
                day = datetime.fromtimestamp(int(ts_ms) / 1000.0, tz=timezone.utc).date().isoformat()
                by_day[day] = float(px)  # last print that day
            if not by_day:
                return False
            for day, px in by_day.items():
                self._put(ticker, day, px, f"CoinGecko {cid}")
            return True
        except Exception:
            return False


def load_snapshots(d):
    snap_dir = os.path.join(d, "accountability", "snapshots")
    out = []
    if not os.path.isdir(snap_dir):
        return out
    for name in sorted(os.listdir(snap_dir)):
        if not (name.endswith(".json") and name[0:4].isdigit()):
            continue
        path = os.path.join(snap_dir, name)
        try:
            with open(path) as fh:
                s = json.load(fh)
        except Exception:
            continue
        if s.get("date"):
            out.append(s)
    out.sort(key=lambda s: s["date"])
    return out


def ret(start, end):
    if start in (None, "") or end in (None, "") or float(start) == 0:
        return None
    return float(end) / float(start) - 1.0


def mean(xs):
    xs = [x for x in xs if x is not None]
    if not xs:
        return None
    return sum(xs) / len(xs)


def summarize(rows, spy_by_snap, btc_by_snap):
    """rows: list of {snap, ret, vs_spy, vs_btc} with ret possibly None."""
    measured = [r for r in rows if r.get("ret") is not None]
    n = len(rows)
    m = len(measured)
    if m == 0:
        return {
            "n": n, "n_measured": 0, "missing": n,
            "hit_rate": None, "avg_return": None, "vs_spy": None, "vs_btc": None,
        }
    hits = sum(1 for r in measured if r["ret"] > 0)
    vs_spy = [r["vs_spy"] for r in measured if r.get("vs_spy") is not None]
    vs_btc = [r["vs_btc"] for r in measured if r.get("vs_btc") is not None]
    return {
        "n": n,
        "n_measured": m,
        "missing": n - m,
        "hit_rate": round(hits / m, 4),
        "avg_return": round(mean([r["ret"] for r in measured]), 6),
        "vs_spy": round(mean(vs_spy), 6) if vs_spy else None,
        "vs_btc": round(mean(vs_btc), 6) if vs_btc else None,
    }


def build(d=DEFAULT_DIR, now=None, offline=False):
    now = now or datetime.now(ET)
    today = now.date()
    snaps = load_snapshots(d)
    cache = Prices(os.path.join(d, "accountability", "price-cache.json"), offline=offline)
    for s in snaps:
        cache.observe_snapshot(s)

    starters = [s for s in snaps if s.get("kind") == "weekly" or s.get("baseline")]
    # A daily file that is also the only snapshot on a date still shouldn't drive
    # official weekly measurement, except the baseline (first snapshot).
    if not starters and snaps:
        # Nothing weekly yet: still report windows as unmatured from the earliest snap,
        # but do not invent results.
        starters = [snaps[0]]
        starters[0] = dict(starters[0], baseline=True)

    baseline = next((s["date"] for s in starters if s.get("baseline")), None)
    if not baseline and starters:
        baseline = starters[0]["date"]

    results = {}
    for key, days, label in WINDOWS:
        matures = []
        pending = []
        for s in starters:
            target = date.fromisoformat(s["date"]) + timedelta(days=days)
            if today < target:
                pending.append({"snapshot": s["date"], "matures_on": target.isoformat()})
            else:
                matures.append((s, target.isoformat()))
        first_mature_on = None
        if starters:
            first_mature_on = (date.fromisoformat(starters[0]["date"]) + timedelta(days=days)).isoformat()
        if not matures:
            results[key] = {
                "status": "not_enough_time",
                "label": label,
                "days": days,
                "matures_on": first_mature_on,
                "message": (
                    f"Not enough time has elapsed yet. The first {label} check is on "
                    f"{fmt_day(first_mature_on) if first_mature_on else 'the first snapshot plus {label}'}."
                ),
                "n_snapshots_measured": 0,
                "n_snapshots_pending": len(pending),
                "groups": None,
                "benchmarks": None,
            }
            continue

        # Compute per-name and benchmark returns for each matured snapshot, then
        # pool them (equal weight across names, then across snapshots by pooling names).
        spy_rets, btc_rets = [], []
        grouped = {
            "rank": {},
            "status": {},
            "score": {},
            "fair_value": {},
        }
        labels = {}
        coverage = {"names": 0, "measured": 0, "missing_start": 0, "missing_end": 0}

        def add(kind, bucket, label_s, row):
            labels[(kind, bucket)] = label_s
            grouped[kind].setdefault(bucket, []).append(row)

        for s, target in matures:
            names = s.get("names") or {}
            spy0 = ((s.get("benchmarks") or {}).get("SPY") or {}).get("price")
            btc0 = ((s.get("benchmarks") or {}).get("BTC") or {}).get("price")
            _, spy1, spy_src = cache.close_on_or_after("SPY", target, "stock")
            _, btc1, btc_src = cache.close_on_or_after("BTC", target, "crypto")
            spy_r = ret(spy0, spy1)
            btc_r = ret(btc0, btc1)
            if spy_r is not None:
                spy_rets.append(spy_r)
            if btc_r is not None:
                btc_rets.append(btc_r)

            for t, n in names.items():
                start_px = n.get("price")
                coverage["names"] += 1
                if start_px in (None, ""):
                    coverage["missing_start"] += 1
                    row = {"snap": s["date"], "t": t, "ret": None, "vs_spy": None, "vs_btc": None}
                else:
                    _, end_px, src = cache.close_on_or_after(t, target, n.get("cls"))
                    if end_px is None:
                        coverage["missing_end"] += 1
                        row = {"snap": s["date"], "t": t, "ret": None, "vs_spy": None, "vs_btc": None}
                    else:
                        r = ret(start_px, end_px)
                        coverage["measured"] += 1
                        row = {
                            "snap": s["date"], "t": t, "ret": r,
                            "vs_spy": (r - spy_r) if (r is not None and spy_r is not None) else None,
                            "vs_btc": (r - btc_r) if (r is not None and btc_r is not None) else None,
                            "end_source": src,
                        }
                rb, rl = rank_bucket(n.get("rank"))
                sb, sl = status_bucket(n.get("status"), n.get("buy_now"))
                qb, ql = score_bucket(n.get("score"))
                fb, fl = fv_bucket(n.get("pct_vs_fair_value"))
                add("rank", rb, rl, row)
                add("status", sb, sl, row)
                add("score", qb, ql, row)
                add("fair_value", fb, fl, row)

        def pack(kind, order):
            out = []
            for bucket, label_s in order:
                rows = grouped[kind].get(bucket) or []
                if not rows and bucket not in grouped[kind]:
                    # still show the bucket so the page stays stable, with n=0
                    rec = {"bucket": bucket, "label": label_s, "n": 0, "n_measured": 0,
                           "missing": 0, "hit_rate": None, "avg_return": None,
                           "vs_spy": None, "vs_btc": None}
                else:
                    rec = summarize(rows, spy_rets, btc_rets)
                    rec["bucket"] = bucket
                    rec["label"] = labels.get((kind, bucket), label_s)
                out.append(rec)
            return out

        results[key] = {
            "status": "ready" if coverage["measured"] else "no_prices",
            "label": label,
            "days": days,
            "matures_on": first_mature_on,
            "message": (
                None if coverage["measured"]
                else "The calendar window has elapsed, but no end-of-window prices were available yet. Nothing was invented."
            ),
            "n_snapshots_measured": len(matures),
            "n_snapshots_pending": len(pending),
            "coverage": coverage,
            "benchmarks": {
                "SPY": {"avg_return": round(mean(spy_rets), 6) if spy_rets else None, "n": len(spy_rets)},
                "BTC": {"avg_return": round(mean(btc_rets), 6) if btc_rets else None, "n": len(btc_rets)},
            },
            "groups": {
                "rank": pack("rank", [
                    ("1-5", "Ranks 1 to 5"),
                    ("6-10", "Ranks 6 to 10"),
                    ("11-25", "Ranks 11 to 25"),
                    ("unranked", "Not in the Top 25"),
                ]),
                "status": pack("status", [
                    ("buy", "Buy now (confirmed weekly Max Buy)"),
                    ("wait", "Waiting for weekly Max Buy"),
                ]),
                "score": pack("score", [
                    ("70+", "Score 70 and up"),
                    ("60-69", "Score 60 to 69"),
                    ("under-60", "Score under 60"),
                    ("no-score", "No quality score"),
                ]),
                "fair_value": pack("fair_value", [
                    ("cheap-20", "20% or more below fair value"),
                    ("near", "Within 20% of fair value"),
                    ("rich-20", "20% or more above fair value"),
                    ("no-fv", "No fair value"),
                ]),
            },
        }

    try:
        cache.save()
    except Exception:
        pass

    weekly_dates = [s["date"] for s in starters]
    out = {
        "about": (
            "Accountability scorecard for the Charts Top 25 'should make us money if we buy now' "
            "ranking, Conviction quality scores, and fair-value calls. Equal-weight forward price "
            "returns, not the portfolio's actual P&L. Windows that have not elapsed are left blank. "
            "Numbers are never invented."
        ),
        "updated_et": fmt_et(now),
        "baseline_date": baseline,
        "as_of_et": fmt_et(now),
        "n_snapshots": len(snaps),
        "n_weekly_snapshots": len(starters),
        "snapshot_dates": [s["date"] for s in snaps],
        "weekly_snapshot_dates": weekly_dates,
        "notes": [
            "A weekly snapshot is the official starting point. Daily snapshots, when present, are used as price observations only.",
            "Return is the equal-weighted change in price from the snapshot to the end of the window. This is not the book P&L and does not include options, perps, dividends, or sizing.",
            "A name is a hit if its price is higher at the end of the window than it was at the snapshot.",
            "Versus SPY and versus BTC is the name's return minus that benchmark's return over the same window.",
            "If a price is missing, that name is left out of the average and the miss is counted. Nothing is filled in by guesswork.",
            "Names without a confirmed weekly Max Buy were waiting, not buys, even if they sat high in the ranking.",
        ],
        "windows": {
            k: {
                "days": days,
                "label": label,
                "matures_on": results[k].get("matures_on"),
                "status": results[k]["status"],
                "message": results[k].get("message"),
            }
            for k, days, label in WINDOWS
        },
        "results": results,
    }
    dest = os.path.join(d, "accountability", "scorecard.json")
    atomic_write(dest, out)
    out["_path"] = dest
    return out


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    d = argv[argv.index("--dir") + 1] if "--dir" in argv else DEFAULT_DIR
    offline = "--offline" in argv
    out = build(d=d, offline=offline)
    pending = [k for k, v in out["windows"].items() if v["status"] == "not_enough_time"]
    ready = [k for k, v in out["windows"].items() if v["status"] == "ready"]
    print(
        f"accountability scorecard: baseline {out.get('baseline_date')}, "
        f"{out.get('n_weekly_snapshots')} weekly snapshot(s), "
        f"ready={ready or 'none'}, waiting={pending or 'none'}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
