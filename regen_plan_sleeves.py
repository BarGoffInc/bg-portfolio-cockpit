#!/usr/bin/env python3
"""Refreshes the DERIVED numbers in plan-sleeves.json from the single sources, leaving plan wording untouched:
book_usd (book.json), every row score (ranking.json), and the 'Fair value $X (Charts, conf), price $Y is N% above/below it.'
sentence in each Part 2 Why (values.json, with fv_confidence honest labels). Run after every refresh. No levels or statuses change."""
import json, re
from pathlib import Path
D = Path(__file__).resolve().parent
L = lambda n: json.loads((D / n).read_text())
bk, rk, vals, ps = L("book.json"), L("ranking.json"), L("values.json"), L("plan-sleeves.json")
board = {r["tk"]: r["score"] for r in rk["board"]}
V = vals["names"]
def money(x):
    a = abs(x)
    if a >= 1000: return f"${x:,.0f}"
    if a >= 1: return f"${x:,.2f}"
    if a >= 0.01: return f"${x:.4g}"
    return "$" + f"{x:.10f}".rstrip("0").rstrip(".")
PAT = re.compile(r"Fair value \$[\d,.]+ \(Charts, [^)]*\), price \$[\d,.]+ is \d+% (?:above|below) it\.")
def sentence(t):
    v = V.get(t) or {}
    fv, px = v.get("fair_value"), v.get("price")
    if not fv or not px: return None
    low = (v.get("fv_confidence") or v.get("confidence")) == "low"
    conf = "low-confidence — not a buy signal by itself" if low else "high-confidence"
    d = px / fv - 1
    return f"Fair value {money(fv)} (Charts, {conf}), price {money(px)} is {abs(d)*100:.0f}% {'above' if d >= 0 else 'below'} it."
changed = []
ps["book_usd"] = round(bk["totals"]["book_usd"])
for r in ps["core"]["rows"] + ps["sleeve"]["rows"]:
    if r["t"] in board and r.get("score") != board[r["t"]]:
        changed.append(f"{r['t']} score {r.get('score')}->{board[r['t']]}"); r["score"] = board[r["t"]]
for r in ps["sleeve"]["rows"]:
    new = sentence(r["t"])
    if new and PAT.search(r["why"]):
        w2 = PAT.sub(lambda m: new, r["why"], count=1)
        if w2 != r["why"]: changed.append(f"{r['t']} fair-value sentence"); r["why"] = w2
ps["numbers_as_of_et"] = bk.get("as_of_et")
(D / "plan-sleeves.json").write_text(json.dumps(ps, indent=1, ensure_ascii=False))
print(f"plan-sleeves.json: book ${ps['book_usd']:,}, {len(changed)} derived values refreshed")
