# Accountability tracker

Saves a dated copy of the Charts Top 25 "should make us money if we buy now" ranking, each name's quality score and fair value, and the price that day. Later, the scorecard measures whether higher ranks, higher scores, and cheaper fair-value calls actually made more money.

Nothing here places trades. Numbers are never invented. Until a window has actually elapsed, the scorecard says "not enough time has elapsed yet."

## Files

- `snapshots/YYYY-MM-DD.json` — append-only by date. Weekly is the official starting point; a daily file is skipped when a weekly snapshot for that date already exists.
- `snapshots/index.json` — list of snapshot dates.
- `scorecard.json` — forward-return scorecard the [Scorecard page](../scorecard.html) reads.
- `price-cache.json` — observed public closes used to fill a window when no later snapshot has that day's price. Created on demand; not a source of made-up numbers.

## Cadence

- **Weekly (primary):** `ranking/publish.py` runs `run_hook.py --kind weekly` after the Top 25 rank is rebuilt. Failures are logged and never block the publish.
- **Daily (lightweight):** `cockpit/build_eod_daily.py` (the ~11:57pm ET EOD archive) runs `run_hook.py --kind daily`. Same fail-soft rule. The official measurement still uses weekly snapshots; daily files are price observations and fill days without a weekly run.

Manual:

```bash
python3 /workspace/conviction/cockpit-deploy/accountability/run_hook.py --kind weekly --baseline
python3 /workspace/conviction/cockpit-deploy/accountability/scorecard.py
```

## How results are measured

Equal-weight price change from the snapshot to 1 week, 4 weeks, 13 weeks, 26 weeks, and 52 weeks later. End prices come first from later snapshots, then from Yahoo or Nasdaq (stocks) and Coinbase or CoinGecko (crypto). Ambiguous tickers are only measured from later snapshots, never from a guessed public id.

A hit is a name whose price is higher at the end of the window. Results are also shown versus SPY and versus BTC over the same window. This is not the book's P&L (no sizing, options, perps, or dividends).
