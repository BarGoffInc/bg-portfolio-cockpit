#!/usr/bin/env python3
"""Live verification (Dec 15, 2026): for every page on the PUBLISHED site, fetch the data files that page reads from
https://bargoffinc.github.io/bg-portfolio-cockpit/ (cache-busted) and print the book total and book 'as of' each one carries.
Usage: python3 live_verify.py [--local]   (--local reads this folder instead of the site)"""
import json, re, sys, time, urllib.request
from pathlib import Path
BASE = "https://bargoffinc.github.io/bg-portfolio-cockpit/"
LOCAL = "--local" in sys.argv
D = Path(__file__).resolve().parent
cache = {}
def get(path, text=False):
    if path in cache: return cache[path]
    try:
        if LOCAL: raw = (D / path).read_text()
        else:
            req = urllib.request.Request(BASE + path + ("&" if "?" in path else "?") + "cb=" + str(time.time_ns()), headers={"Cache-Control": "no-cache", "User-Agent": "cockpit-verify"})
            raw = urllib.request.urlopen(req, timeout=60).read().decode("utf-8", "replace")
        cache[path] = raw if text else json.loads(raw)
    except Exception as e:
        cache[path] = None if not text else ""
    return cache[path]
def dig(o, *p):
    for k in p:
        if not isinstance(o, dict): return None
        o = o.get(k)
    return o
EXTRACT = {
    "book.json": lambda o: (dig(o, "totals", "book_usd"), o.get("as_of_et")),
    "engine.json": lambda o: (o.get("book"), o.get("book_as_of_et")),
    "buynow-rank.json": lambda o: (dig(o, "risk_unit", "book_usd"), dig(o, "risk_unit", "as_of_et")),
    "plan-now.json": lambda o: (o.get("book_usd"), o.get("book_as_of_et")),
    "sizing.json": lambda o: (o.get("book_usd"), o.get("book_as_of_et")),
    "plan-pnl.json": lambda o: (o.get("book_usd"), o.get("book_as_of_et")),
    "model-book-data.json": lambda o: (dig(o, "now", "live_usd"), dig(o, "now", "live_as_of_et")),
    "perps.json": lambda o: (None, o.get("book_as_of_et")),
    "risk-unit.json": lambda o: (o.get("book_usd"), o.get("as_of_et")),
    "sync.json": lambda o: (o.get("book_usd"), o.get("book_as_of_et")),
}
bk = get("book.json")
BU, BS = dig(bk, "totals", "book_usd"), bk.get("as_of_et")
print(f"{'LOCAL' if LOCAL else 'LIVE SITE'}: book.json says {BU:,.2f} as of {BS}\n")
pages = sorted(set(re.findall(r'([a-z\-]+\.html)', "index.html holdings.html returns.html ticker.html plan.html sleeves.html sizing.html charts.html engine.html pnl-plans.html model-book.html pace.html perps.html threat.html ranking.html scorecard.html daily.html")))
bad = 0
for pg in pages:
    html = get(pg, True)
    scripts = [s.split("?")[0] for s in re.findall(r'src="([^"]+\.js[^"]*)"', html) if not s.startswith("http")]
    files = set()
    for s in scripts:
        js = get(s, True)
        for m in re.finditer(r"""["'\x60]([A-Za-z0-9_\-/.]*\.json)(\?[^"'\x60]*)?["'\x60]""", js): files.add(m.group(1))
    files = {f for f in files if f in EXTRACT}
    cells = []
    for f in sorted(files):
        o = get(f)
        if not isinstance(o, dict): cells.append(f"{f}: MISSING"); bad += 1; continue
        v, st = EXTRACT[f](o)
        ok = (v is None or abs(float(v) - BU) <= 1) and st == BS
        if not ok: bad += 1
        cells.append(f"{'ok ' if ok else 'BAD'} {f}: {('$%.0f' % v) if v is not None else '-'} | {st}")
    js_used = ",".join(sorted(set(s for s in scripts if not s.startswith("shell") )))[:70]
    print(f"{pg:18s} ({len(files)} book-stamped files) {js_used}")
    for c in cells: print("     ", c)
print(f"\n{'ALL PAGES AGREE' if not bad else str(bad) + ' MISMATCHES'}")
sys.exit(1 if bad else 0)
