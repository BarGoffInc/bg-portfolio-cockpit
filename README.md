# BG Portfolio Cockpit

Shared live book for the Manager and the Owner. One site, view-only numbers (no trading, no API keys).

Open: https://bargoffinc.github.io/bg-portfolio-cockpit/

## Buyer tags

Holdings and fills can show a small badge:

- **A** — bought by the account Owner
- **P** — bought by Manager
- **++** — both have bought that holding

Blank means not yet attributed. Tags live in `attribution.json` and are stamped onto `book.json` on each refresh.

## Charts page and the plan log

`charts.html` draws every recommended level on a candlestick chart: green buy rungs, orange sell targets, a dashed red kill line (weekly close), dotted grey lines for replaced plans (over the dates they were live), ● where a plan was made or revised, and ▲▼ where real fills happened.

- **`plans.json`** is the plan log. It's append-only, and only `plans.py` writes to it. Entries are never edited or deleted. A status change adds to `status_history`. A revision adds new entries with `supersedes: [old ids]`, which marks the old ones `superseded`.
- **Statuses:** planned, armed, filled, partially filled, missed, cancelled, superseded.
- **Fills are never typed in.** `plans.py match` reads `book.json` fills from the account APIs. A fill on the same ticker, after the plan was made, on the right side and at the level (±1%) moves the level to filled or partially filled, keeps the fill ids and adds a timeline line.
- **Candles:** `plans.py bake` writes `candles/<TICKER>.json` (Yahoo daily for stocks, Coinbase for crypto). The page also pulls live Coinbase candles for crypto.
- The 3-hourly refresh (`build_v2_data.py`) runs `match` and `bake`, then pushes `plans.json` and `candles/`.

How Conviction logs a change (then commit and push `plans.json`):

```
python3 plans.py add --ticker VVV --asset-type crypto --kind buy_rung --price 25.85 --usd 1800 --units 70 --pct 20 \
  --trigger "tag + washed RSI18 or bullish divergence" --notes "4h higher low" \
  --set VVV-r3-20261124 --set-label "Revision 3" --supersedes VVV-20261122-017
python3 plans.py status VVV-20261122-018 armed --note "GTC limit placed on Coinbase"   # or cancelled / missed
python3 plans.py supersede VVV-20261122-019 VVV-20261122-020 --by-set VVV-r3-20261124 --note "why"
python3 plans.py event --ticker VVV --text "Nov 24: VVV ladder raised after the breakout held"
python3 plans.py list --ticker VVV --active
```

Kinds: `buy_rung`, `rebuy_rung`, `strength_add`, `sell_target`, `runner`, `kill_line`, `option`.


## Scorecard (accountability)

`scorecard.html` (linked from Charts) is how we later measure whether the Top 25 “should make us money if we buy now” ranks, quality scores, and fair-value calls actually made money.

- Each weekly rescore (`ranking/publish.py`) and the nightly EOD archive (`cockpit/build_eod_daily.py`) write an append-only snapshot to `accountability/snapshots/YYYY-MM-DD.json` and rebuild `accountability/scorecard.json`. Weekly is the official starting point; daily will not overwrite a weekly file for the same date. Failures are logged and never break those jobs.
- The first baseline is **November 29, 2026**. Until a window (1w / 4w / 13w / 26w / 52w) has actually elapsed, the page says so in plain English. Numbers are never invented.

## One Sunday list (2026-12-14)

There is one list. Every name that has been scored (the ranking board and score history) is on the official list, `watchlist.json`, and is rescored every Sunday. The Score a ticker page no longer has an Add / Remove button; it shows one plain line saying so. `journal/scripts/build_watchlist.py` (run by every 3-hourly book refresh) unions every scored name into `journal/cockpit-watchlist.json` (source `scored-board`), skips the `excluded` names, and writes `ranking/watchlist-to-score.json`. Names added by hand (hunts, videos) still go in `cockpit-watchlist.json` directly. The old `watchlist-add.*.js` files are no longer loaded by any page.

## Perps page

`perps.html` is a discreet tab at the end of the nav (not on Home, not in headline totals). It leads with a single call-to-action list — Place now / Waiting on trigger / Stand down — then separate Actual (Hyperliquid fills) and Paper (provisional, simulated) performance panels.

- **`perps.json`** is written by `perps.py`. The script reads only Perp Desk's hourly feed at `/workspace/perp-desk/dashboard/data.json` (never raw ledgers, never typed-in trades), and cross-checks each idea against `plans.json` (active cash plans) and `book.json` (spot holdings). Tags are ALIGNED, STACKED, or CONFLICT.
- The 3-hourly book refresh (`build_v2_data.py`) runs `perps.py` and, with `--push`, commits `perps.json`.
- The page Refresh button reloads `perps.json`. It does not place trades.


## Top 10 strip

"Top 10 right now" is pinned under the header on every page that loads shell.js. It is drawn at load time from the first 10 rows of buynow-rank.json (same order, scores and statuses as the Top 25) and held-state from book.json, so it updates whenever the 3-hourly book + engine refresh rewrites buynow-rank.json (engine/run_all.py runs buynow_rank.py). Code: shell.*.js, styles: top10.*.css.

## The plan page

`plan.html` is rebuilt from `plan-now.json` on every refresh (`regen_plan_page.py`, run by both `refresh_orch.py` and `build_v2_data.py`). Live parts, never typed in: book value and cash (`book.json`), scores and Friday-close prices (`ranking.json`), holdings, open perps and short puts (`book.json`), Hyperliquid resting orders (public read-only info API), 2x/5x targets (`pace-anchor.json`), the Oct 2028 model (`projections-2028.json`), and the CRWV short idea text (`plans.json`).

What Pablo has decided (goal, the two speeds, put-sleeve rules, five proposed sleeve weights, new names and their levels, rules) lives in `plan-config.json`, hand-edited with a `decisions_as_of` date. Update that file when a decision changes. If it goes more than 7 days untouched the page shows a "Check freshness" badge and `check_consistency.py` warns. `check_consistency.py` also errors if `plan-now.json` is more than 7 hours old or its book total differs from `book.json`.

The old Nov 23 `plan-sleeves.json` write-up and its loader scripts were retired on Dec 14, 2026 (still in git history). Nothing on this page places or changes an order.


## Sizing page (sizing.html), added 2026-12-14
- Reads sizing.json, built by regen_sizing.py. regen_plan_page.py calls it on every refresh, so plan-now.json and sizing.json always share one book and one names count.
- Hand-edited decisions (calls, why-text, planned-ticket sizes, proposed end-state list) live in sizing-config.json. Everything else is live: book.json plus a read-only Hyperliquid pull of resting orders.
- Names count: core + board (incl. put-only names) + kept + exit-list. Exit-list names ARE counted; lottery and dust tokens are not. The Plan, Sleeves and Sizing pages all read this one count.
- Markdown copy: python3 regen_sizing.py --md writes journal/2026-12-14-sizing-audit.md.
- Sleeves page is now sleeves.20261214a.js. It no longer tells you to move cash to E*TRADE (Dec 13 decision: small margin debits are fine).

## Conviction's book (model-book.html), added 2026-12-14

A paper portfolio: Conviction's own picks, set up the way it would if it started fresh on Dec 14, 2026 ($478,326.10, the real book at the 8:55 PM ET refresh), tracked daily against the real book. No real money, no orders.

- State lives outside the site in `/workspace/conviction/model-book/`: `model-book.json` (positions, cash, change log with reasons) and `history.json` (one point per day, both books indexed to 100 at the start). `model_book.py` writes the site file `model-book-data.json`.
- Prices are never typed in: stocks and options from Yahoo Finance (options at the middle of bid and ask), coins from the public Hyperliquid info API (read-only). Cash earns the 13-week T-bill rate daily; staking rewards are not counted.
- `refresh_orch.py` runs `model_book.py mark` on every 3-hourly book refresh (before the consistency check) and pushes `model-book-data.json`. A failure is recorded in the outcome and never blocks the refresh or the push. Puts and calls past their end date are settled at that day's close (bought the shares, or expired) and logged.
- Conviction evolves the book with `python3 model_book.py rebalance changes.json` (or `--json '{...}'`). A change set needs a plain-English `reason`; it is applied at current prices, all or nothing, and the same set is never applied twice. See the script header for the actions.
- The real-book line uses `book.json` totals. New money in or out goes in `model-book.json` `live_flows` (day, usd) so it isn't counted as gain or loss.
- `check_consistency.py` warns if the file is over 8 hours old and flags an error if its real-book total differs from `book.json`. The mark and a rebalance take turns (a lock file in the model-book folder), and files are written in one piece so a crash can't publish half a file.
- The "The plan from here" card (fully-invested target weights and the exit rules) reads the plan block in model-book.json. Edit it by hand; the next mark publishes it. It does not deploy the model's cash.
