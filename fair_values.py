#!/usr/bin/env python3
"""Conservative fair values for every Charts name -> values.json (the cockpit Charts "Fair value" box and the
Top 25 buy-now rank both read it).

  python3 fair_values.py --full     # weekly rescore: rebuild every value from public data (network, no secrets)
  python3 fair_values.py --prices   # every book/engine refresh: re-mark price + % vs value only (1 CoinGecko call
                                    # for crypto, engine/data_live candles for the rest); values themselves unchanged
  options: --dir DIR (default: this folder)  --only T1,T2 (full mode, rebuild just these names)
           --annotate                         # no network: add/refresh fv_confidence on the current values.json

Each name carries fv_confidence (high | low), computed in this builder so it survives --prices refreshes:
  high = earnings or filed cash-flow / sum-of-the-parts from financials
  low  = crypto, pre-profit (sales multiple or cash-box), analyst-target-mechanical, or missing financials
The existing `confidence` field (low/medium) is unchanged and is what the Top 25 rank still uses.

Wired in:
  ranking/publish.py      -> --full, then buynow_rank.py      (Sunday weekly rescore publish)
  engine/run_all.py --stage -> --prices, then buynow_rank.py  (every book + engine refresh; refresh_orch.py commits it)

Rules (house): headline fair_value = base of a low/base range. Street price targets are inputs only, never the value.
Each name has ONE stated method (METHODS below). If a datum is missing the next stated fallback runs and says so; the
previous entry is kept (marked stale) only when every method fails. Nothing here is a trade.

Methods
  eps        low (not consensus) EPS of the earliest fiscal year ending >= 6 months out x conservative sector multiple
  trail_eps  cyclical names: trailing annual EPS x multiple (peak forward EPS is not capitalized)
  cashbox    (cash + short-term investments - 1 / 2 years of indicated burn) per share
  ev_sales   negative-EPS growth: revenue x conservative peer EV/sales multiple - net debt (base: latest quarter
             annualized; low: trailing 12 months), per share, floored at $0
  sotp       sum of the parts from filed segment revenue (10-K + 10-Q, trailing 12 months) x conservative multiples
             + net cash; optionality (robotaxi/Optimus, Starship/SI) is a separate labelled range NOT in the value
  rev        crypto with real protocol revenue: DefiLlama 30-day revenue (or fees) x 12 x multiple / circulating supply
  chainfees  L1 network value vs usage: DefiLlama chain fees 30d x 12 x multiple / circulating supply
  tao        TAO only: 75% subnet revenue x multiple (TAO's share) + 25% supply-adjusted cycle anchor (tao-valuation/)
  wma200     majors / no-revenue tokens / funds: 200-week moving average of weekly closes (cycle anchor)
  floor      memes / lottery tokens: DEX quote-side liquidity / circulating supply ("no fundamental value")
"""
import json, os, re, sys, time, math, subprocess, urllib.request, urllib.error
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dex_quotes import best_pool, consistent_pools

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
DATA_LIVE = "/workspace/conviction/engine/data_live"
NASDAQ_H = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)", "Accept": "application/json"}
SEC_H = {"User-Agent": "BG cockpit research contact@bargoff.example"}
STOCK_SRC = "Nasdaq info, summary, financials and earnings-forecast APIs"

# ---------------------------------------------------------------- per-name method config
# eps: (base x, low x, sector label, confidence)
EPS = {
    "AAPL": (18, 14, "large-cap tech", "medium"), "ALAB": (18, 14, "semis", "medium"), "AMD": (18, 14, "semis", "medium"),
    "AMZN": (18, 14, "large-cap tech", "medium"), "APP": (18, 14, "software", "medium"), "ARM": (18, 14, "semis", "medium"),
    "ASML": (18, 14, "semis", "medium"), "AVGO": (18, 14, "semis", "medium"), "CAT": (16, 12, "industrial", "medium"),
    "CBRS": (14, 11, "semis (thin coverage)", "low"), "CMI": (16, 12, "industrial", "medium"), "FORM": (18, 14, "semis", "medium"),
    "GEV": (16, 12, "industrial", "medium"), "HOOD": (16, 12, "finance", "medium"), "LEU": (16, 12, "industrial", "medium"),
    "MRVL": (18, 14, "semis", "medium"), "MTZ": (16, 12, "industrial", "medium"), "NRG": (14, 11, "utility", "low"),
    "NVDA": (18, 14, "semis", "medium"), "PLTR": (18, 14, "software", "medium"), "POWL": (16, 12, "energy equipment", "low"),
    "TLN": (11, 8, "utility", "low"), "TSM": (18, 14, "semis", "medium"), "U": (18, 14, "software", "medium"),
    "WMB": (16, 12, "midstream", "medium"),
    # board names ranked in the Top 25 universe (not on Charts yet)
    "SAIL": (18, 14, "software", "medium"), "LRCX": (18, 14, "semis", "medium"), "VRT": (16, 12, "industrial", "medium"),
    "LLY": (16, 12, "pharma", "medium"), "LITE": (18, 14, "semis / optical", "medium"), "ADI": (18, 14, "semis", "medium"),
    "NET": (18, 14, "software", "medium"), "PANW": (18, 14, "software", "medium"), "GOOG": (18, 14, "large-cap tech", "medium"),
    "QCOM": (18, 14, "semis", "medium"), "CSCO": (16, 12, "large-cap tech hardware", "medium"), "UI": (16, 12, "networking hardware", "medium"), "KEYS": (16, 12, "industrial tech", "medium"),
    "BABA": (12, 9, "China large-cap tech (country discount)", "medium"), "COIN": (16, 12, "finance", "low"),
    "KMI": (16, 12, "midstream", "medium"), "JPM": (12, 10, "bank", "medium"),
}
TRAIL = {"MU": (12, 10, "Cyclical memory name"), "SNDK": (12, 10, "Cyclical memory (NAND) name")}
CASHBOX = {"LAES": "medium"}
# ev_sales: (base x on latest quarter annualized, low x on TTM, peer rationale, confidence)
EVS = {
    "CRWV": (4.0, 3.0, "GPU-cloud / AI data-center operators; capital-heavy and debt-funded, so well under data-center REIT multiples (~10x)", "low"),
    "TEM": (3.0, 2.0, "diagnostics / health-data peers (Guardant, Natera trade higher; 3x is the conservative end)", "low"),
    "UMAC": (2.0, 1.5, "small drone-components / hardware distributors", "low"),
    "IONQ": (5.0, 3.0, "early quantum-computing hardware; tiny revenue base, so the multiple is kept low", "low"),
    "INFQ": (5.0, 3.0, "early quantum-computing hardware; tiny revenue base, so the multiple is kept low", "low"),
    "ASTS": (5.0, 3.0, "pre-scale satellite-to-phone network; legacy satellite operators trade ~2-3x", "low"),
    "OKLO": (5.0, 3.0, "pre-revenue nuclear developer", "low"),
}
EVS_DEFAULT = (2.0, 1.5, "default conservative EV/sales for an unprofitable small-cap", "low")

# crypto: CoinGecko id + method
CG = {"BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple", "HYPE": "hyperliquid", "UNI": "uniswap",
      "DRIFT": "drift-protocol", "LIT": "lighter", "NEAR": "near", "RENDER": "render-token", "SUI": "sui", "TAO": "bittensor",
      "ZEC": "zcash", "AKT": "akash-network", "VVV": "venice-token", "SPX": "spx6900",
      "LINK": "chainlink", "ENA": "ethena", "ASTER": "aster-2", "MORPHO": "morpho", "PUMP": "pump-fun", "JUP": "jupiter-exchange-solana",
      "CAKE": "pancakeswap-token", "DRV": "derive", "FET": "fetch-ai", "SEI": "sei-network", "VIRTUAL": "virtual-protocol", "BP": "backpack"}
# rev: (DefiLlama slug, dataType, base x, low x, label, note)
REV = {
    "HYPE": ("hyperliquid", "dailyRevenue", 15, 10, "Hyperliquid protocol revenue", "Revenue is mostly spent on HYPE buybacks (Assistance Fund), so a revenue multiple is a real cash-flow anchor."),
    "UNI": ("uniswap", "dailyRevenue", 20, 15, "Uniswap protocol revenue (fee switch)", "Only the protocol share of swap fees counts, not LP fees."),
    "LIT": ("lighter", "dailyRevenue", 15, 10, "Lighter protocol revenue", "LIT here is Lighter (perp DEX). The engine's Coinbase LIT-USD candle feed is a delisted older token and is NOT used for this price."),
    "VVV": ("venice", "dailyRevenue", 25, 20, "Venice protocol revenue", "Early protocol, short history."),
    "AKT": ("akash", "dailyFees", 25, 15, "Akash lease fees", "Fees are gross lease payments, so the multiple is kept low-ish."),
    "JUP": ("jupiter", "dailyRevenue", 15, 10, "Jupiter protocol revenue", "Aggregator + perps revenue; part funds JUP buybacks."),
    "PUMP": ("pump", "dailyRevenue", 10, 7, "Pump protocol revenue", "Memecoin-launchpad revenue is highly cyclical, so the multiple is low."),
    "CAKE": ("pancakeswap", "dailyRevenue", 15, 10, "PancakeSwap protocol revenue", "Protocol share of swap fees (burned)."),
    "DRV": ("derive", "dailyRevenue", 15, 10, "Derive protocol revenue", "On-chain options venue; small and early."),
    "ENA": ("ethena", "dailyRevenue", 20, 15, "Ethena protocol revenue", "Only protocol revenue counts, not the yield paid to sUSDe holders."),
    "VIRTUAL": ("virtuals-protocol", "dailyRevenue", 20, 15, "Virtuals Protocol revenue", "AI-agent launchpad; revenue is small."),
    "LINK": ("chainlink", "dailyRevenue", 20, 15, "Chainlink revenue", "Oracle service revenue as tracked by DefiLlama."),
    "RENDER": ("render-network-bme", "dailyRevenue", 25, 15, "Render Network burn-mint revenue", "AI/DePIN token: revenue is the USD value of RENDER burned for jobs; emissions are not netted, so this is generous, not stingy."),
}
CHAIN = {"SOL": ("solana", 15, 10), "NEAR": ("near", 15, 10), "SUI": ("sui", 15, 10), "SEI": ("sei", 15, 10)}
WMA = {"BTC": "Bitcoin", "ETH": "Ether", "XRP": "XRP", "ZEC": "Zcash",
       "TAO": "Bittensor: DefiLlama has no Bittensor fee or revenue series, so the emissions-adjusted revenue method is not possible; the next stated method (200-week average) is used.",
       "ASTER": "Aster: DefiLlama has no Aster revenue series, so a revenue multiple is not possible; the next stated method (long-run average) is used",
       "MORPHO": "Morpho: DefiLlama shows $0 protocol revenue (interest goes to lenders), so a revenue multiple is not possible; the next stated method (long-run average) is used",
       "FET": "Fetch.ai / ASI: DefiLlama has no revenue series, so the AI-token revenue method is not possible; the next stated method (long-run average) is used",
       "SKHY": "SK Hynix (Korean listing): no Nasdaq earnings-forecast data, so the next stated method (long-run average of the share price) is used",
       "MSTR": "Strategy (bitcoin treasury): its value is bitcoin held minus debt and preferred, and those inputs are not in a public API this script uses, so the long-run average of the share price is used",
       "URNM": "URNM is an ETF (Sprott Uranium Miners); there is no single-company earnings base, so the 200-week average of the fund price is used as the conservative anchor."}
FLOOR = {"SPX": "0xe0f63a424a4439cbe457d80e4f4b51ad25b2c56c", "DJI6930": "DQnkBM4eYYMnVE8Qy2K3BB7uts1fh2EwBVktEz6jpump",
         "WOOD": "0xf8bc08092c06db6148114dcf82af881f1085f92b", "ZCM": "0x975fAEd559B45fEB8A5c5CeB940e614302947777",
         "STONK": "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx", "DRIFT": "DriFtupJYLTosbwoN8koMbEYSx54aFAVLddWsbksjwg7",
         "ZCAT": "HcRLc9VDgjLeK154xDawfb1dmVJ98DoSqcwTHGqiDeJR", "SI": "DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP",
         "FONE": "CTPoyCwkjMvoJwU4xvZZqoD8tiYk6yDchySiN5gGpump", "PENGO": "F2k82EcxLtzekq1bfoGVdgp6EXZ5dLT1jE7g3LvQpump",
         "BP": "BPxxfRCXkUVhig4HS1Lh7kZqV6SPJhzfEk4x6fVBjPCy"}
FLOOR_WHY = {"DRIFT": "Drift: DefiLlama's Drift Trade revenue series is empty (no 30-day total), and the token trades about 98% under its "
                      "long-run average, so neither a revenue multiple nor a long-run average is a meaningful value.",
             "BP": "Backpack: the exchange has real trading revenue, but DefiLlama has no Backpack revenue series and the token has only weeks of history."}
NOVALUE = {"SN51+SN4": "Bittensor subnet alpha tokens (SN51 + SN4) held as a basket: no public price, revenue or liquidity feed is wired for subnet tokens, so no method can produce a number yet"}
DATA_FILE = {"SPX": ["SPX", "SPX6900"]}
NO_LIVE_PRICE = {"LIT"}   # data_live feed is the wrong token

# Sum of the parts, from filed segment revenue ($ millions). Trailing 12 months = FY + 9M(current) - 9M(prior).
SOTP = {
    "TSLA": dict(
        cik=1318605, conf="low", latest_acc="0001628280-26-066775",
        filings="Tesla 10-K FY2025 (filed Jan 29, 2026, acc 0001628280-26-003952) and 10-Q Q3 2026 (filed Oct 22, 2026, acc 0001628280-26-066775)",
        shares=3952757946, shares_note="3,952,757,946 shares outstanding Oct 15, 2026 (10-Q cover)",
        segs=[  # name, FY2025, 9M2025, 9M2026, base x, low x, multiple rationale
            ("Automotive (sales, leasing, credits)", 69526, 51833, 57310, 1.0, 0.6, "legacy automakers trade ~0.3-0.9x sales; Tesla's higher margin earns the top of that, not a tech multiple"),
            ("Energy generation and storage", 12771, 8934, 8428, 2.5, 1.5, "~30% gross-margin storage business; between Fluence (<1x) and premium energy-tech names"),
            ("Services and other", 12530, 9159, 12931, 1.0, 0.6, "service, used cars, Supercharging, insurance: low-margin, valued like the auto business"),
        ],
        cash=[("Cash and cash equivalents (Sep 30, 2026)", 17853), ("Short-term investments", 27594),
              ("SpaceX equity investment (at cost, 9M 2026 cash flow)", 2002), ("Digital assets (Sep 30, 2026)", 962)],
        debt=[("Current debt and finance leases", 1387), ("Debt and finance leases, net of current", 8136)],
        opt_label="Optionality: robotaxi, Optimus, FSD software",
        opt_note="Not in the fair value. Bear case is $0 (none of it earns money). The top of the range is what today's price already pays above the existing businesses, so buying at the market price means paying for the full optionality case.",
    ),
    "SPCX": dict(
        cik=1181412, conf="low", latest_acc="0001628280-26-066880",
        filings="SpaceX 424B4 prospectus (Jun 12, 2026, acc 0001628280-26-042639; FY2025 and 9M 2025 by segment) and 10-Q Q3 2026 (filed Oct 22, 2026, acc 0001628280-26-066880)",
        shares=13581063709, shares_note="8,246,541,218 Class A + 5,334,522,491 Class B shares outstanding Oct 15, 2026 (10-Q cover)",
        segs=[
            ("Connectivity (Starlink consumer, enterprise and government)", 11387, 8159, 12796, 6.0, 4.0, "fast-growing satellite broadband with high margins; well under the market's multiple, above legacy satellite operators (~2-3x)"),
            ("Space (launch services, launch and development)", 4086, 3277, 3348, 3.0, 2.0, "defense / launch contractors trade ~1.5-3x sales"),
            ("SI (X advertising, Grok, SI solutions and infrastructure, Cursor)", 3201, 2278, 10939, 2.5, 1.5, "mix of advertising (~2x) and low-margin AI infrastructure solutions; recent merger revenue is only in part of the window"),
        ],
        cash=[("Cash and cash equivalents (Sep 30, 2026)", 51294), ("Marketable securities", 38561)],
        debt=[("Total debt and finance leases (net)", 38844)],
        opt_label="Optionality: Starship, orbital data centers, frontier SI/xAI upside",
        opt_note="Not in the fair value. Bear case is $0. The top of the range is what today's price already pays above the existing businesses.",
    ),
}

ALL_METHODS = set(EPS) | set(TRAIL) | set(CASHBOX) | set(EVS) | set(SOTP) | set(REV) | set(CHAIN) | set(WMA) | set(FLOOR)

# ---------------------------------------------------------------- helpers
def now_et():
    return datetime.now(ET)

def fmt_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {d.year} {h}:{d.strftime('%M')} {d.strftime('%p')} ET"

def get(url, headers=None, tries=3, timeout=30):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers=headers or {"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8", "ignore"))
        except Exception as e:
            last = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"{url.split('?')[0]}: {last}")

def num(s):
    if s is None: return None
    if isinstance(s, (int, float)): return float(s)
    s = str(s).strip().replace("$", "").replace(",", "")
    if s in ("", "--", "N/A", "NA"): return None
    neg = s.startswith("-") or s.startswith("(")
    s = s.strip("-()")
    try: v = float(s)
    except ValueError: return None
    return -v if neg else v

def money(v, d=None):
    if v is None: return "—"
    a = abs(v)
    if d is None:
        d = 0 if a >= 1000 else 2 if a >= 1 else 4 if a >= 0.01 else 8
    s = f"${a:,.{d}f}"
    if d > 2 and "." in s: s = s.rstrip("0").rstrip(".") if a < 1 else s
    return ("-" if v < 0 else "") + s

def bn(m):   # $ millions -> "$12.3B"
    return f"${m/1000:,.1f}B" if abs(m) >= 1000 else f"${m:,.0f}M"

def sig(v):
    if v is None: return None
    if v == 0: return 0.0
    if abs(v) >= 100: return round(v, 2)
    if abs(v) >= 1: return round(v, 2)
    return float(f"{v:.4g}")

def pct_vs(price, fv):
    if price is None or not fv: return None
    return round((price / fv - 1) * 100, 1)

def entry(t, price, base, low, conf, method, inputs, source, as_of, reason=None, **extra):
    base = sig(base) if base is not None else None
    low = sig(low) if low is not None else None
    e = dict(ticker=t, as_of=as_of, price=sig(price), fair_value=base, low=low, base=base,
             pct_vs_value=pct_vs(price, base), confidence=conf, method=method, reason=reason,
             inputs=inputs, source=source)
    e.update({k: v for k, v in extra.items() if v is not None})
    return e


def fv_confidence_of(t, e, cls=None):
    """Binary UI flag. high = earnings/cash-flow based; low = crypto, pre-profit, mechanical target, or missing financials.
    Leaves the existing `confidence` (low/medium) field alone so Top 25 ranks do not change.
    """
    method = e.get("method") or ""
    reason = e.get("reason") or ""
    text = f"{method} {reason}".lower()
    is_crypto = (cls == "crypto") or t in CG or t in FLOOR or t == "SN51+SN4"
    if e.get("fair_value") is None:
        why = "Low-confidence fair value: no number on file (not enough data)."
        if reason:
            why = "Low-confidence fair value: " + reason.rstrip(".") + "."
        return "low", why
    if is_crypto:
        head = text.lstrip()
        if head.startswith("subnet revenue value"):
            return "low", ("Low-confidence fair value: built from subnet revenue the teams report themselves (not audited) "
                            "plus a long-run price anchor, not earnings.")
        if head.startswith("no fundamental value") or "liquidity floor" in text:
            why = "Low-confidence fair value: meme or lottery token with no cash flows (DEX liquidity floor)."
        elif head.startswith("network value vs usage") or (head.startswith("defillama") and "chain fees" in text):
            why = "Low-confidence fair value: crypto chain-fee proxy; fees are not all paid to token holders."
        elif head.startswith("defillama") or ( "protocol revenue" in text and "week moving average" not in text):
            why = "Low-confidence fair value: crypto protocol-revenue proxy (DefiLlama), not earnings."
        elif "week moving average" in text or "cycle anchor" in text:
            why = "Low-confidence fair value: crypto cycle average (200-week or shorter history), not a cash-flow value."
        else:
            why = "Low-confidence fair value: crypto proxy, not an earnings or cash-flow value."
        return "low", why
    if "mechanical" in text and "analyst" in text or "0.65-0.90x analyst" in text or "0.65–0.90x analyst" in text:
        return "low", "Low-confidence fair value: mechanical haircut of the Wall Street mean price target, not earnings."
    if "cash plus short-term" in text or "cash-box" in text:
        return "low", "Low-confidence fair value: cash-box (cash minus burn) for a pre-profit name, not an earnings value."
    if text.lstrip().startswith("earnings are negative") or ("sales value" in text and "earnings are negative" in text):
        return "low", "Low-confidence fair value: pre-profit sales multiple, not earnings."
    if "too little revenue" in text or "pre-revenue" in text:
        return "low", "Low-confidence fair value: not enough reported financials for an earnings or sales value, so a long-run average is used."
    if "week moving average" in text or "cycle anchor" in text:
        return "low", "Low-confidence fair value: long-run average price (a fund or a name with no usable earnings), not a cash-flow value."
    if text.lstrip().startswith("sum of the parts") or "filed segment revenue" in text:
        return "high", "Earnings/cash-flow based: sum of the parts from filed segment revenue."
    if "eps of" in text or "trailing annual eps" in text or "trailing eps from" in text:
        return "high", "Earnings-based: low (not consensus) forward or trailing EPS times a conservative multiple."
    return "low", "Low-confidence fair value: the method is not earnings or cash-flow based."

def attach_fv_confidence(t, e, cls=None):
    if not isinstance(e, dict):
        return e
    conf, why = fv_confidence_of(t, e, cls)
    # Honesty guard: an earnings/SOTP value far from the market price means the flat conservative multiple does
    # not fit this name (growth / priced for perfection). Do not label that "high".
    px, fv = e.get("price"), e.get("fair_value")
    if conf == "high" and px and fv and (px / fv > 2.0 or px / fv < 0.4):
        conf = "low"
        why = (f"Low-confidence fair value: price is {px/fv:.1f}x this value, so the flat conservative multiple "
               "(low EPS x 14-18, or filed-segment SOTP) does not fit this name. Read it as a floor, not a fair price.")
    e["fv_confidence"] = conf
    e["fv_confidence_why"] = why
    return e

def restore_house_overrides(dirp):
    """Reapply house valuations if a full rebuild could not finish fv3.py."""
    if not os.path.exists(os.path.join(dirp, "fv-house-overrides.json")):
        return
    import fv3
    path = os.path.join(dirp, "values.json")
    doc = load(dirp, "values.json")
    fv3.apply_house_overrides(doc, dirp, fv3.now().date(), fv3.fmt_et(fv3.now()), [], [])
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)

def annotate(dirp):
    """Add or refresh fv_confidence on the current values.json. No network, no price or value changes."""
    path = os.path.join(dirp, "values.json")
    doc = load(dirp, "values.json")
    if not doc: raise SystemExit("values.json missing; run --full")
    _, cls = universe(dirp)
    n_high = n_low = 0
    for t, v in (doc.get("names") or {}).items():
        if (v.get("fv3") or {}).get("method") != "house":
            attach_fv_confidence(t, v, cls.get(t))
        if v.get("fv_confidence") == "high": n_high += 1
        else: n_low += 1
    tmp = path + ".tmp"; json.dump(doc, open(tmp, "w"), ensure_ascii=False, indent=1); os.replace(tmp, path)
    print(f"annotated {path}: {n_high} high / {n_low} low fv_confidence")

def inp(label, value):
    return {"label": label, "value": value}

# ---------------------------------------------------------------- stock data (Nasdaq)
_NQ = {}
def nasdaq(t):
    if t in _NQ: return _NQ[t]
    b = "https://api.nasdaq.com/api"
    d = {}
    d["info"] = get(f"{b}/quote/{t}/info?assetclass=stocks", NASDAQ_H)["data"]
    for k, u in (("summary", f"{b}/quote/{t}/summary?assetclass=stocks"), ("earn", f"{b}/analyst/{t}/earnings-forecast"),
                 ("tgt", f"{b}/analyst/{t}/targetprice"), ("fin", f"{b}/company/{t}/financials?frequency=1"),
                 ("finq", f"{b}/company/{t}/financials?frequency=2")):
        try: d[k] = (get(u, NASDAQ_H) or {}).get("data") or {}
        except Exception: d[k] = {}
    _NQ[t] = d
    return d

def stock_basics(t, d):
    info = d["info"]; pdata = info.get("primaryData") or {}
    price = num(pdata.get("lastSalePrice"))
    ts = pdata.get("lastTradeTimestamp") or ""
    sd = (d.get("summary") or {}).get("summaryData") or {}
    mcap = num((sd.get("MarketCap") or {}).get("value"))
    shares = mcap / price if (mcap and price) else None
    tgt1 = (sd.get("OneYrTarget") or {}).get("value")
    co = ((d.get("tgt") or {}).get("consensusOverview") or {})
    as_of = f"{ts} close" if ts and "close" not in ts.lower() else (ts or "last trade")
    ins = [inp("Company", info.get("companyName") or t), inp("Last trade (Nasdaq)", f"{money(price)} as of {as_of}")]
    if mcap: ins.append(inp("Market cap", f"${mcap:,.0f}"))
    if shares: ins.append(inp("Shares (market cap ÷ last)", f"{shares:,.0f}"))
    if tgt1 and tgt1 != "N/A": ins.append(inp("Street 1-year target (not used for fair value)", tgt1))
    if co.get("priceTarget"):
        ins.append(inp("Street consensus target (not used)", f"{money(co['priceTarget'])} (low {money(co.get('lowPriceTarget'))}, high {money(co.get('highPriceTarget'))})"))
    return price, shares, mcap, as_of, ins

def yearly(d):
    return (((d.get("earn") or {}).get("yearlyForecast") or {}).get("rows")) or []

def fy_end(s):
    try: m = datetime.strptime(s.strip(), "%b %Y")
    except Exception: return None
    nm = date(m.year + (m.month // 12), m.month % 12 + 1, 1)
    return nm - timedelta(days=1)

def eps_rows_inputs(d):
    out = []
    for r in yearly(d):
        out.append(inp(f"FY {r['fiscalEnd']} EPS", f"consensus {r.get('consensusEPSForecast')}, low {r.get('lowEPSForecast')}, high {r.get('highEPSForecast')} ({r.get('noOfEstimates')} estimates)"))
    return out

def table(d, key, tab):
    T = (d.get(key) or {}).get(tab) or {}
    hdr = T.get("headers") or {}; rows = T.get("rows") or []
    cols = [k for k in sorted(hdr) if k != "value1"]
    return [hdr[c] for c in cols], {r.get("value1"): [num(r.get(c)) for c in cols] for r in rows}

def m_eps(t, d, today):
    bm, lm, sector, conf = EPS.get(t, (16, 12, "default", "medium"))
    price, shares, mcap, as_of, ins = stock_basics(t, d)
    cutoff = today + timedelta(days=182)
    pick = None
    for r in yearly(d):
        e = fy_end(r["fiscalEnd"]); lo = num(r.get("lowEPSForecast"))
        if e and e >= cutoff and lo is not None and lo > 0:
            pick = r; break
    if not pick:
        return None, "no positive low EPS estimate on a fiscal year ending at least six months out"
    lo = num(pick["lowEPSForecast"])
    ins += eps_rows_inputs(d) + [inp("Year used", f"FY {pick['fiscalEnd']} low EPS ${lo:g} ({pick.get('noOfEstimates')} estimates)"),
                                 inp("Base multiple", f"{bm}×"), inp("Low multiple", f"{lm}×")]
    method = (f"Low FY{pick['fiscalEnd']} EPS of ${lo:g} × {bm}× (base) and {lm}× (low). The multiple is a conservative {sector} rate. "
              f"The low estimate is used, not the consensus, and Street price targets are not used. The year is the earliest fiscal year "
              f"ending at least six months from {today.strftime('%b')} {today.day}, {today.year} with a positive low estimate.")
    return entry(t, price, lo * bm, lo * lm, conf, method, ins, f"{STOCK_SRC}, {today:%b %-d, %Y} pull.", as_of), None

def m_trail(t, d, today):
    bm, lm, label = TRAIL[t]
    price, shares, mcap, as_of, ins = stock_basics(t, d)
    hdr, rows = table(d, "fin", "incomeStatementTable")
    ni = (rows.get("Net Income") or [None])[0]
    if not ni or not shares: return None, "no trailing net income on file"
    eps = ni * 1000 / shares
    ins += [inp(f"Latest annual net income ({hdr[0]})", f"${ni*1000:,.0f} (Nasdaq financials, $ thousands)")] + eps_rows_inputs(d) + [
        inp(f"Trailing EPS (FY ended {hdr[0]})", f"${eps:,.2f}"), inp("Base multiple", f"{bm}× trailing EPS (peak forward EPS is not used)")]
    method = (f"{label}: {bm}× (base) and {lm}× (low) trailing EPS from the FY ended {hdr[0]}. Forward consensus looks like "
              f"peak-cycle earnings and is not capitalized.")
    return entry(t, price, eps * bm, eps * lm, "medium", method, ins, f"{STOCK_SRC}, {today:%b %-d, %Y} pull.", as_of), None

def m_cashbox(t, d, today):
    price, shares, mcap, as_of, ins = stock_basics(t, d)
    hdr, rows = table(d, "finq", "balanceSheetTable")
    if not hdr: hdr, rows = table(d, "fin", "balanceSheetTable")
    cash = (rows.get("Cash and Cash Equivalents") or [None])[0]
    sti = (rows.get("Short-Term Investments") or [None])[0] or 0
    burn_eps = None; fy = None
    for r in yearly(d):
        lo = num(r.get("lowEPSForecast"))
        if lo is not None and lo < 0: burn_eps = -lo; fy = r["fiscalEnd"]; break
    if cash is None or not shares: return None, "no cash balance on file"
    burn_eps = burn_eps or 0
    total = (cash + sti) * 1000; burn = burn_eps * shares
    ins += eps_rows_inputs(d) + [inp(f"Cash + short-term investments ({hdr[0]})", f"${total:,.0f}"), inp("Cash per share", f"${total/shares:,.2f}"),
           inp("Indicated annual burn", f"${burn:,.0f} (−${burn_eps:g} low FY {fy} EPS × {shares:,.0f} shares)" if fy else "none indicated")]
    method = (f"Cash plus short-term investments per share minus one year of indicated burn (from the low FY {fy} EPS estimate). "
              f"Two years of burn is the low of the range. This is a conservative cash-box value, not a franchise multiple.")
    return entry(t, price, (total - burn) / shares, (total - 2 * burn) / shares, CASHBOX[t], method, ins, f"{STOCK_SRC}, {today:%b %-d, %Y} pull.", as_of), None

def m_evs(t, d, today):
    bm, lm, why, conf = EVS.get(t, EVS_DEFAULT)
    price, shares, mcap, as_of, ins = stock_basics(t, d)
    hq, inc = table(d, "finq", "incomeStatementTable")
    hb, bal = table(d, "finq", "balanceSheetTable")
    rev = [v for v in (inc.get("Total Revenue") or []) if v is not None]
    if len(rev) < 4 or not shares: return None, "fewer than four quarters of revenue on file"
    ttm = sum(rev[:4]) * 1000; rr = rev[0] * 4000
    g = lambda k: ((bal.get(k) or [None])[0] or 0) * 1000
    cash = g("Cash and Cash Equivalents") + g("Short-Term Investments")
    debt = g("Short-Term Debt / Current Portion of Long-Term Debt") + g("Long-Term Debt")
    nd = debt - cash
    base = max(0.0, (rr * bm - nd) / shares); low = max(0.0, (ttm * lm - nd) / shares)
    ins += eps_rows_inputs(d) + [
        inp(f"Revenue, last 4 quarters ({', '.join(hq[:4])})", ", ".join(f"${v*1000:,.0f}" for v in rev[:4])),
        inp("Trailing 12-month revenue", f"${ttm:,.0f}"), inp(f"Latest quarter annualized ({hq[0]} × 4)", f"${rr:,.0f}"),
        inp(f"Cash + short-term investments ({hb[0]})", f"${cash:,.0f}"), inp("Debt (short-term + long-term)", f"${debt:,.0f}"),
        inp("Net debt", f"${nd:,.0f}" if nd >= 0 else f"net cash ${-nd:,.0f}"),
        inp("Multiples", f"{bm}× annualized latest quarter (base), {lm}× trailing 12 months (low): {why}"),
        inp("Implied EV/sales at today's price", f"{((mcap or 0) + nd) / rr:.1f}× annualized, {((mcap or 0) + nd) / ttm:.1f}× trailing" if mcap else "—")]
    method = (f"Earnings are negative, so this is a sales value: latest quarter annualized revenue × {bm}× (base) and trailing 12-month revenue × {lm}× (low), "
              f"conservative peer EV/sales multiples, minus net debt, per share (floored at $0). Street targets are not used.")
    note = ("Net debt is larger than the conservative sales value even on annualized revenue, so the conservative equity value is $0 (trading entirely on future growth)." if base == 0
            else "Debt exceeds the conservative sales value in the low case, so the low is $0." if low == 0 else None)
    return entry(t, price, base, low, conf, method, ins, f"{STOCK_SRC} (quarterly financials), {today:%b %-d, %Y} pull.", as_of, note=note), None

def newer_filing(cik, acc):
    try:
        r = get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", SEC_H)["filings"]["recent"]
        for f, a, dt in zip(r["form"], r["accessionNumber"], r["filingDate"]):
            if f in ("10-Q", "10-K"):
                return None if a == acc else f"{f} filed {dt} (acc {a})"
    except Exception:
        return None
    return None

def m_sotp(t, d, today):
    c = SOTP[t]
    price, shares_nq, mcap, as_of, ins = stock_basics(t, d)
    shares = c["shares"]
    ins = [i for i in ins if not i["label"].startswith("Shares")] + [inp("Shares", c["shares_note"])]
    base_ev = low_ev = 0.0; parts = []
    for name, fy, p9, c9, bm, lm, why in c["segs"]:
        ttm = fy - p9 + c9
        base_ev += ttm * bm; low_ev += ttm * lm
        ins.append(inp(f"{name}: trailing 12-month revenue", f"{bn(ttm)} (FY2025 {bn(fy)} − 9M 2025 {bn(p9)} + 9M 2026 {bn(c9)})"))
        ins.append(inp(f"{name}: multiple", f"{bm}× base / {lm}× low revenue: {why} → {bn(ttm*bm)} / {bn(ttm*lm)}"))
        parts.append(f"{name.split(' (')[0]} {bn(ttm)} × {bm}×")
    cash = sum(v for _, v in c["cash"]); debt = sum(v for _, v in c["debt"])
    for k, v in c["cash"]: ins.append(inp(k, bn(v)))
    for k, v in c["debt"]: ins.append(inp(k, f"−{bn(v)}"))
    nc = cash - debt
    ins.append(inp("Net cash and investments", bn(nc)))
    base = (base_ev + nc) * 1e6 / shares; low = (low_ev + nc) * 1e6 / shares
    ins.append(inp("Equity value (base / low)", f"{bn(base_ev+nc)} / {bn(low_ev+nc)} → {money(base)} / {money(low)} per share"))
    for r in yearly(d):
        ins.append(inp(f"FY {r['fiscalEnd']} EPS (context only)", f"consensus {r.get('consensusEPSForecast')}, low {r.get('lowEPSForecast')}, high {r.get('highEPSForecast')} ({r.get('noOfEstimates')} estimates)"))
    stale = newer_filing(c["cik"], c["latest_acc"])
    if stale: ins.append(inp("NEWER FILING NOT YET IN THIS VALUE", stale + " — update the SOTP segment table in fair_values.py"))
    opt_hi = max(0.0, (price or 0) - base)
    optionality = dict(label=c["opt_label"], low=0, high=sig(opt_hi),
                       text=f"{c['opt_label']}: $0 to {money(opt_hi)} per share on top of the {money(base)} fair value. {c['opt_note']}")
    method = (f"Sum of the parts from filed segment revenue (trailing 12 months): {'; '.join(parts)} (base; low multiples in the inputs), "
              f"plus {bn(nc)} net cash and investments, divided by shares. Revenue multiples are deliberately conservative and use only "
              f"businesses that report revenue today. The earnings-multiple method is not used because near-term EPS is too thin and dispersed. "
              f"Optionality is shown separately and is not in the fair value. Street price targets are not used.")
    src = f"SEC EDGAR: {c['filings']}; Nasdaq quote and earnings-forecast APIs, {today:%b %-d, %Y} pull."
    return entry(t, price, base, low, c["conf"], method, ins, src, as_of, optionality=optionality), None

# ---------------------------------------------------------------- crypto data
_CGM = {}
def cg_markets():
    if not _CGM:
        ids = ",".join(sorted(set(CG.values())))
        for c in get(f"https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids={ids}"):
            _CGM[c["id"]] = c
    return _CGM

def llama_total30(slug, dt):
    d = get(f"https://api.llama.fi/summary/fees/{slug}?dataType={dt}&excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true")
    return d.get("total30d"), d.get("name")

def chain_fees30(chain):
    d = get(f"https://api.llama.fi/overview/fees/{chain}?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true&dataType=dailyFees")
    return d.get("total30d")

def crypto_mark(t):
    c = cg_markets().get(CG.get(t)) if t in CG else None
    if c: return c["current_price"], c.get("circulating_supply"), c.get("market_cap"), c.get("fully_diluted_valuation")
    return None, None, None, None

def m_rev(t, today, as_of):
    slug, dt, bm, lm, label, note = REV[t]
    price, circ, mc, fdv = crypto_mark(t)
    tot, name = llama_total30(slug, dt)
    if not tot or not circ: return None, f"DefiLlama {slug} {dt} 30-day total is empty"
    ann = tot * 12
    ins = [inp("Live mark (CoinGecko)", money(price)), inp(f"DefiLlama {label}, last 30 days", f"${tot:,.0f}"),
           inp("Annualized run-rate (30d × 12)", f"${ann:,.0f}"), inp("Circulating supply", f"{circ:,.0f} {t}"),
           inp("Market cap / FDV (CoinGecko)", f"${mc:,.0f} / ${fdv:,.0f}" if fdv else f"${mc:,.0f}"),
           inp("Implied multiple at the live mark", f"{mc/ann:.1f}×" if mc else "—"), inp("Base / low multiples", f"{bm}× / {lm}× annualized")]
    method = (f"DefiLlama {label}, last 30 days annualized, × {bm}× (base) and {lm}× (low), divided by circulating supply. {note}")
    conf = "medium" if t == "HYPE" else "low"
    return entry(t, price, ann * bm / circ, ann * lm / circ, conf, method, ins,
                 f"DefiLlama summary/fees/{slug}?dataType={dt} and CoinGecko markets, {today:%b %-d, %Y}.", as_of), None

def m_chain(t, today, as_of):
    chain, bm, lm = CHAIN[t]
    price, circ, mc, fdv = crypto_mark(t)
    tot = chain_fees30(chain)
    if not tot or not circ: return None, f"DefiLlama {chain} chain fees empty"
    ann = tot * 12
    ins = [inp("Live mark (CoinGecko)", money(price)), inp(f"DefiLlama {chain.title()} chain fees, last 30 days", f"${tot:,.0f}"),
           inp("Annualized run-rate (30d × 12)", f"${ann:,.0f}"), inp("Circulating supply", f"{circ:,.0f} {t}"),
           inp("Market cap (CoinGecko)", f"${mc:,.0f}"), inp("Implied fees multiple at the live mark", f"{mc/ann:.1f}×"),
           inp("Base / low multiples", f"{bm}× / {lm}× annualized fees")]
    method = (f"Network value vs usage: DefiLlama {chain.title()} chain fees (all apps on the chain), last 30 days annualized, × {bm}× (base) "
              f"and {lm}× (low), divided by circulating supply. Low confidence: fees are not all paid to token holders.")
    return entry(t, price, ann * bm / circ, ann * lm / circ, "low", method, ins,
                 f"DefiLlama overview/fees/{chain} (dailyFees) and CoinGecko markets, {today:%b %-d, %Y}.", as_of), None

# ---------------------------------------------------------------- TAO: subnet-revenue value + supply-adjusted cycle anchor
TAO_DIR = "/workspace/conviction/tao-valuation"

def m_tao(t, today, as_of):
    """Bittensor: 75% subnet revenue x multiple (TAO's share of the ecosystem), 25% supply-adjusted cycle anchor.
    Calc and sourced inputs live in /workspace/conviction/tao-valuation (tao_value.py, inputs.json, README.md)."""
    if TAO_DIR not in sys.path: sys.path.insert(0, TAO_DIR)
    import importlib, tao_value
    importlib.reload(tao_value)
    price = None
    try: price = crypto_mark(t)[0]
    except Exception: price = None
    c = tao_value.compute(price=price, today=today)
    b, x, f = c["blend"], c["context"], c["forward"]
    M = tao_value.M
    money0 = lambda v: money(v, 0)
    f27, f28 = f["end_2027"], f["end_2028"]
    method = ("Subnet revenue value blended with a long-run price anchor. 75%: what Bittensor's subnets earn from paying "
              f"customers ({M(c['rev']['subconnect'])} a year, SubConnect, self-reported) times a growth multiple (25x base, 40x bull; "
              f"bear uses only the {M(c['rev']['onchain'])} a year of buybacks you can see on-chain, times 15x), counting only TAO's "
              f"{c['share']:.0%} share of the whole network (the rest sits in subnet tokens), spread over all TAO issued. "
              "25%: the average price holders paid over the last "
              f"{c['cycle_weeks']} weeks, adjusted for the extra TAO issued since. New TAO is still worth about "
              f"{x['subsidy_ratio']:.1f}x what customers pay, and supply grows about {x['dilution_pct_per_year']:.0f}% a year until the next halving "
              f"(about {x['years_to_next_halving']:.0f} years away), so the multiple is kept moderate.")
    ins = [inp("Live mark", money(c["price"])),
           inp("Bear / base / bull today", f"{money0(b['bear'])} / {money0(b['base'])} / {money0(b['bull'])}"),
           inp("End of 2027 (bear / base / bull)", f"{money0(f27['bear']['value'])} / {money0(f27['base']['value'])} / {money0(f27['bull']['value'])}"),
           inp("End of 2028 (bear / base / bull)", f"{money0(f28['bear']['value'])} / {money0(f28['base']['value'])} / {money0(f28['bull']['value'])}"),
           inp("Forward assumptions", "Subnet sales grow 15% / 60% / 120% a year (bear starts from on-chain buybacks only); multiple 12x / 22x then 20x / 35x then 30x; "
               f"TAO issued grows to about {f27['issued_tao']/1e6:.1f}M by end-2027 and {f28['issued_tao']/1e6:.1f}M by end-2028 (no halving before 2029)"),
           inp("Subnet revenue (customers)", f"{M(c['rev']['subconnect'])} a year (SubConnect estimate, Nov 2026; teams' own figures, not audited)"),
           inp("On-chain buybacks", f"{M(c['rev']['onchain'])} a year (November x 12; the part you can check on-chain)"),
           inp("TAO issued", f"{c['issued']:,.0f} of 21M max"),
           inp("TAO's share of network value", f"{c['share']:.0%} (TAO {M(c['tao_mcap'])} vs subnet tokens {M(c['alpha_mcap'])})"),
           inp("Price today vs revenue", f"{x['implied_multiple_tao_only']:.0f}x for TAO alone, {x['implied_multiple_ecosystem']:.0f}x for the whole network"),
           inp("New TAO paid out per year", f"{M(x['new_tao_value_per_year'])} ({x['subsidy_ratio']:.1f}x subnet revenue)"),
           inp("Long-run anchor", f"{money0(c['cycle_value']['base'])} supply-adjusted (the plain {c['cycle_weeks']}-week average is {money0(c['cycle_raw_avg'])})"),
           inp("What would change it", "Subnet revenue or on-chain buybacks falling two months running; buybacks under 5% of new TAO; "
               "any change to the 21M cap or halving schedule; subnet tokens taking a much bigger share of network value; Lium (SN51) faltering, since it made 69% of November buybacks"),
           inp("Inputs dated", c["inputs_as_of"] + (" (older than 45 days: refresh them)" if c["inputs_stale"] else ""))]
    note = (f"Bear {money0(b['bear'])} · base {money0(b['base'])} · bull {money0(b['bull'])} today. Looking ahead (base case): about "
            f"{money0(f27['base']['value'])} by end of 2027 and {money0(f28['base']['value'])} by end of 2028, if subnet sales keep growing about 60% a year.")
    if c["inputs_stale"]: note += " Revenue inputs are over 45 days old."
    src = ("; ".join(c["sources"]) + f"; live: {', '.join(c['live_sources'])}; candles {c['candles']}. Calc: /workspace/conviction/tao-valuation/tao_value.py, {today:%b %-d, %Y}.")
    proj = {h: {k: dict(value=sig(f[h][k]["value"]), revenue=round(f[h][k]["revenue"]), multiple=f[h][k]["multiple"], share=round(f[h][k]["share"], 3),
                        revenue_growth=f[h][k]["growth"]) for k in ("bear", "base", "bull")} | {"issued_tao": f[h]["issued_tao"]} for h in f}
    return entry(t, c["price"], b["base"], b["bear"], "low", method, ins, src, as_of, note=note, high=sig(b["bull"]),
                 method_key="tao_revenue_blend", projections=proj, sensitivity_2028=c["sensitivity_2028"],
                 weights=c["weights"], inputs_as_of=c["inputs_as_of"]), None

def load_candles(t):
    for fn in DATA_FILE.get(t, [t]):
        p = f"{DATA_LIVE}/{fn}.json"
        if os.path.exists(p):
            d = json.load(open(p))
            if "STALE" in (d.get("meta") or {}).get("src", ""): continue
            return d["rows"], d["meta"].get("src"), d["meta"].get("fetched")
    return None, None, None

def weekly_closes(rows, crypto):
    wk = {}
    for r in rows:
        if not r[4] or r[4] <= 0: continue
        dt = datetime.fromtimestamp(r[0], ZoneInfo("UTC")).date()
        end = dt + timedelta(days=(6 - dt.weekday()) if crypto else (4 - dt.weekday()) % 7)
        wk[end] = r[4]
    return [wk[k] for k in sorted(wk)], sorted(wk)

def m_wma(t, today, as_of, crypto=True, d=None):
    rows, src, fetched = load_candles(t)
    if not rows: return None, "no candle history in engine/data_live"
    closes, weeks = weekly_closes(rows, crypto)
    # drop the still-open week
    if weeks and weeks[-1] > today: closes, weeks = closes[:-1], weeks[:-1]
    n = min(200, len(closes))
    if n < 26: return None, f"only {len(closes)} weekly closes"
    ma = sum(closes[-n:]) / n
    if crypto: price, circ, mc, fdv = crypto_mark(t)
    else: price, mc = None, None
    if price is None: price = rows[-1][4]
    label = WMA.get(t, t)
    short = n < 200
    ins = [inp("Live mark", money(price)), inp(f"{n}-week average of weekly closes", money(ma)),
           inp("Window", f"{n} weekly closes ending week of {weeks[-1]:%b %-d, %Y}" + (f" (the candle history on file has only {len(closes)} weekly closes, so all are used)" if short else "")),
           inp("Candles", src or "engine/data_live")]
    if crypto and mc: ins.append(inp("Market cap (CoinGecko)", f"${mc:,.0f}"))
    why = label if len(label) > 12 else (f"{label} has no protocol cash flow to capitalize" if crypto else
          f"{t} has too little revenue for a sales value (fewer than four reported quarters or none), so the stated fallback is the long-run average share price")
    method = (f"{n}-week moving average of weekly closes{' (all candle history on file; fewer than 200 weeks)' if short else ''}. {why}. "
              f"This is a conservative cycle anchor (the price long-run holders have paid on average), not a cash-flow value.")
    note = None
    if t == "SKHY": note = "Korean won (KRW) price and value, from the KRX listing."
    return entry(t, price, ma, ma, "low", method, ins, f"engine/data_live candles ({src}); CoinGecko mark, {today:%b %-d, %Y}.", as_of, note=note), None

def m_floor(t, today, as_of):
    a = FLOOR[t]
    d = get(f"https://api.dexscreener.com/latest/dex/tokens/{a}")
    ps, rejected_pools = consistent_pools(d.get("pairs") or [], a)
    if not ps: return None, "no consistent DEX pairs for the contract"
    liq = sum(((p.get("liquidity") or {}).get("usd") or 0) for p in ps)
    top = max(ps, key=lambda p: (p.get("liquidity") or {}).get("usd") or 0)
    price = num(top.get("priceUsd")); mc = top.get("marketCap") or top.get("fdv")
    if t in CG:
        cp, circ, cmc, _ = crypto_mark(t)
        if cp: price, mc = cp, cmc
    supply = mc / price if (mc and price) else None
    if not supply: return None, "no supply / market cap from DexScreener"
    base = (liq / 2) / supply
    ins = [inp("Live mark", money(price)), inp("DEX pools for this contract", f"{len(ps)} (top: {top.get('dexId')} on {top.get('chainId')})" + (f"; excluded {len(rejected_pools)} with outlier or conflicting prices" if rejected_pools else "")),
           inp("Total pooled liquidity (both sides)", f"${liq:,.0f}"), inp("Quote-side liquidity (≈ half)", f"${liq/2:,.0f}"),
           inp("Supply (market cap ÷ price)", f"{supply:,.0f}"), inp("Market cap", f"${mc:,.0f}"),
           inp("24h volume (top pool)", f"${((top.get('volume') or {}).get('h24') or 0):,.0f}")]
    lead = (FLOOR_WHY[t] + " No fundamental value on public data.") if t in FLOOR_WHY else "No fundamental value: meme / lottery token with no cash flows."
    method = (lead + " The number shown is a liquidity floor: the USD side of all DEX pools "
              "(about half of pooled liquidity) spread across the supply, i.e. roughly what holders could get out if everyone sold into the pools. "
              "Low is half of that (slippage).")
    return entry(t, price, base, base / 2, "low", method, ins, f"DexScreener tokens API (contract {a}){'; CoinGecko mark' if t in CG else ''}, {today:%b %-d, %Y}.",
                 as_of, note="No fundamental value. Liquidity floor only."), None

# ---------------------------------------------------------------- universe
def load(dirp, name):
    try: return json.load(open(os.path.join(dirp, name)))
    except Exception: return None

def universe(dirp):
    P = load(dirp, "plans.json") or {}; R = load(dirp, "ranking.json") or {}
    hidden = set(P.get("hidden_tickers") or []) | {"SUPER"}
    charts = {e["ticker"] for e in P.get("entries") or []} - hidden
    # same universe as buynow_rank.py: Charts names + every board name with a held/wanted label
    held = {("SPX" if b["tk"] == "SPX6900" else b["tk"]) for b in R.get("board") or [] if (b.get("held") or "").strip()}
    cls = {("SPX" if b["tk"] == "SPX6900" else b["tk"]): b.get("cls") for b in R.get("board") or []}
    E = load(dirp, "engine.json") or {}
    for n in E.get("names") or []: cls.setdefault(n["t"], n.get("cls"))
    return sorted((charts | (held & set(cls))) - hidden), cls

def build_one(t, cls, today, crypto_as_of):
    tried = []
    def run(fn, *a):
        try:
            e, why = fn(*a)
        except Exception as ex:
            e, why = None, f"error: {str(ex)[:160]}"
        if why: tried.append(f"{fn.__name__[2:]}: {why}")
        return e
    is_crypto = (cls == "crypto") or t in CG or t in FLOOR
    if t in NOVALUE:
        return None, [NOVALUE[t]]
    if not is_crypto and t in WMA:                            # funds: no Nasdaq stock endpoints
        e = run(m_wma, t, today, "last close", False)
        if e:
            rows, _, _ = load_candles(t)
            e["as_of"] = datetime.fromtimestamp(rows[-1][0], ZoneInfo("UTC")).strftime("%b %-d, %Y") + " close"
    elif not is_crypto:
        try: d = nasdaq(t)
        except Exception as ex: return None, [f"nasdaq: {str(ex)[:160]}"]
        if t in SOTP: e = run(m_sotp, t, d, today)
        elif t in TRAIL: e = run(m_trail, t, d, today)
        elif t in CASHBOX: e = run(m_cashbox, t, d, today)
        elif t in EVS: e = run(m_evs, t, d, today)
        else:
            e = run(m_eps, t, d, today)
            if not e: e = run(m_evs, t, d, today)             # stated fallback for negative-EPS names
        if not e: e = run(m_wma, t, today, "last close", False)
    else:
        e = None
        if t == "TAO": e = run(m_tao, t, today, crypto_as_of)
        if not e and t in REV: e = run(m_rev, t, today, crypto_as_of)
        if not e and t in CHAIN: e = run(m_chain, t, today, crypto_as_of)
        if not e and t in FLOOR: e = run(m_floor, t, today, crypto_as_of)
        if not e: e = run(m_wma, t, today, crypto_as_of, True)
    if e and tried:
        e["inputs"].append(inp("Methods tried first", "; ".join(tried)))
    if e:
        attach_fv_confidence(t, e, cls)
    return e, tried

ABOUT = ("Conservative fair-value estimates for every Charts profile, built by fair_values.py from live public data (Nasdaq, SEC EDGAR, "
         "DefiLlama, CoinGecko, DexScreener, engine candles). Headline fair value is the base of a low/base range. One stated method per name: "
         "profitable stocks use the low (not consensus) EPS of the next fiscal year ending at least six months out × a conservative sector multiple; "
         "cyclical peak-EPS names use trailing EPS; cash-box names use cash minus burn; negative-EPS growth names use conservative EV/sales minus net debt; "
         "TSLA and SPCX use a sum of the parts from filed segment revenue, with robotaxi/Optimus and Starship/SI optionality shown as a separate range "
         "that is not in the value. Crypto: protocol revenue × multiple where real revenue exists, chain fees for L1s, the 200-week average for majors and "
         "tokens without revenue, and a DEX-liquidity floor for memes (no fundamental value). Street price targets are recorded as inputs and are never the fair value. "
         "Weekly rescore rebuilds values (--full); every refresh re-marks price and % vs value (--prices). fv_confidence is high when the value is earnings or filed cash-flow / sum-of-the-parts based, and low for crypto, pre-profit names, mechanical analyst-target haircuts, or missing financials. Nothing here is a trade.")

def full(dirp, only=None):
    path = os.path.join(dirp, "values.json")
    old = load(dirp, "values.json") or {}
    prev = old.get("names") or {}
    names, cls = universe(dirp)
    now = now_et(); today = now.date()
    crypto_as_of = fmt_et(now)
    out = dict(prev) if only else {}
    problems = {}
    for t in names:
        if only and t not in only: continue
        e, tried = build_one(t, cls.get(t), today, crypto_as_of)
        if e is None or e.get("fair_value") is None:
            p = prev.get(t)
            if p and p.get("fair_value") is not None:
                p = dict(p); p["stale"] = f"Rebuild failed {fmt_et(now)} ({'; '.join(tried)[:200]}); value carried from {p.get('value_as_of') or p.get('as_of')}."
                out[t] = p
            else:
                out[t] = dict(ticker=t, as_of=crypto_as_of, price=None, fair_value=None, low=None, base=None, pct_vs_value=None, confidence="low",
                              method=None, reason="No method produced a number: " + "; ".join(tried), inputs=[], source=None)
            problems[t] = tried
        else:
            e["value_as_of"] = fmt_et(now)
            out[t] = e
        attach_fv_confidence(t, out[t], cls.get(t))
        print(f"{t:8} {str(out[t].get('fair_value')):>12}  {str(out[t].get('pct_vs_value')):>8}%  {out[t].get('fv_confidence') or out[t].get('confidence')}", flush=True)
    stock_asof = next((v["as_of"] for v in out.values() if v.get("as_of", "").endswith("close")), None)
    doc = dict(about=ABOUT, updated_et=fmt_et(now), as_of_stocks=stock_asof, as_of_crypto=crypto_as_of, built_by="fair_values.py --full",
               names=dict(sorted(out.items())))
    if problems: doc["problems"] = problems
    tmp = path + ".tmp"; json.dump(doc, open(tmp, "w"), ensure_ascii=False, indent=1); os.replace(tmp, path)
    print(f"wrote {path}: {sum(1 for v in out.values() if v.get('fair_value') is not None)}/{len(out)} valued; problems: {list(problems)}")
    # Dec 17, 2026: stocks then get the one three-value formula (fresh weekly earnings forecasts first)
    for cmd in (["fv_inputs.py", "--dir", dirp], ["fv3.py", "--dir", dirp]):
        r = subprocess.run([sys.executable, os.path.join(HERE, cmd[0])] + cmd[1:], capture_output=True, text=True, timeout=900)
        print((r.stdout or r.stderr or "").strip().splitlines()[-1] if (r.stdout or r.stderr) else cmd[0])
        if cmd[0] == "fv3.py" and r.returncode:
            restore_house_overrides(dirp)

def prices(dirp):
    path = os.path.join(dirp, "values.json")
    doc = load(dirp, "values.json")
    if not doc: raise SystemExit("values.json missing; run --full")
    now = now_et()
    try: cg_markets()
    except Exception as ex: print("CoinGecko unavailable, using candles:", ex)
    n = 0
    for t, v in (doc.get("names") or {}).items():
        p = None; asof = None
        if t in CG and _CGM.get(CG[t]):
            p = _CGM[CG[t]]["current_price"]; asof = fmt_et(now)
        elif t in FLOOR:
            try:
                d = get(f"https://api.dexscreener.com/latest/dex/tokens/{FLOOR[t]}", tries=2, timeout=15)
                top = best_pool(d.get("pairs") or [], FLOOR[t])
                if top:
                    p = num(top.get("priceUsd")); asof = fmt_et(now)
            except Exception:
                p = None
        if p is None and t not in NO_LIVE_PRICE and t not in CG:
            rows, src, fetched = load_candles(t)
            if rows:
                p = rows[-1][4]
                asof = (datetime.fromtimestamp(rows[-1][0], ZoneInfo("UTC")).strftime("%b %-d, %Y") + " close") if not (t in FLOOR) else fmt_et(now)
        if p:
            v["price"] = sig(p); v["as_of"] = asof
            v["pct_vs_value"] = pct_vs(p, v.get("fair_value"))
            if t in FLOOR:
                from price_audit import sync_dex_market_cap
                sync_dex_market_cap(v)
            if v.get("optionality") and v.get("fair_value") is not None:
                hi = max(0.0, p - v["fair_value"]); o = v["optionality"]
                o["high"] = sig(hi)
                o["text"] = re.sub(r"\$0 to \$[0-9,.]+ per share", f"$0 to {money(hi)} per share", o.get("text", ""))
            n += 1
    _, cls = universe(dirp)
    for t, v in (doc.get("names") or {}).items():
        attach_fv_confidence(t, v, cls.get(t))
    doc["prices_marked_et"] = fmt_et(now)
    tmp = path + ".tmp"; json.dump(doc, open(tmp, "w"), ensure_ascii=False, indent=1); os.replace(tmp, path)
    print(f"re-marked {n} prices in {path}")
    if os.path.exists(os.path.join(dirp, "fv-inputs.json")):   # keep the three stock values and their yearly returns in step with the new prices
        r = subprocess.run([sys.executable, os.path.join(HERE, "fv3.py"), "--dir", dirp], capture_output=True, text=True, timeout=300)
        print((r.stdout or r.stderr or "fv3").strip().splitlines()[-1])
        if r.returncode:
            restore_house_overrides(dirp)
    else:
        restore_house_overrides(dirp)

if __name__ == "__main__":
    a = sys.argv[1:]
    dirp = a[a.index("--dir") + 1] if "--dir" in a else HERE
    only = set(a[a.index("--only") + 1].split(",")) if "--only" in a else None
    if "--prices" in a: prices(dirp)
    elif "--annotate" in a: annotate(dirp)
    else: full(dirp, only)
