#!/usr/bin/env python3
"""Three values for every tracked stock: fair value today, a Jan 2028 estimate and a Jan 2029 estimate.
Writes them into values.json (the one source every page reads). No network: inputs come from fv-inputs.json
(fv_inputs.py, refreshed weekly) and today's price from values.json (re-marked by price_audit.py every refresh).

  python3 fv3.py [--dir DIR]

HOUSE OVERRIDES: fv-house-overrides.json holds explicit house valuations; they replace the formula values on every rebuild.

ONE METHOD PER STOCK:
  earnings  analysts' forward earnings per share (average, low, high) -> a growth path -> a fair multiple
  sales     unprofitable growers: forward revenue x a normal profit margin for the industry x the same multiple, less 25%
  parts     sum of the parts from filed segment revenue (TSLA, SPCX): each part's revenue x normal margin x multiple
  cash      pre-revenue companies: cash minus debt per share only; no 2028/2029 estimate (not enough data)
  kept      URNM (ETF) and MSTR (bitcoin holding company): earlier long-run-average value kept; no 2028/2029 estimate

THE MULTIPLE (price / next-12-month earnings):
  market multiple M = SPY trailing P/E / 1.08  (S&P 500 today, turned into a forward multiple at 8% long-run growth)
  P/E = M x (1 + 1.5 x (g - 8%)) x margin factor x sector factor, kept between 8x and the sector cap
    g = expected earnings-per-share growth per year over the two years after the valuation date (capped -10%..+40%)
    margin factor: profit margin >=30% 1.10 | 18-30% 1.05 | 10-18% 1.00 | 5-10% 0.90 | <5% 0.80
  Growth fades over time, so the multiple drifts back toward the market's for slow growers and in later years.
GROWTH PATH: analysts' yearly estimates while they exist (Yahoo for this and next fiscal year; Nasdaq for later years,
  only when Nasdaq's numbers are on the same basis, within 25%). After that, growth starts at the last known rate
  (capped at 25%, floored at -5%) and fades in a straight line to 6% a year over five years, minus share dilution.
VALUE at a date = P/E at that date x earnings for the 12 months after that date + half of net cash per share
  (half, because interest on the cash is already in the earnings; banks and brokers: cash not added). Net debt is
  subtracted the same way.
CASES: bear = earnings at the lower of the lowest analyst estimate and 80% of the average, multiple x0.75;
  base = average estimates; bull = highest estimate (at most +50%), multiple x1.15. Bear and bull widen further out.
  Headline = the base case (Option B, Dec 17, 2026; was 25% bear + 50% base + 25% bull). Bear and bull ranges are kept.
"""
import json, os, sys, math
from datetime import datetime, date, timedelta
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
W = {"bear": 0.25, "base": 0.50, "bull": 0.25}
DATES = {"today": None, "jan2028": date(2028, 1, 1), "jan2029": date(2029, 1, 1)}
MKT_G = 0.08; TERM_G = 0.06; FADE_YEARS = 5
# Option B (Pablo, Dec 17, 2026): growth premium halved (was 1.5), margin bonus capped at 1.05, headline = base case
GROWTH_SLOPE = 0.75; MARGIN_BONUS_CAP = 1.05
HEAD = {"bear": 0.0, "base": 1.0, "bull": 0.0}  # headline weights: the base case
KEPT = {"URNM", "MSTR"}
PARTS = {"TSLA", "SPCX"}
MEMORY = {"MU", "SNDK", "SKHY"}
CHINA = {"BABA"}
NO_CASH_INDUSTRY = ("Banks", "Capital Markets", "Financial Data")
def sector_of(t, ind):
    """(multiple cap, sector factor, normal net margin for the sales method, plain label)"""
    ind = ind or ""
    if t in MEMORY: return (12, 0.60, 0.20, "memory-chip (boom-and-bust earnings)")
    if "Semiconductor Equipment" in ind: return (26, 0.90, 0.25, "chip-equipment (cyclical)")
    if "Semiconductor" in ind: return (30, 1.00, 0.25, "chip")
    if "Software" in ind: return (35, 1.00, 0.20, "software")
    if ind.startswith("Internet") or "Consumer Electronics" in ind or "Advertising" in ind: return (30, 1.00, 0.20, "large tech platform")
    if "Electronic Components" in ind: return (18, 0.95, 0.06, "contract electronics maker")
    if any(k in ind for k in ("Communication Equipment", "Computer Hardware", "Scientific & Technical")):
        return (24, 0.95, 0.10, "tech hardware")
    if "Utilities" in ind: return (20, 0.90, 0.12, "power producer")
    if "Midstream" in ind: return (16, 0.85, 0.15, "pipeline")
    if "Banks" in ind: return (14, 0.75, 0.25, "bank")
    if "Capital Markets" in ind or "Financial Data" in ind: return (24, 0.90, 0.20, "broker / exchange")
    if "Drug" in ind: return (26, 1.00, 0.20, "drug maker")
    if "Uranium" in ind: return (22, 0.90, 0.15, "nuclear fuel")
    if "Health Information" in ind: return (30, 1.00, 0.12, "health data")
    if "Auto" in ind: return (20, 0.90, 0.07, "carmaker")
    return (26, 1.00, 0.10, "industrial")
MARGIN_OVERRIDE = {"CRWV": (0.15, "rented AI computing is capital-heavy, so a 15% normal margin is used")}

def now(): return datetime.now(ET)
def fmt_et(d): return d.strftime("%b %-d, %Y %-I:%M %p ET")
def fmt_d(d): return d.strftime("%b %-d, %Y")
def clamp(x, a, b): return max(a, min(b, x))
def sig(v):
    if v is None: return None
    if abs(v) >= 1: return round(v, 2)
    return float(f"{v:.4g}")
def money(v, cur="USD"):
    if v is None: return "—"
    if cur == "KRW": return "₩" + format(v, ",.0f")
    return "$" + (format(v, ",.2f") if abs(v) < 1000 else format(v, ",.0f"))

def margin_factor(m):
    if m is None: return 1.0
    return 1.10 if m >= 0.30 else 1.05 if m >= 0.18 else 1.00 if m >= 0.10 else 0.90 if m >= 0.05 else 0.80

def pe_of(g, M, mf, sec):
    cap, f = sec[0], sec[1]
    return clamp(M * (1 + GROWTH_SLOPE * (clamp(g, -0.10, 0.40) - MKT_G)) * min(mf, MARGIN_BONUS_CAP) * f, 8.0, cap)

def fy_label_to_end(s):
    try: m = datetime.strptime(s.strip(), "%b %Y")
    except Exception: return None
    nm = date(m.year + (m.month // 12), m.month % 12 + 1, 1)
    return nm - timedelta(days=1)

def window_value(path, start):
    """earnings in the 12 months after start, from a fiscal-year path [(end_date, eps)]"""
    end = start + timedelta(days=365); tot = 0.0; cov = 0
    for fe, v in path:
        fs = fe - timedelta(days=365)
        a, b = max(fs, start), min(fe, end)
        if b > a:
            d = (b - a).days; tot += v * d / 365.0; cov += d
    return tot if cov >= 360 else None

def dilution(o):
    sh = ((o.get("series") or {}).get("annualOrdinarySharesNumber")) or []
    sh = [x for x in sh if x[1]]
    if len(sh) < 2: return 0.0, "share-count history not available, so no extra dilution is assumed beyond what analysts already include"
    (d0, s0), (d1, s1) = sh[max(0, len(sh) - 3)], sh[-1]
    yrs = max(1.0, (datetime.fromisoformat(d1) - datetime.fromisoformat(d0)).days / 365.25)
    r = (s1 / s0) ** (1 / yrs) - 1
    return r, f"share count {s0/1e6:,.0f}M ({d0[:4]}) to {s1/1e6:,.0f}M ({d1[:4]}): {r*100:+.1f}% a year"

def next_year(fe):
    try: return date(fe.year + 1, fe.month, fe.day)
    except ValueError: return date(fe.year + 1, fe.month, 28)

def build_path(base_pts, later_growth, d, horizon_end, g_first=None):
    path = list(base_pts)
    for fe, g in later_growth:
        if fe > path[-1][0]: path.append((fe, path[-1][1] * (1 + g)))
    n_known = len(path)
    if g_first is None:
        if len(path) >= 2 and path[-2][1] > 0: g_first = path[-1][1] / path[-2][1] - 1
        else: g_first = 0.15
    g1 = clamp(g_first, -0.05, 0.25); k = 0
    while path[-1][0] < horizon_end:
        k += 1
        g = g1 + (TERM_G - g1) * min(1.0, (k - 1) / (FADE_YEARS - 1))
        g = g - max(0.0, d)
        path.append((next_year(path[-1][0]), path[-1][1] * (1 + g)))
    return path, n_known

def to_cur(v, from_cur, to_cur_, fx):
    if v is None or from_cur == to_cur_ or not from_cur: return v
    usd = {"USD": 1.0, "EUR": fx.get("EURUSD=X"), "CNY": fx.get("CNYUSD=X"), "TWD": fx.get("TWDUSD=X"), "KRW": fx.get("KRWUSD=X")}
    a, b = usd.get(from_cur), usd.get(to_cur_)
    if not a or not b: return None
    return v * a / b

def yrs_between(a, b): return max(0.01, (b - a).days / 365.25)

def cagr(target, price, years):
    if not target or not price or target <= 0 or price <= 0: return None
    return round(((target / price) ** (1 / years) - 1) * 100, 1)

def conf_step(c, n=1):
    order = ["high", "medium", "low"]
    return order[min(2, order.index(c) + n)]

def m_earnings(t, o, price, cur, M, fx, today):
    y = o["yahoo"]; tr = {x["period"]: x for x in y.get("trend") or []}
    nq = ((o.get("nasdaq") or {}).get("yearly")) or []
    sec = sector_of(t, y.get("industry"))
    notes = []; ins = []
    yfin = y.get("financial_currency") or cur
    ypts = []
    for p in ("0y", "+1y"):
        x = tr.get(p)
        if x and x["eps"].get("avg") is not None and x.get("end"):
            ypts.append((date.fromisoformat(x["end"]), x["eps"]))
    npts = [(fy_label_to_end(r["fiscalEnd"]), r) for r in nq if r.get("consensusEPSForecast") is not None and fy_label_to_end(r["fiscalEnd"])]
    def nq_at(fe):
        for e, r in npts:
            if abs((e - fe).days) < 20: return r
    src = "Yahoo Finance"; use_nasdaq = False
    mismatch = []
    if ypts and npts and yfin == cur:
        # Option B guard: Yahoo and Nasdaq disagree by >25% on the same fiscal year -> use the LOWER figure
        fixed = []
        for e, v in ypts:
            r = nq_at(e); ya = v.get("avg"); na = (r or {}).get("consensusEPSForecast")
            if r and ya and na and ya > 0 and na > 0 and abs(na / ya - 1) > 0.25 and na < ya:
                nv = dict(avg=na, low=r.get("lowEPSForecast"), high=r.get("highEPSForecast"), n=r.get("noOfEstimates"))
                fixed.append((e, nv))
                mismatch.append(f"fiscal year ending {fmt_d(e)}: Yahoo {ya:.2f} vs Nasdaq {na:.2f}, more than 25% apart, so the lower figure (Nasdaq {na:.2f}) is used")
            else:
                if r and ya and na and ya > 0 and na > 0 and abs(na / ya - 1) > 0.25:
                    mismatch.append(f"fiscal year ending {fmt_d(e)}: Yahoo {ya:.2f} vs Nasdaq {na:.2f}, more than 25% apart; Yahoo is the lower figure, so it is kept")
                fixed.append((e, v))
        ypts = fixed
    if len(ypts) == 2:
        r0 = ypts[1][1]["avg"] / ypts[0][1]["avg"] if ypts[0][1]["avg"] else None
        nr = nq_at(ypts[1][0])
        if yfin != cur and cur == "USD" and nr:
            use_nasdaq = True; notes.append(f"The company reports in {yfin}; per-share estimates for the US-listed share come from Nasdaq, in US dollars")
        elif r0 is not None and (r0 < 0.6 or r0 > 4) and nr:
            nr0 = nq_at(ypts[0][0])
            if nr0 and nr0["consensusEPSForecast"] and nr["consensusEPSForecast"] and 0.6 <= nr["consensusEPSForecast"] / nr0["consensusEPSForecast"] <= 4:
                use_nasdaq = True; notes.append("Yahoo's two yearly estimates are on different bases, so Nasdaq's consistent series is used")
    elif npts:
        use_nasdaq = True
    if use_nasdaq:
        src = "Nasdaq"
        pts = [(e, dict(avg=r["consensusEPSForecast"], low=r.get("lowEPSForecast"), high=r.get("highEPSForecast"), n=r.get("noOfEstimates"))) for e, r in npts]
        pts = [p for p in pts if p[0] >= today - timedelta(days=330)][:2]
    else:
        pts = ypts
    if not pts or not pts[-1][1]["avg"]: return None, "no analyst earnings estimates"
    if mismatch and not use_nasdaq:
        notes.extend("Input check: " + m for m in mismatch)
        src = "Yahoo Finance, with Nasdaq's lower figure where the two disagree by more than 25%"
    base_pts = [(e, v["avg"]) for e, v in pts]
    n_an = max([v.get("n") or 0 for e, v in pts] or [0])
    last = pts[-1][1]
    later = []; basis_ok = False
    nr_last = nq_at(pts[-1][0])
    if nr_last and nr_last["consensusEPSForecast"] and last["avg"]:
        basis_ok = abs(nr_last["consensusEPSForecast"] / last["avg"] - 1) <= 0.25 and nr_last["consensusEPSForecast"] > 0
    if basis_ok:
        prev = nr_last["consensusEPSForecast"]
        for e, r in npts:
            if e <= pts[-1][0]: continue
            if (r.get("noOfEstimates") or 0) >= 2 and prev > 0 and r["consensusEPSForecast"] is not None:
                g = r["consensusEPSForecast"] / prev - 1; later.append((e, g)); prev = r["consensusEPSForecast"]
            else: break
    elif nr_last:
        notes.append("Nasdaq's later-year estimates are on a different basis (more than 25% apart), so growth fades from the last Yahoo year instead")
    d, dnote = dilution(o)
    path, n_known = build_path(base_pts, later, d, date(2031, 12, 31))
    consensus_end = path[n_known - 1][0]
    shares = y.get("shares")
    if t in ("GOOG", "GOOGL") and shares:
        # Yahoo's share count for Alphabet covers one share class only; the yearly share history counts all classes
        _h = [v for _, v in ((o.get("series") or {}).get("annualOrdinarySharesNumber") or []) if v]
        if _h and _h[-1] > shares * 1.3:
            notes.append(f"Share count: Yahoo lists {shares/1e6:,.0f}M (one share class); cash and margin use all classes, {_h[-1]/1e6:,.0f}M")
            shares = _h[-1]
    hist = []
    for dstr, ni in ((o.get("series") or {}).get("annualNetIncome") or []):
        if ni is not None and shares: hist.append((date.fromisoformat(dstr), to_cur(ni, yfin, cur, fx) / shares))
    full = sorted({fe: v for fe, v in path}.items())
    hd = {fe: v for fe, v in hist}
    merged = sorted(list(hd.items()) + [(fe, v) for fe, v in full if all(abs((fe - h).days) > 40 for h in hd)])
    def mid_cycle(D0):
        pts6 = [v for fe, v in merged if D0 - timedelta(days=4 * 365 + 30) < fe <= D0 + timedelta(days=2 * 365 + 30)]
        return sum(pts6) / len(pts6) if len(pts6) >= 4 else None
    t1 = tr.get("+1y"); m = None
    if not use_nasdaq and t1 and t1["rev"].get("avg") and shares and t1["eps"].get("avg") is not None:
        m = t1["eps"]["avg"] * shares / t1["rev"]["avg"]
        mnote = f"next-year profit margin {m*100:.0f}% (estimated earnings ÷ estimated revenue)"
        if m > 0.75: m = y.get("net_margin"); mnote = f"trailing profit margin {m*100:.0f}%" if m is not None else "margin not available"
    else:
        m = y.get("net_margin"); mnote = f"trailing profit margin {m*100:.0f}%" if m is not None else "margin not available (no adjustment)"
    mf = margin_factor(m)
    china = 0.7 if t in CHINA else 1.0
    ind = y.get("industry") or ""
    nc_ps = 0.0; ncnote = "not added (a bank's or broker's cash is largely customers' money)"; lev = 1.0
    if not any(k in ind for k in NO_CASH_INDUSTRY) and shares:
        nc = (y.get("cash") or 0) - (y.get("debt") or 0)
        ncc = to_cur(nc, yfin, cur, fx)
        if ncc is not None and ncc >= 0:
            nc_ps = 0.5 * ncc / shares
            ncnote = f"net cash {money(ncc/1e9, cur)}B ÷ {shares/1e6:,.0f}M shares × 50% = {money(nc_ps, cur)} a share added"
        elif ncc is not None:
            e1 = (last["avg"] or 0) * shares
            if e1 > 0 and -ncc > 3 * e1:
                lev = 0.9
                ncnote = f"net debt {money(-ncc/1e9, cur)}B is more than 3 years of profit, so the multiple is cut 10% (interest is already in the profit, so the debt is not subtracted again)"
            else:
                ncnote = f"net debt {money(-ncc/1e9, cur)}B; its interest is already in the profit, so it is not subtracted again"
    low_r = min((last.get("low") or last["avg"] * 0.8) / last["avg"], 0.8) if last["avg"] > 0 else 0.8
    high_r = clamp((last.get("high") or last["avg"]) / last["avg"], 1.0, 1.5) if last["avg"] > 0 else 1.0
    out = {}
    for key, D in DATES.items():
        D0 = today if D is None else D
        e_ntm = window_value(path, D0); e_fwd = window_value(path, date(D0.year + 2, D0.month, D0.day))
        if e_ntm is None or e_fwd is None or e_ntm <= 0:
            out[key] = None; continue
        g = (e_fwd / e_ntm) ** 0.5 - 1 if e_fwd > 0 else -0.10
        pe = pe_of(g, M, mf, sec) * china * lev
        if t in MEMORY:
            e_ntm = mid_cycle(D0); g = TERM_G; pe = clamp(M * 0.75, 8.0, 15.0)
            if not e_ntm or e_ntm <= 0: out[key] = None; continue
        cap = sec[0] * china
        k = yrs_between(today, D0)
        lr = low_r ** (1 + 0.5 * k); hr = high_r ** (1 + 0.5 * k)
        cases = dict(bear=pe * 0.75 * e_ntm * lr + nc_ps, base=pe * e_ntm + nc_ps,
                     bull=min(pe * 1.15, cap * 1.15) * e_ntm * hr + nc_ps)
        cases = {c: max(0.0, v) for c, v in cases.items()}
        out[key] = dict(cases={c: sig(v) for c, v in cases.items()}, value=sig(cases["base"]),
                        eps_12m=sig(e_ntm), growth=round(g * 100, 1), pe=round(pe, 1),
                        beyond_consensus=(next_year(D0) > consensus_end + timedelta(days=60)))
    if not out.get("today"): return None, "next-12-month earnings are not positive"
    base_conf = "high" if (n_an >= 10 and t not in MEMORY and t not in CHINA) else "medium" if n_an >= 4 else "low"
    if any("two yearly estimates" in n for n in notes): base_conf = "low"
    out["today"]["confidence"] = base_conf
    for key in ("jan2028", "jan2029"):
        if out.get(key):
            c = base_conf if not out[key]["beyond_consensus"] else conf_step(base_conf)
            if key == "jan2029": c = conf_step(c)
            out[key]["confidence"] = c
    yt = y["fetched_at"][:10]; nqt = ((o.get("nasdaq") or {}).get("fetched_at") or "")[:10]
    for e, v in pts:
        ins.append(dict(label=f"Profit per share, fiscal year ending {fmt_d(e)} ({src})",
                        value=f"average {v['avg']:g}, low {v.get('low')}, high {v.get('high')} ({v.get('n')} analysts)", as_of=yt if src == "Yahoo Finance" else nqt))
    for e, g in later:
        ins.append(dict(label=f"Analysts' profit growth to fiscal year ending {fmt_d(e)} (Nasdaq)", value=f"{g*100:+.0f}%", as_of=nqt))
    ins.append(dict(label="Analyst estimates run out after", value=fmt_d(consensus_end) + "; after that growth fades to 6% a year over 5 years", as_of=yt))
    ins.append(dict(label="Share dilution", value=dnote, as_of=((o.get("series") or {}).get("fetched_at") or "")[:10]))
    ins.append(dict(label="Profit margin used for the multiple", value=f"{mnote} → ×{mf:.2f}", as_of=yt))
    secl = f"{sec[3]} business: multiple capped at {sec[0]}×"
    if sec[1] != 1: secl += f", ×{sec[1]:.2f} sector adjustment"
    if china != 1: secl += "; ×0.70 China discount"
    ins.append(dict(label="Sector", value=secl, as_of=yt))
    ins.append(dict(label="Cash and debt", value=ncnote, as_of=yt))
    if t in MEMORY:
        ins.append(dict(label="Boom-and-bust adjustment", value="memory-chip profits swing hugely, so the value uses the average profit per share of the last 4 reported years and the next 2 estimated years, at 75% of the market multiple (at most 15×)", as_of=yt))
        plain = (f"Memory-chip profits swing from boom to bust, so we use its average profit across the last 4 years and the next 2 "
                 f"(about {money(out['today']['eps_12m'], cur)} a share) at about {out['today']['pe']:.0f} times, below the market's {M:.0f} times.")
        return dict(kind="earnings", out=out, inputs=ins, notes=notes, plain=plain, n_analysts=n_an), None
    plain = (f"Analysts expect about {money(out['today']['eps_12m'], cur)} a share of profit over the next 12 months, growing about "
             f"{out['today']['growth']:.0f}% a year after that. A fair price for that growth in a {sec[3]} business is about "
             f"{out['today']['pe']:.0f} times profit (the whole market trades at about {M:.0f} times).")
    return dict(kind="earnings", out=out, inputs=ins, notes=notes, plain=plain, n_analysts=n_an), None

def m_sales(t, o, price, cur, M, fx, today):
    y = o["yahoo"]; tr = {x["period"]: x for x in y.get("trend") or []}
    sec = sector_of(t, y.get("industry"))
    margin, mwhy = MARGIN_OVERRIDE.get(t, (sec[2], f"a normal profit margin for a {sec[3]} company"))
    pts = []
    for p in ("0y", "+1y"):
        x = tr.get(p)
        if x and x["rev"].get("avg") and x.get("end"): pts.append((date.fromisoformat(x["end"]), x["rev"]))
    if len(pts) < 2: return None, "no analyst revenue estimates for two years"
    yfin = y.get("financial_currency") or cur
    shares = y.get("shares")
    if not shares: return None, "share count not available"
    d, dnote = dilution(o)
    d = clamp(d, 0.0, 0.10)
    path, n_known = build_path([(e, v["avg"]) for e, v in pts], [], 0.0, date(2031, 12, 31))
    nc = to_cur((y.get("cash") or 0) - (y.get("debt") or 0), yfin, cur, fx)
    last = pts[-1][1]
    low_r = min((last.get("low") or last["avg"]) / last["avg"], 0.9); high_r = clamp((last.get("high") or last["avg"]) / last["avg"], 1.0, 1.5)
    out = {}
    for key, D in DATES.items():
        D0 = today if D is None else D
        r_ntm = window_value(path, D0); r_fwd = window_value(path, date(D0.year + 2, D0.month, D0.day))
        if not r_ntm: out[key] = None; continue
        g = (r_fwd / r_ntm) ** 0.5 - 1
        pe = pe_of(g, M, 1.0, sec)
        k = yrs_between(today, D0)
        sh = shares * (1 + d) ** k
        rev = to_cur(r_ntm, yfin, cur, fx)
        def val(mg, pm, rr):
            return max(0.0, (rev * rr * mg * pm * 0.75 + nc) / sh)
        lr = low_r ** (1 + 0.5 * k); hr = high_r ** (1 + 0.5 * k)
        cases = dict(bear=val(margin * 0.6, pe * 0.75, lr), base=val(margin, pe, 1.0), bull=val(margin * 1.2, min(pe * 1.15, sec[0] * 1.15), hr))
        out[key] = dict(cases={c: sig(v) for c, v in cases.items()}, value=sig(cases["base"]),
                        revenue_12m=sig(rev), growth=round(g * 100, 1), pe=round(pe, 1), confidence="low")
    if not out.get("today"): return None, "no forward revenue"
    yt = y["fetched_at"][:10]
    ins = [dict(label=f"Revenue, fiscal year ending {fmt_d(e)} (Yahoo Finance)", value=f"average {money(v['avg']/1e9, yfin)}B, low {money((v.get('low') or 0)/1e9, yfin)}B, high {money((v.get('high') or 0)/1e9, yfin)}B ({v.get('n')} analysts)", as_of=yt) for e, v in pts]
    ins += [dict(label="Normal profit margin assumed", value=f"{margin*100:.0f}%: {mwhy}", as_of=yt),
            dict(label="Not-yet-profitable haircut", value="25% off, because the profit is not there yet", as_of=yt),
            dict(label="Cash and debt", value=f"{'net cash' if nc >= 0 else 'net debt'} {money(abs(nc)/1e9, cur)}B, counted in full", as_of=yt),
            dict(label="Share dilution", value=dnote + (" (applied to future share counts)" if d else ""), as_of=((o.get('series') or {}).get('fetched_at') or '')[:10])]
    plain = (f"It doesn't make a steady profit yet, so we value its sales: about {money(out['today']['revenue_12m']/1e9, cur)}B over the next 12 months, "
             f"as if it earned a normal {margin*100:.0f}% margin, at about {out['today']['pe']:.0f} times that profit, minus 25% because the profit isn't there yet, then adjusted for cash and debt.")
    return dict(kind="sales", out=out, inputs=ins, notes=[], plain=plain), None

PART_MARGIN = {
    "Automotive (sales, leasing, credits)": (0.07, "carmakers' normal profit margin"),
    "Energy generation and storage": (0.12, "battery-storage business with ~30% gross margin"),
    "Services and other": (0.05, "service, used cars, charging, insurance: low margin"),
    "Connectivity (Starlink consumer, enterprise and government)": (0.30, "satellite internet with high margins"),
    "Space (launch services, launch and development)": (0.12, "launch and defense contracting"),
    "SI (X advertising, Grok, SI solutions and infrastructure, Cursor)": (0.10, "advertising and AI services, mixed margins"),
}
def m_parts(t, price, cur, M, today):
    from fair_values import SOTP
    c = SOTP[t]; shares = c["shares"]
    cash = sum(v for k, v in c["cash"]); debt = sum(v for k, v in c["debt"]); nc = (cash - debt) * 1e6
    parts = []
    for seg in c["segs"]:
        name, fy, m9a, m9b = seg[0], seg[1], seg[2], seg[3]
        ttm = (fy + m9b - m9a) * 1e6; g = m9b / m9a - 1 if m9a else 0.0
        mg, why = PART_MARGIN.get(name, (0.10, "default"))
        parts.append(dict(name=name, ttm=ttm, g=g, margin=mg, why=why))
    out = {}
    for key, D in DATES.items():
        D0 = today if D is None else D
        k = yrs_between(today, D0)
        tot = {"bear": 0.0, "base": 0.0, "bull": 0.0}; detail = []
        for p in parts:
            g1 = clamp(p["g"], -0.05, 0.25)
            rev = p["ttm"]; gg = g1; yrs_left = k + 0.5; j = 0
            while yrs_left > 1e-9:
                step = min(1.0, yrs_left); rev *= (1 + gg) ** step; yrs_left -= step; j += 1
                gg = g1 + (TERM_G - g1) * min(1.0, j / (FADE_YEARS - 1))
            pe = pe_of(gg, M, 1.0, (30, 1.0))
            tot["bear"] += rev * p["margin"] * 0.7 * pe * 0.75
            tot["base"] += rev * p["margin"] * pe
            tot["bull"] += rev * p["margin"] * 1.3 * min(pe * 1.15, 34.5)
            detail.append(f"{p['name'].split(' (')[0]}: {money(rev/1e9)}B sales × {p['margin']*100:.0f}% margin × {pe:.0f}×")
        cases = {cc: max(0.0, (v + nc) / shares) for cc, v in tot.items()}
        out[key] = dict(cases={cc: sig(v) for cc, v in cases.items()}, value=sig(cases["base"]), parts=detail,
                        confidence="medium" if key == "today" else "low")
    ins = [dict(label=f"{p['name']} (filed, trailing 12 months)", value=f"{money(p['ttm']/1e9)}B, growing {p['g']*100:+.0f}% (9 months vs 9 months); normal margin {p['margin']*100:.0f}%: {p['why']}", as_of="filings: " + c["filings"]) for p in parts]
    ins.append(dict(label="Cash and investments minus debt", value=f"{money(nc/1e9)}B, counted in full", as_of="latest 10-Q"))
    ins.append(dict(label="Shares", value=c["shares_note"], as_of="latest 10-Q"))
    ins.append(dict(label="Not in the value", value=c["opt_label"] + ". " + c["opt_note"], as_of=""))
    bets = c["opt_label"].replace("Optionality: ", "")
    plain = ("Sum of the parts: each business it reports today is valued on its own sales, a normal profit margin for that kind of business and a fair multiple for its growth, then cash is added. "
             f"Future bets ({bets}) are not in the number.")
    return dict(kind="parts", out=out, inputs=ins, notes=[], plain=plain), None

def m_cash(t, o, price, cur, fx):
    y = o["yahoo"]; shares = y.get("shares")
    if not shares: return None, "no share count"
    nc = to_cur((y.get("cash") or 0) - (y.get("debt") or 0), y.get("financial_currency") or cur, cur, fx)
    v = max(0.0, nc / shares)
    out = {"today": dict(cases={"bear": sig(v * 0.7), "base": sig(v), "bull": sig(v)}, value=sig(v), confidence="low"),
           "jan2028": None, "jan2029": None}
    ins = [dict(label="Cash minus debt", value=f"{money(nc/1e6)}M ÷ {shares/1e6:,.0f}M shares = {money(v)} a share", as_of=y["fetched_at"][:10])]
    plain = "Almost no sales yet and losses ahead, so the only solid value is its cash minus debt per share. There isn't enough data for a 2028 or 2029 estimate."
    return dict(kind="cash", out=out, inputs=ins, notes=[], plain=plain), None

HOUSE = {}
HOUSE_NOTE = {
    "CLS": "Dec 13 house review said about $268 (bear $150 / base $266 / bull $396, with 2027 profit cut to about $19 a share at 14 times). The formula already lowers the multiple for CLS's thin margins and builds its bear case on 80% of analysts' profit, so the formula number is the one used everywhere.",
    "NU": "Dec 13 house review said about $15.50. The formula number is the one used everywhere.",
    "FIX": "Dec 13 house review said about $1,400. The formula number is the one used everywhere.",
    "KTOS": "Dec 13 house review said about $30. The formula number is the one used everywhere.",
    "CEG": "Dec 13 house review said about $270. The formula number is the one used everywhere.",
}
def load_house(dirp):
    try: pc = json.load(open(os.path.join(dirp, "plan-config.json")))
    except Exception: return
    for n in pc.get("new_names") or []:
        s = str(n.get("house_fv") or n.get("fv") or "")
        try: HOUSE[n["t"]] = float(s.replace("~", "").replace("$", "").replace(",", ""))
        except Exception: pass

def apply_house_overrides(V, dirp, today, stamp, done_ref, nd_ref):
    """Explicit house valuations persist across every rebuild. Earlier house notes remain informational."""
    path = os.path.join(dirp, "fv-house-overrides.json")
    if not os.path.exists(path):
        return
    with open(path) as f:
        overrides = json.load(f)["names"]
    for t, h in overrides.items():
        e = V["names"].get(t)
        if e is None:
            raise ValueError(f"house override for {t}: ticker missing from values.json")
        for key in ("today", "jan2028", "jan2029"):
            cs = h.get(key)
            if cs is None and key != "today":
                continue  # The review stated no value for this horizon; keep the formula estimate.
            cs = cs or {}
            vals = [cs.get(k) for k in ("bear", "base", "bull")]
            if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or x <= 0 for x in vals) or not vals[0] <= vals[1] <= vals[2]:
                raise ValueError(f"house override for {t}: invalid {key} cases")
        price = e.get("price")
        old = e.get("fv3") or {}
        old_targets = e.get("targets") or {}
        formula = None
        if old.get("method") == "house":
            formula = (old.get("house_review") or {}).get("formula")
        elif old.get("status") == "ok":
            formula = dict(fair_value=e.get("fair_value"), cases=e.get("cases"),
                           jan2028=(old_targets.get("jan2028") or {}).get("value"),
                           jan2029=(old_targets.get("jan2029") or {}).get("value"),
                           plain=old.get("plain"))
        tc = dict(h["today"])
        worth = h.get("worth_today", tc["base"])
        if isinstance(worth, bool) or not isinstance(worth, (int, float)) or not math.isfinite(worth) or not tc["bear"] <= worth <= tc["bull"]:
            raise ValueError(f"house override for {t}: invalid worth_today")
        e.update(fair_value=worth, base=tc["base"], low=tc["bear"], high=tc["bull"],
                 cases=tc, weights=dict(h.get("weights") or HEAD), reason=None,
                 pct_vs_value=round((price / worth - 1) * 100, 1) if price else None)
        e.pop("stale", None)
        targets = {}
        note = f"{h['date_label']} house review governs: Worth Today {money(worth)} "
        if "worth_today" in h:
            note += f"(probability-weighted; bear {money(tc['bear'])} / base {money(tc['base'])} / bull {money(tc['bull'])})"
        else:
            note += f"(bear {money(tc['bear'])} / bull {money(tc['bull'])})"
        formula_horizons = []
        for key, label in (("jan2028", "Jan 2028"), ("jan2029", "Jan 2029")):
            if h.get(key) is None:
                prev = old_targets.get(key)
                if prev and prev.get("value") is not None:
                    targets[key] = dict(prev)
                    targets[key]["source"] = "formula"
                    note += f", {label} {money(prev['value'])} (formula; not stated in the house review)"
                else:
                    targets[key] = dict(status="not enough data")
                    note += f", {label} not stated in the house review"
                formula_horizons.append(label)
                continue
            cs = dict(h[key]); detail = h.get(key + "_detail") or {}
            ret = cagr(cs["base"], price, yrs_between(today, DATES[key]))
            targets[key] = dict(value=cs["base"], cases=cs, confidence=(old_targets.get(key) or {}).get("confidence") or "medium",
                                yearly_return_pct=ret, yearly_return_base_pct=ret,
                                pe=detail.get("pe"), growth_pct=None, eps_12m=detail.get("eps_12m"),
                                revenue_12m=None, parts=None)
            note += f", {label} {money(cs['base'])}"
        e["targets"] = targets
        note += "."
        notes = []
        if formula and formula.get("fair_value") is not None:
            note += f" The formula, for comparison only, gives {money(formula['fair_value'])} today."
            label_cmp = "Formula comparison (today not used)" if formula_horizons else "Formula comparison (not used)"
            notes.append(f"{label_cmp}: today {money(formula['fair_value'])}" +
                         "".join(f"; {label} {money(formula[k])}" for k, label in (("jan2028", "Jan 2028"), ("jan2029", "Jan 2029")) if formula.get(k) is not None) + ".")
        hr = dict(value=worth, note=note, governs="house", date=h["date"],
                  source=h.get("source"), cases=tc,
                  jan2028=dict(h["jan2028"]) if h.get("jan2028") is not None else None,
                  jan2029=dict(h["jan2029"]) if h.get("jan2029") is not None else None,
                  formula=formula)
        if formula_horizons:
            hr["formula_horizons"] = formula_horizons
        if "worth_today" in h:
            hr["weighted"] = True
        e["fv3"] = dict(status="ok", method="house", plain=h["method"], notes=notes,
                        inputs_as_of=h["date_label"], computed_et=stamp, market_pe=old.get("market_pe"),
                        confidence_today=old.get("confidence_today") or "medium", today_detail=dict(h.get("today_detail") or {}),
                        house_review=hr)
        e["method"] = h["method"]
        e["value_as_of"] = stamp
        e["confidence"] = e.get("confidence") or "medium"
        e["fv_confidence"] = e.get("fv_confidence") or "medium"
        e["fv_confidence_why"] = "Dated house review of company financials and earnings projections."
        e["source"] = f"Conviction house review ({h['date_label']}); fv-house-overrides.json."
        inputs = []
        for key, label in (("today", "House value today"), ("jan2028", "House value Jan 2028"), ("jan2029", "House value Jan 2029")):
            if h.get(key) is not None:
                inputs.append(dict(label=label, value=f"bear {money(h[key]['bear'])}, base {money(h[key]['base'])}, bull {money(h[key]['bull'])}", as_of=h["date"]))
            else:
                tg = targets[key]
                cs = tg.get("cases")
                val = (f"bear {money(cs['bear'])}, base {money(cs['base'])}, bull {money(cs['bull'])}") if cs else "Not enough data"
                inputs.append(dict(label=label.replace("House value", "Formula value"), value=val + ". The house review gave no estimate for this date.", as_of=stamp))
        e["inputs"] = inputs
        if t in nd_ref:
            nd_ref.remove(t)
        if t not in done_ref:
            done_ref.append(t)

def main():
    a = sys.argv[1:]
    dirp = a[a.index("--dir") + 1] if "--dir" in a else HERE
    vp = os.path.join(dirp, "values.json"); V = json.load(open(vp))
    I = json.load(open(os.path.join(dirp, "fv-inputs.json")))
    q = (I.get("market") or {}).get("quotes") or {}
    spy_pe = (q.get("SPY") or {}).get("trailing_pe")
    if not spy_pe:
        if os.path.exists(os.path.join(dirp, "fv-house-overrides.json")):
            apply_house_overrides(V, dirp, now().date(), fmt_et(now()), [], [])
            json.dump(V, open(vp, "w"), indent=1, ensure_ascii=False)
            print("fv3: no market P/E; house overrides applied, other values unchanged")
        else:
            print("fv3: no market P/E; values unchanged")
        return 1
    M = spy_pe / (1 + MKT_G)
    fx = {k: (v or {}).get("price") for k, v in q.items()}
    load_house(dirp)
    today = now().date(); stamp = fmt_et(now())
    done, nd = [], []
    for t, o in (I.get("names") or {}).items():
        e = V["names"].get(t)
        if not e: continue
        price = e.get("price"); cur = "KRW" if t == "SKHY" else "USD"
        res, why = None, None
        if t in KEPT:
            why = o.get("skip") or "kept"
        elif t in PARTS:
            res, why = m_parts(t, price, cur, M, today)
        elif "yahoo" in o:
            y = o["yahoo"]; tr = {x["period"]: x for x in y.get("trend") or []}
            revs = [((tr.get(p) or {}).get("rev") or {}).get("avg") for p in ("0y", "+1y")]
            rev1 = to_cur(revs[1] or revs[0] or 0, y.get("financial_currency") or cur, cur, fx) or 0
            try:
                r1, w1 = m_earnings(t, o, price, cur, M, fx, today)
            except Exception as _ex:  # Dec 27, 2026: one bad input (ZS) crashed the whole run and dropped every Jan 2028/2029 estimate
                r1, w1 = None, f"earnings method error on current inputs ({_ex.__class__.__name__}); valued on sales instead"
            thin = r1 is not None and (y.get("net_margin") or 0) < 0 and (r1["out"]["today"]["eps_12m"] * (y.get("shares") or 0)) < 0.05 * max(rev1, 1)
            if r1 is not None and not thin: res = r1
            elif rev1 >= 50e6: res, why = m_sales(t, o, price, cur, M, fx, today)
            else: res, why = m_cash(t, o, price, cur, fx)
            if res is None and r1 is not None: res = r1
            if res is None and why is None: why = w1
        else:
            why = o.get("skip") or o.get("yahoo_error") or "no inputs"
        if res is None:
            e["fv3"] = dict(status="not enough data", why=why, computed_et=stamp,
                            plain=f"Not enough data for the new formula: {why}. The earlier value is kept and there is no 2028 or 2029 estimate.")
            e["targets"] = {"jan2028": {"status": "not enough data"}, "jan2029": {"status": "not enough data"}}
            nd.append(t); continue
        if res is not None and price and res["out"]["today"].get("value") and any("two yearly estimates" in n for n in (res.get("notes") or [])) \
                and not (1/3 <= price / res["out"]["today"]["value"] <= 3):
            why = "the analyst estimates on file disagree with each other and the result is more than 3x away from the price, so it is not trusted"
            for _k in ("fair_value", "low", "high", "base", "cases", "pct_vs_value"): e[_k] = None
            e["method"] = "Not enough data: the analyst estimates on file disagree with each other, so no fair value is shown."
            e["fv3"] = dict(status="not enough data", why=why, computed_et=stamp,
                            plain=f"Not enough data for the new formula: {why}. No fair value or 2028/2029 estimate is shown.")
            e["targets"] = {"jan2028": {"status": "not enough data"}, "jan2029": {"status": "not enough data"}}
            nd.append(t); continue
        out = res["out"]; tv = out["today"]
        # Market and formula more than 2x apart (either way): say so and treat every value as low confidence
        if price and tv.get("value") and (price / tv["value"] > 2.0 or price / tv["value"] < 0.5):
            for _k in ("today", "jan2028", "jan2029"):
                if out.get(_k): out[_k]["confidence"] = "low"
            res["notes"] = list(res.get("notes") or []) + ["Today's price and this value are more than 2x apart, so the market sees something this formula does not (or the reverse). Treat it with caution."]
        if "fv_prev_method" not in e:
            e["fv_prev_method"] = dict(fair_value=e.get("fair_value"), low=e.get("low"), method=e.get("method"), as_of=e.get("value_as_of"))
        e["fair_value"] = tv["value"]; e["base"] = tv["cases"]["base"]; e["low"] = tv["cases"]["bear"]; e["high"] = tv["cases"]["bull"]
        e["cases"] = tv["cases"]; e["weights"] = HEAD
        e["pct_vs_value"] = round((price / tv["value"] - 1) * 100, 1) if price and tv["value"] else None
        e["confidence"] = "medium" if tv["confidence"] in ("high", "medium") else "low"
        e["fv_confidence"] = "high" if tv["confidence"] in ("high", "medium") and res["kind"] in ("earnings", "parts") else "low"
        e["fv_confidence_why"] = {"earnings": "Analysts' earnings estimates with a growth- and margin-based multiple.", "parts": "Sum of the parts from filed segment revenue.",
                                  "sales": "Not yet profitable: valued on sales with an assumed normal margin.", "cash": "Pre-revenue: cash only."}[res["kind"]]
        tg = {}
        for key in ("jan2028", "jan2029"):
            x = out.get(key)
            if not x: tg[key] = dict(status="not enough data"); continue
            yrs = yrs_between(today, DATES[key])
            tg[key] = dict(value=x["value"], cases=x["cases"], confidence=x.get("confidence", "low"),
                           yearly_return_pct=cagr(x["value"], price, yrs), yearly_return_base_pct=cagr(x["cases"]["base"], price, yrs),
                           pe=x.get("pe"), growth_pct=x.get("growth"), eps_12m=x.get("eps_12m"), revenue_12m=x.get("revenue_12m"), parts=x.get("parts"))
        e["targets"] = tg
        hv = HOUSE.get(t)
        e["fv3"] = dict(status="ok", method=res["kind"], plain=res["plain"], notes=res["notes"], inputs_as_of=I.get("fetched_et"),
                        computed_et=stamp, market_pe=round(M, 1), confidence_today=tv["confidence"],
                        today_detail={k: tv.get(k) for k in ("eps_12m", "revenue_12m", "growth", "pe", "parts") if tv.get(k) is not None},
                        house_review=(dict(value=hv, note=HOUSE_NOTE.get(t, "House review on file. The formula number is the one used everywhere."), governs="formula") if hv else None))
        e["method"] = res["plain"]; e["inputs"] = res["inputs"]; e["value_as_of"] = stamp
        e["source"] = "Yahoo Finance and Nasdaq analyst estimates and company financials (inputs " + (I.get("fetched_et") or "") + "); SEC filings for sum-of-the-parts names."
        done.append(t)
    apply_house_overrides(V, dirp, today, stamp, done, nd)
    V["fv3_about"] = ("Stocks: fv3.py gives Fair value today, a Jan 2028 estimate and a Jan 2029 estimate, each a bear/base/bull range "
                      "headline = the base case (bear/base/bull range kept; Option B, Dec 17, 2026). Inputs: fv-inputs.json (weekly); fv-house-overrides.json supplies house valuations that govern for the names listed there. Recomputed against live prices on every refresh.")
    V["fv3_computed_et"] = stamp; V["fv3_market_pe"] = round(M, 1); V["fv3_inputs_et"] = I.get("fetched_et")
    json.dump(V, open(vp, "w"), indent=1, ensure_ascii=False)
    print(f"fv3: {len(done)} stocks valued, not enough data: {nd} | market multiple {M:.1f}x")
    return 0

if __name__ == "__main__":
    sys.exit(main())
