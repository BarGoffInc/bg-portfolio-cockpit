#!/usr/bin/env python3
"""Dec 15, 2026: the one publish stamp. Run last by master_plan.py rebuild (before the consistency check).

1. Writes the book snapshot (book.json as_of + total) onto engine.json and plan-pnl.json (keys book_as_of, book_as_of_et),
   so the Engine and Levels P&L pages show the same "as of" time as every other page instead of their own build time.
2. Writes sync.json: one row per data file with the book total and book "as of" it was built from, and whether it
   matches book.json. Pages and check_consistency.py can read it; nothing here touches an account or an order.
Exit 1 if any book-based file is from a different snapshot than book.json."""
import json, os, sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

D = Path(__file__).resolve().parent
ET = ZoneInfo("America/New_York")

def J(n):
    try: return json.loads((D / n).read_text())
    except Exception: return {}

def put(n, o):
    tmp = D / (n + ".tmp")
    tmp.write_text(json.dumps(o, ensure_ascii=False, separators=(",", ":")) if n in ("engine.json", "plan-pnl.json") else json.dumps(o, indent=1, ensure_ascii=False))
    os.replace(tmp, D / n)

bk = J("book.json")
usd = (bk.get("totals") or {}).get("book_usd")
as_of, as_of_et = bk.get("as_of"), bk.get("as_of_et")
if not (usd and as_of and as_of_et):
    print("stamp_sync: book.json has no total or as_of"); sys.exit(1)

for n in ("engine.json", "plan-pnl.json"):
    o = J(n)
    if o:
        o["book_as_of"], o["book_as_of_et"] = as_of, as_of_et
        put(n, o)

def g(o, *path):
    for p in path:
        if not isinstance(o, dict): return None
        o = o.get(p)
    return o

rows = [
    ("book.json", usd, as_of_et),
    ("engine.json", J("engine.json").get("book"), J("engine.json").get("book_as_of_et")),
    ("plan-pnl.json", J("plan-pnl.json").get("book_usd"), J("plan-pnl.json").get("book_as_of_et")),
    ("buynow-rank.json", g(J("buynow-rank.json"), "risk_unit", "book_usd"), g(J("buynow-rank.json"), "risk_unit", "as_of_et")),
    ("risk-unit.json", J("risk-unit.json").get("book_usd"), J("risk-unit.json").get("as_of_et")),
    ("plan-now.json", J("plan-now.json").get("book_usd"), J("plan-now.json").get("book_as_of_et")),
    ("sizing.json", J("sizing.json").get("book_usd"), J("sizing.json").get("book_as_of_et")),
    ("model-book-data.json", g(J("model-book-data.json"), "now", "live_usd"), g(J("model-book-data.json"), "now", "live_as_of_et")),
    ("perps.json", None, J("perps.json").get("book_as_of_et")),
]
files, bad = {}, []
for n, v, st in rows:
    ok_usd = v is None or abs(float(v) - usd) <= 1.0
    ok_st = st == as_of_et
    files[n] = {"book_usd": v, "book_as_of_et": st, "matches_book": bool(ok_usd and ok_st)}
    if not (ok_usd and ok_st): bad.append(n)
now = datetime.now(ET)
out = {"about": "One publish stamp (stamp_sync.py, run last by master_plan.py rebuild). Every row should show the same book total and the same book 'as of'.",
       "built_et": now.strftime("%b %d, %Y %I:%M %p ET").replace(" 0", " "), "built_iso": now.isoformat(timespec="seconds"),
       "book_usd": usd, "book_as_of": as_of, "book_as_of_et": as_of_et, "all_match": not bad, "mismatched": bad, "files": files}
put("sync.json", out)
print(f"sync.json: {len(rows)} files, book {usd:,.0f} as of {as_of_et}" + (f", MISMATCH: {', '.join(bad)}" if bad else ", all match"))
sys.exit(1 if bad else 0)
