#!/usr/bin/env python3
"""Top 25 "should make us money if we buy now" ranker for the Charts page.

Reads only JSON already in this folder (no secrets, no network):
  engine.json, ranking.json, plans.json, values.json, maxbuy-labels.json, focus.json
Writes buynow-rank.json next to them.

Called automatically by:
  - engine/run_all.py --stage   (every book + engine refresh; refresh_orch.py commits the output)
  - ranking/publish.py          (the Sunday weekly rescore publish)
Run by hand:  python3 buynow_rank.py [--dir DIR]

Points (higher = better, deterministic):
  Max Buy live          +30   engine says rung 1 / an add is due (act mbbuy), or a confirmed
                              Gemini weekly Max Buy printed on the latest closed week and the
                              name passes the gate. Only these are "buy now"; everyone else waits.
  Conviction score      0-40  ranking.json score x 0.4 (missing = 50 -> 20, flagged)
  Fair-value discount  -15..+15  20 points per 100% under/over values.json fair value, capped;
                              low-confidence values (crypto etc.) count half. Missing = 0, flagged.
  Entry vs cut          0-10  up to 6 for price at/under the planned buy 1 (0 when 20%+ above it),
                              up to 4 for room above the weekly-close cut (0 at <=5%, full at >=15%).
                              Unpriced buy 1 = 3 (neutral); no cut = 2 (neutral); flagged.
  Future return        -5..+10  (Dec 17, 2026) 1/3 Jan 2028 + 2/3 Jan 2029 yearly returns implied by the Jan 2028 and Jan 2029
                              estimates in values.json (fv3.py), 1 point per 6% a year, capped; low-confidence
                              estimates count half; no estimate = 0 (neutral), flagged.
  Gate penalty          -5 each  non-core names: fails the gate; score under 60; not on the
                              scored board at all (gate unknown).
"""
import json, os, sys
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
ACTIVE = {"planned", "armed", "partially filled"}
TOP_N = 25
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rr_rule  # 1% risk + 3:1 guideposts (Pablo t1806u/t1807u)
ALIAS = {"SPX": "SPX6900"}          # values/feeds ticker -> board ticker SPX6900


def load(d, name):
    try:
        with open(os.path.join(d, name)) as f:
            return json.load(f)
    except Exception:
        return None


def is_perp(e):
    s = " ".join(str(e.get(k) or "") for k in ("set_label", "set", "unit_label")).lower()
    return "perp desk" in s or "hl isolated" in s or e.get("unit_label") == "perp" or e.get("asset_type") == "perp"


def last_closed_friday(now):
    d = now.date()
    while d.weekday() != 4:
        d -= timedelta(days=1)
    if d == now.date() and now.hour < 16:
        d -= timedelta(days=7)
    return d


def last_crypto_close(now):
    d = now.date()
    while d.weekday() != 6:
        d -= timedelta(days=1)
    if d == now.date() and now.hour < 19:
        d -= timedelta(days=7)
    return d


def fmt_et(d):
    h = d.strftime("%I").lstrip("0") or "12"
    return f"{d.strftime('%b')} {d.day}, {d.year} {h}:{d.strftime('%M')} {d.strftime('%p')} ET"


def pct(v):
    return f"{abs(v)*100:.0f}%"


def money(v):
    if v is None:
        return "—"
    if v >= 1000:
        return f"${v:,.0f}"
    if v >= 1:
        return f"${v:,.2f}"
    if v >= 0.01:
        return f"${v:.4g}"
    if v <= 0:
        return f"${v:.2f}"
    return "$" + f"{v:.10f}".rstrip("0")[:10 + 1].rstrip(".")  # no 1e-05 notation


def build(d=HERE, now=None):
    now = now or datetime.now(ET)
    E = load(d, "engine.json") or {}
    R = load(d, "ranking.json") or {}
    P = load(d, "plans.json") or {}
    V = load(d, "values.json") or {}
    L = load(d, "maxbuy-labels.json") or {}
    F = load(d, "focus.json") or {}

    hidden = set(P.get("hidden_tickers") or []) | {"SUPER"}
    verdicts = F.get("verdicts") or {}
    efocus = E.get("focus") or {}
    enames = {n["t"]: n for n in (E.get("names") or [])}
    board = {}
    for b in R.get("board") or []:
        board[b["tk"]] = b
    vals = V.get("names") or {}
    # values.json stores the meme as SPX; the board ticker is SPX6900
    if "SPX6900" not in vals and "SPX" in vals:
        vals["SPX6900"] = vals["SPX"]
    if "SPX" not in vals and "SPX6900" in vals:
        vals["SPX"] = vals["SPX6900"]

    def focus(t):
        f = efocus.get(t) or (enames.get(t) or {}).get("focus")
        if not f and t == "SPX":
            f = efocus.get("SPX6900")
        if not f and t == "SPX6900":
            f = efocus.get("SPX")
        return f or {"tier": "plain", "verdict": verdicts.get(t)}

    def verdict(t):
        return verdicts.get(t) or (focus(t) or {}).get("verdict")

    charts = {e["ticker"] for e in P.get("entries") or []} - hidden
    universe, excluded = set(), []
    for t in sorted(charts | set(board)):
        if t in hidden:
            continue
        tier = (focus(t) or {}).get("tier")
        v = verdict(t)
        if tier in ("exit", "muted") or v in ("out", "drop"):
            excluded.append({"t": t, "why": "Exiting" if (tier == "exit" or v == "out") else "Dropped"})
            continue
        b = board.get(t)
        if t not in charts and not (b and (b.get("held") or "").strip()):
            continue
        universe.add(t)

    # plan levels per ticker (house, active only)
    rung1, cut, hold = {}, {}, {}
    addgate, cut_txt = {}, {}   # 2026-12-15: buy-side gates (e.g. TAO $160) are add lines, not sell lines
    for e in P.get("entries") or []:
        t = e.get("ticker")
        if t not in universe or e.get("status") not in ACTIVE or is_perp(e) or e.get("chart") is False:
            continue
        price = e.get("price")
        if e.get("kind") in ("buy_rung", "rebuy_rung") and isinstance(e.get("defer"), dict) and e["defer"].get("state") == "on_hold":
            hold[t] = e["defer"]   # owner put the buy on hold (plans.py entry); the Max Buy itself stays valid
        if e.get("kind") in ("buy_rung", "rebuy_rung"):
            p = price if price not in (None, "") else e.get("mb_close")
            if p not in (None, ""):
                rung1[t] = max(rung1.get(t) or 0, float(p))
            else:
                rung1.setdefault(t, None)
        elif e.get("kind") == "kill_line" and price not in (None, "") and e.get("cut_mode") != "last_resort":
            # 2026-12-09: F80 last-resort lines (80% under average cost) are not kill lines; they do not set the cut/R:R
            txt = f"{e.get('trigger') or ''} {e.get('notes') or ''}".lower()
            if "weekly close" in txt or "weekly-close" in txt or (e.get("close_basis") == "weekly" and "daily close" not in txt):
                # Scoring is unchanged: every weekly-close line still sets the cut used for points and the Max Buy block.
                # Buy-side gates (TAO $160 add gate, WATCH ONLY ladder-void lines) are remembered so the reason
                # text never calls them a sell line.
                if "buy-side" in txt or "watch only" in txt or "add gate" in txt:
                    addgate[t] = max(addgate.get(t, 0), float(price))
                if float(price) >= cut.get(t, 0):
                    cut[t] = float(price); cut_txt[t] = txt

    # confirmed Max Buy prints on the latest closed week
    stock_wk, crypto_wk = last_closed_friday(now), last_crypto_close(now)
    fresh = {}
    for p in L.get("prints") or []:
        if not p.get("confirmed"):
            continue
        try:
            we = datetime.strptime(p["week_end"], "%Y-%m-%d").date()
        except Exception:
            continue
        t = "SPX6900" if p["t"] in ("SPX", "SPX6900") else p["t"]
        cls = (board.get(t) or {}).get("cls") or (enames.get(t) or {}).get("cls") or "stock"
        latest = crypto_wk if cls == "crypto" else stock_wk
        if latest - timedelta(days=6) <= we <= latest:
            if t not in fresh or we > fresh[t]["we"]:
                fresh[t] = {"we": we, "close": p.get("close")}

    # 2026-12-09 playbook fix: a Gemini weekly Max Buy stays live until Gemini prints an exit label (Pablo Dec 8, playbook
    # adopted Dec 9). Before this, only a print on the latest closed week counted, so a live run like POWL (Max Buy Nov 6, no
    # exit label) scored 0 Max Buy points. Carry exact-dated live Max Buys from the label log (maxbuy-labels.json live_max_buy).
    for t0, lm in (L.get("live_max_buy") or {}).items():
        t = "SPX6900" if t0 in ("SPX", "SPX6900") else t0
        if t in fresh or lm.get("confidence") != "exact" or not lm.get("latest_max_buy_week_end") or lm.get("latest_max_buy_price") in (None, ""):
            continue
        try:
            we = datetime.strptime(lm["latest_max_buy_week_end"], "%Y-%m-%d").date()
        except Exception:
            continue
        fresh[t] = {"we": we, "close": lm.get("latest_max_buy_price"), "carried": True}

    risk = rr_rule.book_risk(d)
    pe_by = {}
    for e in P.get("entries") or []:
        pe_by.setdefault(e.get("ticker"), []).append(e)
    rows = []
    for t in sorted(universe):
        b = board.get(t) or {}
        en = enames.get(t) or {}
        f = focus(t) or {}
        v = verdict(t)
        core = v in ("core", "hold")
        flags, bits = [], []
        px = en.get("px") or b.get("px")
        px = float(px) if px not in (None, "") else None
        score = b.get("score")
        gate = b.get("gate_pass") if "gate_pass" in b else None

        # (1) Max Buy live
        live, mb_note = False, None
        gate_ok = core or (gate is not False and (score is None or score >= 60))
        if en.get("act") == "mbbuy":
            live = True
            mb = (en.get("recipe") or {}).get("mb") or {}
            fr = fresh.get(t)
            if fr:
                mb_note = f"Max Buy live (week of {fr['we'].strftime('%b')} {fr['we'].day}, close {money(fr['close'])})"
            else:
                mb_note = f"Max Buy live (close {money(mb.get('close'))})" if mb.get("close") else "Max Buy live, rung 1 due"
        elif t in fresh:
            fr = fresh[t]
            wk = f"{fr['we'].strftime('%b')} {fr['we'].day}"
            if gate_ok and not (px and cut.get(t) and px < cut[t]):
                live = True
                mb_note = f"Max Buy live (week of {wk}, close {money(fr['close'])}" + ("; still live, no Gemini exit label since)" if fr.get("carried") else ")")
            else:
                mb_note = f"Max Buy printed week of {wk} but blocked by the gate"
        p_mb = 30 if live else 0

        # (2) score
        if score is None:
            p_sc = 20.0
            flags.append("no Conviction score (neutral)")
        else:
            p_sc = round(float(score) * 0.4, 1)

        # (3) fair value
        val = vals.get(t) or {}
        fv = val.get("fair_value")
        conf = (val.get("confidence") or "").lower()
        disc = None
        if fv is not None and px:
            disc = (1 - px / float(fv)) if float(fv) > 0 else -9.99   # +0.30 = 30% under fair value; a $0 value counts as max overvalued
            w = 0.5 if conf == "low" else 1.0
            p_fv = round(max(-15.0, min(15.0, disc * 20)) * w, 1)
            if conf == "low":
                flags.append("fair value low-confidence (half weight)")
        else:
            p_fv = 0.0
            flags.append("no fair value (neutral)")

        # (3b) future return from the Jan 2028 / Jan 2029 estimates (fv3.py)
        tg = val.get("targets") or {}
        r28 = (tg.get("jan2028") or {}).get("yearly_return_pct"); r29 = (tg.get("jan2029") or {}).get("yearly_return_pct")
        if px and r28 is not None and r29 is not None:
            avg_ret = (r28 + 2 * r29) / 3
            wr = 0.5 if (tg.get("jan2029") or {}).get("confidence") == "low" and (tg.get("jan2028") or {}).get("confidence") == "low" else 1.0
            p_ret = round(max(-5.0, min(10.0, avg_ret / 6)) * wr, 1)
        else:
            p_ret = 0.0
            flags.append("no Jan 2028 / Jan 2029 estimate (neutral)")

        # (4) entry vs cut
        r1, c = rung1.get(t), cut.get(t)
        if px and r1:
            g = (px - r1) / px
            p_en = round(6 * (1 - max(0.0, min(g, 0.2)) / 0.2), 1)
        else:
            p_en = 3.0
            flags.append("buy 1 has no price yet (neutral)" if t in rung1 else "no buy plan (neutral)")
        if px and c:
            room = (px - c) / px
            p_cut = 0.0 if room <= 0.05 else round(4 * min(1.0, (room - 0.05) / 0.10), 1)
            if room <= 0:
                flags.append("price is under the weekly-close cut")
        else:
            p_cut = 2.0
            flags.append("no weekly-close cut (neutral)")

        # (5) gate penalty
        p_gate = 0
        if not core:
            if gate is False:
                p_gate -= 5
            if score is not None and score < 60:
                p_gate -= 5
            if not b:
                p_gate -= 5
                flags.append("not on the scored board: gate unknown (-5)")

        total = round(p_mb + p_sc + p_fv + p_ret + p_en + p_cut + p_gate, 1)

        # reason line
        if mb_note:
            bits.append(mb_note)
        if score is not None:
            bits.append(f"score {score}")
        if disc is not None and float(fv) <= 0:
            bits.append("conservative fair value is $0" + (" (low conf.)" if conf == "low" else ""))
        elif disc is not None and conf == "low" and disc < -2:
            bits.append(f"model fair value ${float(fv):,.2f} is {px/float(fv):.1f}x under price: doesn't fit this name (low conf.)")
        elif disc is not None:
            bits.append(f"{pct(disc)} {'under' if disc >= 0 else 'over'} fair value" + (" (low conf.)" if conf == "low" else ""))
        if px and r1:
            g = (px - r1) / px
            bits.append("at buy 1" if g <= 0.005 else f"{pct(g)} above buy 1 {money(r1)}")
        g = addgate.get(t)
        c_is_gate = bool(c and g and abs(c - g) < 1e-9)
        if px and c and not c_is_gate:
            room = (px - c) / px
            ct = cut_txt.get(t, "")
            kind = "perp" if "perp" in ct else "put" if " put" in ct else "ladder" if "ladder" in ct else None
            if core and kind:
                bits.append(f"{kind} risk line {money(c)} is {pct(room)} {'below' if room >= 0 else 'above'} price "
                            f"(applies to the {kind} only; the core holding is never sold on it)")
            elif room >= 0:
                bits.append(f"cut {money(c)} is {pct(room)} below")
            else:
                bits.append(f"price is {pct(room)} under the {money(c)} weekly-close cut (exit if the week closes under it)")
        if px and g and c_is_gate:
            verb = "add" if core else "buy"
            if px < g:
                bits.append(f"{verb} only after a weekly close above {money(g)} ({pct((g - px) / px)} above price)")
            else:
                bits.append(f"{verb}s allowed while weekly closes stay above {money(g)} ({pct((px - g) / px)} below)")
        if not core and (gate is False or (score is not None and score < 60)):
            gn = " ".join(b.get("gate_notes") or []).lower()
            bits.append(("fails the gate (needs house review)" if "house review" in gn else "fails the gate") if gate is False else "score under 60")
        if not core and not b:
            bits.append("not scored yet")
        note = ""
        bn = f"{b.get('note') or ''} {f.get('why') or ''}"
        if "no-add" in bn.lower() or "no adds" in bn.lower():
            note = (b.get("note") or f.get("why") or "").strip()
        elif (b.get("action") or "").lower().startswith("hold, no adds"):
            note = "Rescore action: Hold, no adds"
        if note:
            bits.append(note)

        status = "buy" if live else "wait"
        label = "Buy now: confirmed weekly Max Buy" if live else "Waiting for weekly Max Buy"
        if live and t in hold:
            status = "hold"
            label = "Max Buy valid, buy on hold: " + (hold[t].get("short") or "owner hold")
            bits.insert(0, "ON HOLD: " + (hold[t].get("short") or "owner hold"))
        cls_ = b.get("cls") or (en.get("cls")) or "stock"
        entry = float(r1) if (live and r1) else px
        tgt, tsrc = (None, None)
        if entry and c and entry > c:
            tgt, tsrc = rr_rule.first_target(t, entry, pe_by.get(t, []), fv, d, cls_ == "crypto")
        gp = rr_rule.guideposts(live, mb_note, score, gate, core, px, fv, conf, entry, c, tgt, tsrc, risk,
                                hold=hold.get(t) if live else None, cls=cls_)
        # Top 25 eligibility (Pablo t1814u / t1914u): house "no" names are left out
        # entirely; a failed gate without a Max Buy keeps non-core names out; scores
        # under 60 are out even for core names.
        hv = b.get("house") or {}
        house_no = (not core) and ("house: pass" in (b.get("seat") or "").lower() or hv.get("own") is False)
        gate_no = (not core) and gate is False and not live
        score_no = score is not None and score < 60
        if house_no:
            top_block = "house said no" + (f" ({hv.get('verdict')})" if hv.get("verdict") else "")
        elif gate_no:
            top_block = "fails gate"
        elif score_no:
            top_block = "below the 60 gate"
        elif score is None:
            top_block = "not scored (60+ needed)"
        else:
            top_block = None
        rows.append({
            "top_eligible": top_block is None, "top_block": top_block,
            "entry": entry, "target": tgt, "target_src": tsrc, "rr": gp["rr"], "checks": gp["checks"],
            "house_call": gp["verdict"], "verdict_kind": gp["verdict_kind"], "weighed": gp["weighed"], "sizing": gp["sizing"],
            "t": t, "points": total, "status": status,
            "status_label": label, "hold": hold.get(t) if status == "hold" else None,
            "reason": " · ".join(bits),
            "tier": f.get("tier"), "verdict": v, "core": core, "in_charts": t in charts,
            "px": px, "score": score, "gate_pass": gate, "fair_value": fv, "fv_conf": conf or None,
            "buy1": r1, "cut": (None if c_is_gate else c), "add_gate": (g if c_is_gate else None),
            "parts": {"max_buy": p_mb, "score": p_sc, "fair_value": p_fv, "future_return": p_ret, "entry": p_en, "cut_room": p_cut, "gate": p_gate},
            "fv_cases": val.get("cases"), "fv_method": (val.get("fv3") or {}).get("method"),
            "fv2028": (tg.get("jan2028") or {}).get("value"), "ret2028": r28, "conf2028": (tg.get("jan2028") or {}).get("confidence"),
            "fv2029": (tg.get("jan2029") or {}).get("value"), "ret2029": r29, "conf2029": (tg.get("jan2029") or {}).get("confidence"),
            "flags": flags, "note": note or None,
        })

    rows.sort(key=lambda r: (not r["top_eligible"], -r["points"], -(r["score"] or 0), r["t"]))
    n_ok = 0
    for i, r in enumerate(rows, 1):
        if r["top_eligible"]:
            n_ok += 1
            r["rank"] = n_ok if n_ok <= TOP_N else None
        else:
            r["rank"] = None
            r["reason"] = f"Not ranked: {r['top_block']} · " + r["reason"]
        r["pos"] = i

    out = {
        "about": "Top 25 'should make us money if we buy now' ranking for the Charts page. Built by buynow_rank.py from engine.json, ranking.json, plans.json, values.json, maxbuy-labels.json and focus.json only. A ranked name without a live confirmed weekly Max Buy is WAITING, not a buy; a live Max Buy the owner put on hold (plans.py defer) is HOLD, not a buy. Nothing here places trades.",
        "as_of_et": fmt_et(now),
        "inputs": {
            "engine": E.get("as_of_et"), "ranking": R.get("as_of"), "values": V.get("updated_et"),
            "maxbuy_labels": L.get("updated_et"), "plans": P.get("updated_at"), "focus": F.get("updated_et"),
            "latest_closed_week": {"stocks": stock_wk.isoformat(), "crypto": crypto_wk.isoformat()},
        },
        "formula": [
            "A confirmed Gemini weekly Max Buy on a closed week is worth 30 points, and only those names count as a buy now (house rule: only a Max Buy starts a position). Every other ranked name is waiting for its weekly Max Buy.",
            "The Conviction score adds up to 40 points (score × 0.4).",
            "Future return adds up to 10 points or takes away up to 5: the yearly return from today's price to the Jan 2028 and Jan 2029 estimates in values.json (Jan 2029 counts twice as much), one point per 6% a year; half weight when both estimates are low confidence.",
            "Fair value adds or takes away up to 15 points (20 points per 100% under or over values.json fair value); low-confidence values, mostly crypto, count half.",
            "Names the house said no to (seat 'house: pass' or house.own false) are never ranked in the Top 25 — they stay in the rest list with the reason, not just down-ranked. Non-core names that fail the gate without a Max Buy are also left out.",
            "Only names scoring 60 or higher can appear in the Top 25, including core names. A score under 60 is a hard exclusion, not a points penalty. Up to 10 more points for price sitting at the planned buy 1 with room above the weekly-close cut; names outside the core also lose 5 each for failing the gate, for a score under 60, and for having no score at all. Missing inputs score neutral and are flagged.",
        ],
        "risk_unit": risk,
        "guideposts": "Pablo t1806u/t1807u: 1R = 1% of the latest good book total and a 3:1 reward-to-risk to the first expected target are GUIDEPOSTS, not hard blocks. Each name shows Max Buy, score/gate, fair value, 1% risk sizing, R:R vs 3:1 and the qualifying entry as pass/near/miss, then one weighed house call. Cut lines are never moved to make 3:1.",
        "top_n": TOP_N,
        "universe": len(rows),
        "excluded": excluded,
        "top": [r for r in rows if r["rank"]],
        "rest": [r for r in rows if not r["rank"]],
    }
    tmp = os.path.join(d, "buynow-rank.json.tmp")
    with open(tmp, "w") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    os.replace(tmp, os.path.join(d, "buynow-rank.json"))
    return out


if __name__ == "__main__":
    d = sys.argv[sys.argv.index("--dir") + 1] if "--dir" in sys.argv else HERE
    o = build(d)
    for r in o["top"]:
        print(f"#{r['rank']:>2} {r['t']:<9} {r['points']:>5}  {r['status']:<4}  {r['reason']}")
    print(f"universe {o['universe']}, excluded {len(o['excluded'])}")
