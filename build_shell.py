#!/usr/bin/env python3
"""Regenerates the shared header (brand, nav, search, as-of, refresh) on every v2 page from ONE template,
and adds the archive banner to legacy pages. Idempotent. Run after editing NAV below."""
import re
from pathlib import Path
D = Path(__file__).resolve().parent
NAV = [("index", "Home", ""), ("holdings", "What I own", ""), ("plan", "The plan", ""), ("sleeves", "Sleeves", ""), ("charts", "Charts", ""),
       ("returns", "Returns", ""), ("model-book", "Conviction's book", ""), ("ticker", "Score a ticker", "score"), ("perps", "Perps", "quiet sep"),
       ("engine", "Engine", "quiet"), ("pnl-plans", "Levels P&amp;L", "quiet"), ("scorecard", "Scorecard", "quiet")]
V2 = [n for n, _, _ in NAV]
def header(cur):
    links = ""
    for n, label, cls in NAV:
        c = cls + (" on" if n == cur else "")
        c = c.strip()
        links += f'<a href="{n}.html"' + (f' class="{c}"' if c else "") + (' aria-current="page"' if n == cur else "") + f">{label}</a>"
    return ('<header class="top"><a class="brand" href="index.html" style="color:#fff;text-decoration:none"><span class="mk">BG</span> Portfolio</a>'
            f'<nav aria-label="Main">{links}</nav>\n'
            '<form class="tks" role="search" autocomplete="off"><input name="q" placeholder="Look up a symbol…" aria-label="Look up a symbol" autocapitalize="characters" spellcheck="false" enterkeyhint="search"/><button type="submit">Go</button><ul id="tksug" class="sug" hidden></ul></form>\n'
            '<div class="asof"><span class="dot"></span><span data-asof>…</span><span class="pagestamp" data-pagestamp></span> <button class="rf" type="button" data-refresh>Refresh</button></div></header>')
for n in V2:
    f = D / f"{n}.html"; t = f.read_text()
    t = re.sub(r"<header class=\"top\">.*?</header>", lambda m: header(n), t, count=1, flags=re.S)
    f.write_text(t)
# Pages linked from inside other pages (pace, threat, sizing, ...) carry the same header but are not top-nav tabs. Keep their nav identical too.
for f in D.glob("*.html"):
    if f.stem in V2: continue
    t = f.read_text()
    if '<nav aria-label="Main">' in t and '<header class="top">' in t:
        f.write_text(re.sub(r"<header class=\"top\">.*?</header>", lambda m: header(f.stem), t, count=1, flags=re.S))
BANNER = '<div class="archive-banner">Archive page (old layout). Same book data as the main site. <a href="index.html">← Back to Home</a> · <a href="plan.html">The plan</a> · <a href="charts.html">Charts</a></div>'
for f in D.glob("*.html"):
    t = f.read_text()
    if "styles.css" in t and "archive-banner" not in t:
        t = re.sub(r"(<body[^>]*>)", lambda m: m.group(1) + BANNER, t, count=1)
        if "ui." not in t: t = t.replace("</head>", '<link rel="stylesheet" href="ui.UIV.css"/></head>', 1)
        f.write_text(t)
