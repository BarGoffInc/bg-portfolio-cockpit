#!/usr/bin/env python3
"""Fresh inputs for the three-value stock formula (fv3.py) -> fv-inputs.json.

  python3 fv_inputs.py [--dir DIR] [--only T1,T2]

Pulls, for every stock in the tracked universe (price_audit.json / values.json):
  Yahoo Finance quoteSummary : analyst EPS and revenue estimates (this FY and next FY: average, low, high, # analysts),
                               cash, debt, revenue, margins, free cash flow, shares outstanding, sector / industry
  Yahoo fundamentals series  : yearly share count (for dilution), yearly free cash flow, yearly net income
  Nasdaq earnings forecast   : yearly EPS consensus / low / high for up to 4 fiscal years (the out-years)
Every block carries its own fetched_at time. Run weekly before the Sunday scoring (ranking/publish.py and
refresh_orch.py call it when the file is older than 6 days). No secrets, no trades.
"""
import json, os, sys, time, urllib.request, http.cookiejar
from datetime import datetime
from zoneinfo import ZoneInfo
ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
YSYM = {"SKHY": "000660.KS"}
SKIP = {"URNM": "an ETF (a basket of uranium miners), not one company, so there are no company earnings to value",
        "MSTR": "a bitcoin holding company: its value is the bitcoin it holds minus debt and preferred stock, not its earnings, and those inputs are not in a public feed this site uses",
        "SPCX": "tokenized SpaceX shares: SpaceX is private and publishes no audited financials or analyst estimates"}

def now(): return datetime.now(ET)
def iso(): return now().isoformat(timespec="seconds")

class Y:
    def __init__(s):
        cj = http.cookiejar.CookieJar()
        s.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
        s.op.addheaders = [("User-Agent", "Mozilla/5.0 (X11; Linux x86_64)")]
        try: s.op.open("https://fc.yahoo.com", timeout=20)
        except Exception: pass
        s.crumb = s.op.open("https://query2.finance.yahoo.com/v1/test/getcrumb", timeout=20).read().decode()
    def get(s, u, tries=3):
        for i in range(tries):
            try: return json.loads(s.op.open(u, timeout=30).read())
            except Exception as e:
                err = e; time.sleep(1.5 * (i + 1))
        raise err

def raw(d, k):
    v = (d or {}).get(k)
    return v.get("raw") if isinstance(v, dict) else v

def nasdaq(t):
    req = urllib.request.Request(f"https://api.nasdaq.com/api/analyst/{t}/earnings-forecast",
                                 headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    for i in range(3):
        try:
            d = json.loads(urllib.request.urlopen(req, timeout=25).read()).get("data") or {}
            return ((d.get("yearlyForecast") or {}).get("rows")) or []
        except Exception:
            time.sleep(1.5 * (i + 1))
    return None

def one(y, t):
    s = YSYM.get(t, t); out = {"ticker": t, "yahoo_symbol": s}
    try:
        j = y.get(f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{s}?modules=earningsTrend,financialData,defaultKeyStatistics,price,summaryProfile&crumb={y.crumb}")
        r = j["quoteSummary"]["result"][0]
        tr = []
        for x in (r.get("earningsTrend") or {}).get("trend") or []:
            if x.get("period") not in ("0y", "+1y"): continue
            ee, re_ = x.get("earningsEstimate") or {}, x.get("revenueEstimate") or {}
            tr.append(dict(period=x["period"], end=x.get("endDate"),
                           eps=dict(avg=raw(ee, "avg"), low=raw(ee, "low"), high=raw(ee, "high"), n=raw(ee, "numberOfAnalysts"), year_ago=raw(ee, "yearAgoEps")),
                           rev=dict(avg=raw(re_, "avg"), low=raw(re_, "low"), high=raw(re_, "high"), n=raw(re_, "numberOfAnalysts"), year_ago=raw(re_, "yearAgoRevenue"))))
        fd = r.get("financialData") or {}; ks = r.get("defaultKeyStatistics") or {}; pr = r.get("price") or {}; sp = r.get("summaryProfile") or {}
        out["yahoo"] = dict(fetched_at=iso(), trend=tr,
            price=raw(pr, "regularMarketPrice"), currency=pr.get("currency"), name=pr.get("longName") or pr.get("shortName"),
            sector=sp.get("sector"), industry=sp.get("industry"),
            cash=raw(fd, "totalCash"), debt=raw(fd, "totalDebt"), revenue_ttm=raw(fd, "totalRevenue"), fcf_ttm=raw(fd, "freeCashflow"),
            gross_margin=raw(fd, "grossMargins"), op_margin=raw(fd, "operatingMargins"), net_margin=raw(fd, "profitMargins"),
            financial_currency=fd.get("financialCurrency"),
            shares=raw(ks, "sharesOutstanding") or raw(ks, "impliedSharesOutstanding"), trailing_eps=raw(ks, "trailingEps"),
            last_fy_end=raw(ks, "lastFiscalYearEnd"), next_fy_end=raw(ks, "nextFiscalYearEnd"),
            most_recent_quarter=raw(ks, "mostRecentQuarter"))
    except Exception as e:
        out["yahoo_error"] = str(e)[:160]
    try:
        ts = y.get(f"https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/{s}?type=annualOrdinarySharesNumber,annualFreeCashFlow,annualNetIncome&period1=1420070400&period2={int(time.time())+86400}")
        ser = {}
        for x in ts["timeseries"]["result"]:
            k = x["meta"]["type"][0]
            ser[k] = [[v["asOfDate"], v["reportedValue"]["raw"]] for v in (x.get(k) or []) if v]
        out["series"] = dict(fetched_at=iso(), **ser)
    except Exception as e:
        out["series_error"] = str(e)[:160]
    if t not in YSYM:
        rows = nasdaq(t)
        out["nasdaq"] = dict(fetched_at=iso(), yearly=rows) if rows is not None else None
    return out

def main():
    a = sys.argv[1:]
    d = a[a.index("--dir") + 1] if "--dir" in a else HERE
    only = set(a[a.index("--only") + 1].split(",")) if "--only" in a else None
    if "--max-age-days" in a and os.path.exists(os.path.join(d, "fv-inputs.json")):
        try:
            prev = json.load(open(os.path.join(d, "fv-inputs.json")))
            age = (now() - datetime.fromisoformat(prev["fetched_at"])).total_seconds() / 86400
            if age < float(a[a.index("--max-age-days") + 1]) and not prev.get("errors"):
                print(f"fv_inputs: fresh enough ({age:.1f} days old, fetched {prev.get('fetched_et')}); not refetched"); return
        except Exception:
            pass
    pa = json.load(open(os.path.join(d, "price_audit.json")))
    names = [n["ticker"] for n in pa["names"] if n["cls"] == "stock"]
    p = os.path.join(d, "fv-inputs.json")
    old = json.load(open(p)) if os.path.exists(p) else {"names": {}}
    y = Y(); res = dict(old.get("names") or {}); bad = []
    for t in names:
        if only and t not in only: continue
        if t in SKIP:
            res[t] = {"ticker": t, "skip": SKIP[t], "fetched_at": iso()}; continue
        o = one(y, t)
        if "yahoo" not in o and t in res and "yahoo" in res[t]:
            o["yahoo"] = res[t]["yahoo"]; o["yahoo_stale"] = True
        res[t] = o
        if "yahoo_error" in o: bad.append(t)
        time.sleep(0.25)
    # market anchor + currency rates (same Yahoo session)
    mkt = {}
    try:
        j = y.get(f"https://query2.finance.yahoo.com/v7/finance/quote?symbols=SPY,EURUSD=X,CNYUSD=X,TWDUSD=X,KRWUSD=X&crumb={y.crumb}")
        for x in j["quoteResponse"]["result"]:
            mkt[x["symbol"]] = dict(price=x.get("regularMarketPrice"), trailing_pe=x.get("trailingPE"))
    except Exception as e:
        mkt["error"] = str(e)[:120]
    out = dict(market=dict(fetched_at=iso(), quotes=mkt), about="Inputs for the three-value stock formula (fv3.py). Refreshed weekly before Sunday scoring by fv_inputs.py.",
               fetched_at=iso(), fetched_et=now().strftime("%b %-d, %Y %-I:%M %p ET"), names=res, errors=bad)
    json.dump(out, open(p, "w"), separators=(",", ":"))
    print(f"fv_inputs: {len(res)} names, errors {bad}")

if __name__ == "__main__":
    main()
