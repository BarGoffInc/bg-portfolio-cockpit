#!/usr/bin/env python3
"""Append-only dated accountability snapshot of ranks, scores, fair values, and prices.

    python3 snapshot.py [--dir DIR] [--date YYYY-MM-DD] [--kind weekly|daily] [--baseline]

Writes:
  accountability/snapshots/YYYY-MM-DD.json
  accountability/snapshots/index.json

Rules:
  - Never rewrite a different date's file.
  - Weekly is the primary snapshot for a date and may replace a same-day daily file.
  - Daily is lightweight: it is skipped when a weekly snapshot for that date already exists.
    A same-day daily re-run may replace an existing daily file (idempotent EOD).
  - Reads only JSON already in the cockpit folder (no secrets). Benchmark prices for
    SPY (Yahoo, fail-soft) and BTC (engine.json) are recorded when available.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DIR = os.path.dirname(HERE)


def load(d, name):
    path = os.path.join(d, name)
    try:
        with open(path) as f:
            return json.load(f)
    except Exception:
        return None


def atomic_write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as fh:
        json.dump(obj, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, path)


def fmt_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {d.year} {h}:{d.strftime('%M')} {d.strftime('%p')} ET"


def pct_vs_fv(px, fv):
    """Price vs fair value in percent. Positive means the price is above fair value."""
    if px in (None, "") or fv in (None, "") or not fv:
        return None
    return round((float(px) / float(fv) - 1.0) * 100.0, 2)


def discount_pct(px, fv):
    """How far price sits under fair value, in percent. Positive means a discount."""
    if px in (None, "") or fv in (None, "") or not fv:
        return None
    return round((1.0 - float(px) / float(fv)) * 100.0, 2)


def last_engine_close(engine_data_dir, ticker):
    path = os.path.join(engine_data_dir, f"{ticker}.json")
    try:
        with open(path) as fh:
            d = json.load(fh)
        rows = d.get("rows") or []
        if not rows:
            return None, None
        row = rows[-1]
        ts, close = row[0], row[4]
        day = datetime.fromtimestamp(int(ts), tz=ET).date().isoformat()
        return float(close), f"engine/data/{ticker}.json last close {day} (may be stale)"
    except Exception:
        return None, None


def yahoo_last(ticker, timeout=8):
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{ticker}?interval=1d&range=5d"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 BG-Accountability/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            d = json.loads(r.read().decode())
        res = (d.get("chart") or {}).get("result") or []
        if not res:
            return None, None
        meta = res[0].get("meta") or {}
        px = meta.get("regularMarketPrice") or meta.get("previousClose")
        ts = meta.get("regularMarketTime")
        day = datetime.fromtimestamp(int(ts), tz=ET).date().isoformat() if ts else None
        if px in (None, ""):
            return None, None
        return float(px), f"Yahoo {ticker} last {day or 'trade'}"
    except Exception:
        return None, None


# A recorded price more than this many times away from an independent close of the
# same asset is a wrong-asset or bad-feed price, not a market move. Real one-day
# moves in this universe have stayed under 2x.
PRICE_MISMATCH_FACTOR = 5.0


def reference_close(d, ticker, day):
    """Independent close for ticker on `day` (or the last close before it).

    Uses the engine's own daily history (engine/data_live/<ticker>.json, next to the
    cockpit folder), which is keyed by the asset the desk tracks. Returns (price, day, source)
    or (None, None, None) when there is no history.
    """
    path = os.path.join(os.path.dirname(os.path.abspath(d)), "engine", "data_live", f"{ticker}.json")
    try:
        with open(path) as fh:
            data = json.load(fh)
    except Exception:
        return None, None, None
    best = None
    for row in data.get("rows") or []:
        try:
            rday = datetime.fromtimestamp(int(row[0]), tz=ET).date().isoformat()
            close = float(row[4])
        except Exception:
            continue
        if rday <= day and close > 0 and (best is None or rday >= best[1]):
            best = (close, rday)
    if not best:
        return None, None, None
    src = (data.get("meta") or {}).get("src") or "engine/data_live"
    return best[0], best[1], f"engine/data_live/{ticker}.json close {best[1]} ({src})"


def checked_price(d, ticker, px, day):
    """Return (price, correction_note). Replaces px only when an independent close
    for the same asset shows px is off by more than PRICE_MISMATCH_FACTOR.
    Seen in Dec 2026: JUP from a zero-volume Coinbase feed ($0.002269 vs ~$0.20),
    NU priced as the NuCypher token instead of Nu Holdings ($0.1656 vs $12.62),
    META priced as the Coinbase META token instead of Meta Platforms ($2.121 vs $712.46),
    and STONK at $590.77 instead of ~$0.059."""
    if px in (None, ""):
        return px, None
    try:
        pxf = float(px)
    except Exception:
        return px, None
    ref, ref_day, src = reference_close(d, ticker, day)
    if not ref or pxf <= 0:
        return px, None
    # Only trust a reference close that is recent relative to the snapshot.
    try:
        gap = (datetime.fromisoformat(day).date() - datetime.fromisoformat(ref_day).date()).days
    except Exception:
        gap = 0
    if gap > 5:
        return px, None
    ratio = pxf / ref
    if ratio > PRICE_MISMATCH_FACTOR or ratio < 1.0 / PRICE_MISMATCH_FACTOR:
        note = (
            f"Recorded price {pxf} disagreed with {src} ({ref}) by {ratio:.4g}x; "
            f"replaced with that close as a wrong-asset or bad-feed price."
        )
        return ref, note
    return px, None


def board_cls(board, engine_names, t):
    if t in board and board[t].get("cls"):
        return board[t].get("cls")
    en = engine_names.get(t) or {}
    return en.get("cls")


def build(d=DEFAULT_DIR, now=None, kind="weekly", baseline=False, date=None):
    now = now or datetime.now(ET)
    day = date or now.date().isoformat()
    datetime.fromisoformat(day)  # validate
    if kind not in ("weekly", "daily"):
        raise ValueError("kind must be weekly or daily")

    snap_dir = os.path.join(d, "accountability", "snapshots")
    path = os.path.join(snap_dir, f"{day}.json")
    existing = load(os.path.join(d, "accountability", "snapshots"), f"{day}.json") if os.path.exists(path) else None
    if existing and kind == "daily" and existing.get("kind") == "weekly":
        return {
            "skipped": True,
            "reason": f"weekly snapshot for {day} already exists; daily did not overwrite it",
            "path": path,
            "snapshot": existing,
        }

    BN = load(d, "buynow-rank.json") or {}
    R = load(d, "ranking.json") or {}
    V = load(d, "values.json") or {}
    E = load(d, "engine.json") or {}
    P = load(d, "plans.json") or {}

    if not BN.get("top") and not BN.get("rest") and not BN.get("universe"):
        raise FileNotFoundError("buynow-rank.json is missing or empty; snapshot not taken")

    board = {}
    for b in R.get("board") or []:
        tk = b.get("tk")
        if tk == "SPX6900":
            board.setdefault("SPX", b)
        board[tk] = b
    enames = {n["t"]: n for n in (E.get("names") or [])}
    vals = V.get("names") or {}
    if "SPX" not in vals and "SPX6900" in vals:
        vals["SPX"] = vals["SPX6900"]

    names = {}
    for r in list(BN.get("top") or []) + list(BN.get("rest") or []):
        t = r.get("t")
        if not t:
            continue
        px = r.get("px")
        px, px_fix = checked_price(d, t, px, day)
        fv = r.get("fair_value")
        # Prefer the live values.json figure when the worker has since filled it in.
        val = vals.get(t) or {}
        if val.get("fair_value") not in (None, ""):
            fv = val.get("fair_value")
        conf = r.get("fv_conf") or (val.get("confidence") or None)
        if not conf and val.get("confidence"):
            conf = val.get("confidence")
        b = board.get(t) or {}
        score = r.get("score")
        if score is None and b.get("score") is not None:
            score = b.get("score")
        names[t] = {
            "rank": r.get("rank"),
            "pos": r.get("pos"),
            "status": r.get("status"),
            "status_label": r.get("status_label"),
            "buy_now": r.get("status") == "buy",
            "score": score,
            "fair_value": fv if fv not in (None, "") else None,
            "pct_vs_fair_value": pct_vs_fv(px, fv),
            "discount_pct": discount_pct(px, fv),
            "confidence": (str(conf).lower() if conf else None),
            "price": px if px not in (None, "") else None,
            "tier": r.get("tier"),
            "points": r.get("points"),
            "core": r.get("core"),
            "gate_pass": r.get("gate_pass") if "gate_pass" in r else b.get("gate_pass"),
            "cls": board_cls(board, enames, t),
            "action": b.get("action"),
        }
        if px_fix:
            names[t]["price_original"] = r.get("px")
            names[t]["price_correction"] = px_fix

    # Benchmarks: BTC from engine; SPY from Yahoo (fail-soft), else last engine cache close.
    btc = enames.get("BTC") or {}
    btc_px = btc.get("px")
    btc_src = "engine.json" if btc_px not in (None, "") else None
    spy_px, spy_src = yahoo_last("SPY")
    if spy_px is None:
        engine_data = os.path.join(os.path.dirname(d), "engine", "data")
        spy_px, spy_src = last_engine_close(engine_data, "SPY")

    is_baseline = bool(baseline)
    index_path = os.path.join(snap_dir, "index.json")
    prior_index = None
    if os.path.exists(index_path):
        try:
            with open(index_path) as fh:
                prior_index = json.load(fh)
        except Exception:
            prior_index = None
    if prior_index and not (prior_index.get("snapshots") or []):
        is_baseline = True
    if not prior_index:
        is_baseline = True
    # Re-taking the first date keeps the baseline flag.
    if existing and existing.get("baseline"):
        is_baseline = True

    out = {
        "about": (
            "Dated snapshot of the Charts Top 25 'should make us money if we buy now' rank, "
            "Conviction scores, fair values, and prices. Append-only by date. Used later to "
            "measure whether the ranks, scores, and fair-value calls actually made money. "
            "Nothing here places trades, and nothing here invents a forward return."
        ),
        "date": day,
        "kind": kind,
        "baseline": is_baseline,
        "taken_et": fmt_et(now),
        "as_of_et": BN.get("as_of_et"),
        "inputs": dict(BN.get("inputs") or {}),
        "universe": BN.get("universe"),
        "n_names": len(names),
        "n_buy_now": sum(1 for n in names.values() if n.get("buy_now")),
        "n_ranked": sum(1 for n in names.values() if n.get("rank")),
        "n_missing_fair_value": sum(1 for n in names.values() if n.get("fair_value") is None),
        "n_missing_score": sum(1 for n in names.values() if n.get("score") is None),
        "n_missing_price": sum(1 for n in names.values() if n.get("price") is None),
        "benchmarks": {
            "SPY": {"price": spy_px, "source": spy_src},
            "BTC": {"price": float(btc_px) if btc_px not in (None, "") else None, "source": btc_src},
        },
        "names": dict(sorted(names.items(), key=lambda kv: (kv[1].get("pos") is None, kv[1].get("pos") or 0, kv[0]))),
    }
    # keep ranking as_of on inputs if present
    out["inputs"]["ranking"] = R.get("as_of") or out["inputs"].get("ranking")
    # Fair-value figures are read live from values.json, which may be newer than buynow-rank.json.
    out["inputs"]["values"] = V.get("updated_et") or out["inputs"].get("values")
    out["inputs"]["engine"] = E.get("as_of_et") or out["inputs"].get("engine")
    out["inputs"]["plans"] = P.get("updated_at") or out["inputs"].get("plans")

    atomic_write(path, out)

    # Refresh index (idempotent per date).
    entries = list((prior_index or {}).get("snapshots") or [])
    entries = [e for e in entries if e.get("date") != day]
    entries.append({
        "date": day,
        "kind": kind,
        "baseline": is_baseline,
        "taken_et": out["taken_et"],
        "n_names": out["n_names"],
        "n_buy_now": out["n_buy_now"],
        "n_ranked": out["n_ranked"],
        "n_missing_fair_value": out["n_missing_fair_value"],
        "file": f"{day}.json",
    })
    entries.sort(key=lambda e: e["date"])
    index = {
        "about": "Index of accountability snapshots. Weekly is the primary measurement cadence; daily snapshots are lightweight price observations and fill days without a weekly file.",
        "updated_et": fmt_et(now),
        "snapshots": entries,
    }
    atomic_write(index_path, index)
    out["_path"] = path
    return out


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    d = argv[argv.index("--dir") + 1] if "--dir" in argv else DEFAULT_DIR
    kind = argv[argv.index("--kind") + 1] if "--kind" in argv else "weekly"
    date = argv[argv.index("--date") + 1] if "--date" in argv else None
    baseline = "--baseline" in argv
    out = build(d=d, kind=kind, baseline=baseline, date=date)
    if out.get("skipped"):
        print(f"accountability snapshot skipped: {out['reason']}")
        return 0
    print(
        f"accountability snapshot {out['date']} ({out['kind']}"
        f"{', baseline' if out.get('baseline') else ''}): "
        f"{out['n_names']} names, {out['n_buy_now']} buy-now, "
        f"{out['n_ranked']} ranked, {out['n_missing_fair_value']} without fair value, "
        f"SPY={out['benchmarks']['SPY']['price']}, BTC={out['benchmarks']['BTC']['price']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
