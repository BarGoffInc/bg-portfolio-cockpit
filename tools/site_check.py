#!/usr/bin/env python3
"""Cockpit site check: keeps the dashboard sharp.

Loads every page at desktop (1440px) and phone (390px) width in headless Chromium and FAILS on:
  * console errors / uncaught page errors
  * failed requests (4xx/5xx) and dead internal links (every same-site href is fetched once)
  * blank key widgets: visible empty cards, "Loading…" still showing after load, missing <main> content
  * page-level horizontal scroll on phone width (lists the elements sticking out)
  * stale data files (book.json, engine.json, perps.json, ... older than their refresh cadence)

Usage
  python3 tools/site_check.py                      # check the live site
  python3 tools/site_check.py --base http://127.0.0.1:8765/   # check a local copy (python3 -m http.server 8765)
  python3 tools/site_check.py --pages index,charts --shots /tmp/shots   # subset + save screenshots
  python3 tools/site_check.py --no-stale           # skip data-age checks (e.g. reviewing UI only)
Exit code 0 = all clear, 1 = problems found (printed as a list), 2 = could not run.
Needs: pip install playwright && python3 -m playwright install chromium
"""
import argparse, asyncio, json, re, sys, urllib.request, urllib.error
from datetime import datetime, timezone, timedelta
from urllib.parse import urljoin, urlparse

LIVE = "https://bargoffinc.github.io/bg-portfolio-cockpit/"
# Main pages (top nav) first, then the archive pages linked from the footer.
PAGES = ["index", "holdings", "plan", "charts", "returns", "ticker", "perps", "engine", "pnl-plans", "scorecard", "sleeves", "pace", "threat", "model-book",
         "overview", "consolidated", "pnl", "history", "daily", "ranking", "barometer", "returns-classic"]
VIEWPORTS = {"desktop": (1440, 900), "phone": (390, 844)}
# data file -> (json key, max age in hours). Keys hold an ISO time or "Mon D, YYYY h:mm PM ET" text.
STALE = {
    "book.json": ("as_of", 7),                 # 3-hourly book refresh
    "engine.json": ("as_of", 7),
    "plan-pnl.json": ("as_of_iso", 7),
    "perps.json": ("generated_at_et", 16),     # snapshot of the Perp Desk feed, exported each 3h refresh; feed is quiet overnight
    "buynow-rank.json": ("as_of_et", 8 * 24),  # weekly rescore + intraday rebuilds
    "values.json": ("updated_et", 8 * 24),
    "accountability/scorecard.json": ("updated_et", 8 * 24),
    "model-book-data.json": ("as_of", 8),     # Conviction's book, marked on each 3-hourly book refresh
}
ET = timezone(timedelta(hours=-5))  # good enough for an age check (EST; EDT is off by 1h at most)

JS_PROBE = r"""() => {
  const cw = document.documentElement.clientWidth, out = {};
  out.scrollW = document.documentElement.scrollWidth; out.clientW = cw;
  const scroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
  out.sticking = [...document.querySelectorAll('body *')].filter(e => {
      const r = e.getBoundingClientRect(); return r.width > 0 && r.right > cw + 1 && getComputedStyle(e).position !== 'fixed' && !scroller(e);
  }).slice(0, 6).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''));
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  out.emptyCards = [...document.querySelectorAll('main .card, main section')].filter(e => vis(e) && !e.textContent.trim() && !e.querySelector('canvas,svg,img,iframe,table,input')).map(e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')).slice(0, 6);
  out.loading = [...document.querySelectorAll('main *')].filter(e => vis(e) && e.children.length === 0 && /^\s*Loading(…|\.\.\.)?\s*$/i.test(e.textContent)).length;
  const m = document.querySelector('main'); out.mainText = m ? m.innerText.trim().length : -1;
  out.links = [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'));
  out.privateSplit = /drawdown split|owner[- ]vs[- ]pablo/i.test(document.body.innerText);
  return out; }"""


def parse_time(v):
    if not v: return None
    s = str(v).strip()
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=ET)
    except ValueError:
        pass
    s2 = re.sub(r"\s*\(.*\)$", "", s).replace(" ET", "").replace(",", "")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%b %d %Y %I:%M %p", "%b %d %I:%M %p", "%b %d %Y"):
        try:
            d = datetime.strptime(s2, fmt)
            if "%Y" not in fmt: d = d.replace(year=datetime.now(ET).year)
            return d.replace(tzinfo=ET)
        except ValueError:
            continue
    return None


def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": "cockpit-site-check", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def check_stale(base, problems):
    now = datetime.now(timezone.utc)
    for f, (key, hrs) in STALE.items():
        try:
            _, body = fetch(urljoin(base, f) + "?b=%d" % now.timestamp())
            v = json.loads(body).get(key)
        except Exception as e:
            problems.append(f"data {f}: could not read ({e.__class__.__name__})"); continue
        t = parse_time(v)
        if not t:
            problems.append(f"data {f}: '{key}' = {v!r} is not a readable time"); continue
        age = (now - t).total_seconds() / 3600
        status = "OK" if age <= hrs else "STALE"
        print(f"  data {f:32s} {key} = {v}  ({age:.1f}h old, limit {hrs}h) {status}")
        if age > hrs: problems.append(f"data {f}: {age:.1f}h old (limit {hrs}h, {key}={v})")


async def run(args):
    from playwright.async_api import async_playwright
    base = args.base if args.base.endswith("/") else args.base + "/"
    pages = args.pages.split(",") if args.pages else PAGES
    problems, links = [], {}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for vname, (w, h) in VIEWPORTS.items():
            ctx = await browser.new_context(viewport={"width": w, "height": h}, is_mobile=(vname == "phone"), has_touch=(vname == "phone"))
            for name in pages:
                url = urljoin(base, name + ".html")
                page, errs, bad = await ctx.new_page(), [], []
                page.on("console", lambda m: errs.append(m.text[:160]) if m.type == "error" else None)
                page.on("pageerror", lambda e: errs.append("uncaught: " + str(e)[:160]))
                page.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
                page.on("requestfailed", lambda r: bad.append(f"failed {r.url}") if "favicon" not in r.url else None)
                t0 = asyncio.get_event_loop().time()
                try:
                    await page.goto(url, wait_until="networkidle", timeout=args.timeout * 1000)
                except Exception as e:
                    problems.append(f"{vname} {name}: did not finish loading ({e.__class__.__name__})")
                await page.wait_for_timeout(2500)
                secs = asyncio.get_event_loop().time() - t0
                r = await page.evaluate(JS_PROBE)
                tag = f"{vname:7s} {name}"
                mine = []
                mine += [f"console error: {e}" for e in errs]
                mine += [f"bad request: {b}" for b in bad]
                if r["mainText"] < 40: mine.append("page body looks blank")
                if r["emptyCards"]: mine.append(f"blank widgets: {', '.join(r['emptyCards'])}")
                if r["loading"]: mine.append(f"{r['loading']} widget(s) still say Loading…")
                if vname == "phone" and r["scrollW"] > r["clientW"] + 1:
                    mine.append(f"sideways scroll on phone ({r['scrollW']}px > {r['clientW']}px): {', '.join(r['sticking']) or 'n/a'}")
                if r["privateSplit"]: mine.append("PRIVATE drawdown split text appears on the page")
                if secs > args.slow: mine.append(f"slow load {secs:.1f}s")
                print(f"{'FAIL' if mine else 'ok  '} {tag:24s} {secs:4.1f}s")
                for m in mine: print("       - " + m)
                problems += [f"{tag}: {m}" for m in mine]
                for href in r["links"]:
                    if not href or href.startswith(("#", "mailto:", "javascript:", "tel:")): continue
                    u = urljoin(url, href).split("#")[0]
                    if urlparse(u).netloc == urlparse(base).netloc: links.setdefault(u.split("?")[0], name)
                if args.shots:
                    await page.screenshot(path=f"{args.shots}/{vname}-{name}.png", full_page=True)
                await page.close()
            await ctx.close()
        await browser.close()
    print(f"\nlinks: checking {len(links)} internal targets")
    for u, src in sorted(links.items()):
        try:
            st, _ = fetch(u)
        except urllib.error.HTTPError as e:
            st = e.code
        except Exception as e:
            st = e.__class__.__name__
        if st != 200: problems.append(f"dead link on {src}: {u} -> {st}")
    if not args.no_stale:
        print("\ndata freshness:")
        check_stale(base, problems)
    print("\n" + ("ALL CLEAR" if not problems else f"{len(problems)} PROBLEM(S):"))
    for pr in problems: print(" - " + pr)
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default=LIVE, help="site root (default: live GitHub Pages URL)")
    ap.add_argument("--pages", help="comma list of page names without .html (default: all)")
    ap.add_argument("--shots", help="folder to save full-page screenshots")
    ap.add_argument("--no-stale", action="store_true", help="skip data freshness checks")
    ap.add_argument("--slow", type=float, default=12.0, help="seconds before a load counts as slow (default 12)")
    ap.add_argument("--timeout", type=int, default=45, help="per-page load timeout in seconds")
    args = ap.parse_args()
    if args.shots:
        import os; os.makedirs(args.shots, exist_ok=True)
    try:
        sys.exit(asyncio.run(run(args)))
    except ImportError:
        print("playwright is not installed: pip install playwright && python3 -m playwright install chromium"); sys.exit(2)


if __name__ == "__main__":
    main()
