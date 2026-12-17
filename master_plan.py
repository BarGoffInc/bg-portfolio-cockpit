#!/usr/bin/env python3
"""ONE master plan for the cockpit (Dec 14, 2026, Pablo: "one ecosystem where things update together").

The master is plan-config.json -> "names": one record per name with its role, sleeve,
status (plain English), target size, buy plan, cut line and notes. Everything else that
used to carry its own copy of a role or a list is DERIVED from it by "sync":

  plan-config.json   core_names, roles{board,kept,exit,waiting_on_adriano,lottery}
  sizing-config.json core, kept_names, exit_names   (Sizing page)
  ranking.json       seat_weights                   (target sizes, % of book)
  focus.json         verdicts                       (Charts focus groups via the engine)
  rules/<T>.json     sleeve, role                   (ticker cards via build_v2_data.py)

Usage:
  python3 master_plan.py rebuild   # THE one command (Dec 15): the 3-hourly refresh runs this same pipeline after it pulls the book.
                                   #   sync + risk unit + every page's data + engine + candles + model book + threat + stamp + check,
                                   #   all from one frozen book.json snapshot. --no-bake skips the candle download; --fast skips the
                                   #   engine, candles, model book, threat, stamp and check (page-data only).
  python3 master_plan.py sync      # rewrite the derived copies from the master (safe to rerun)
  python3 master_plan.py check     # exit 1 if any derived copy disagrees (check_consistency.py calls this)
  python3 master_plan.py show [T]  # print the master (or one name)
Edit ONLY plan-config.json -> names when Pablo decides something, then run sync.
Pablo places every order. Stops are mental. Nothing here places or changes an order.
"""
import json, sys, glob, os, re
from pathlib import Path

D = Path(__file__).resolve().parent
RULES = Path("/workspace/conviction/rules")
JARGON = re.compile(r"\b(ML|R|ATR|wATR|perp|perps|rung|rungs|seat|Torque|Survival|gate|TP|Max Buy|kill line|F80|weekly close|GTC|xyz|CSP|DTE|LEAPS?|recipe)\b", re.I)
STALE_SEAT = re.compile(r"Torque|Survival|Prime 8|open seat|TAO 12%|VVV 7%")
ROLES = ("core", "board", "kept", "waiting_on_adriano", "exiting", "lottery", "watch", "new", "short", "pass")
LABEL = {"core": "Core", "board": "Active pick", "kept": "Kept", "waiting_on_adriano": "Waiting on Adriano",
         "exiting": "Exiting", "lottery": "Lottery", "watch": "Watch", "new": "New (planned)",
         "short": "Short (planned)", "pass": "Pass"}
# focus.json verdict per role (engine/build_module.py turns verdicts into Charts groups)
VERDICT = {"core": "core", "board": "keep", "kept": "kept", "waiting_on_adriano": "waiting",
           "exiting": "out", "lottery": "meme", "watch": "keep", "new": "keep", "short": "short", "pass": "drop"}

def load(name):
    return json.loads((D / name).read_text())

def save(name, obj):
    (D / name).write_text(json.dumps(obj, indent=1, ensure_ascii=False))

def master(pc=None):
    pc = pc or load("plan-config.json")
    return {t: r for t, r in (pc.get("names") or {}).items() if not t.startswith("_")}

def by_role(m, role):
    return [t for t, r in m.items() if r.get("role") == role]

def book_usd():
    try: return float(load("book.json")["totals"]["book_usd"])
    except Exception: return None

def derived(m):
    """Every derived copy, computed from the master."""
    bk = book_usd()
    seat = {}
    for t, r in m.items():
        if r.get("target_pct") is not None: seat[t] = round(float(r["target_pct"]), 2)
        elif r.get("target_usd") and bk: seat[t] = round(100 * float(r["target_usd"]) / bk, 2)
    return dict(
        core_names=by_role(m, "core"),
        roles={"_about": "DERIVED from names by master_plan.py sync. Do not hand-edit.",
               "board": by_role(m, "board"), "kept": by_role(m, "kept"), "exit": by_role(m, "exiting"),
               "waiting_on_adriano": by_role(m, "waiting_on_adriano"), "lottery": by_role(m, "lottery"),
               "other_label": "Other"},
        sizing=dict(core=by_role(m, "core"), kept_names=by_role(m, "kept"),
                    exit_names=by_role(m, "exiting")),
        seat_weights=seat,
        verdicts={t: VERDICT[r["role"]] for t, r in m.items() if r.get("focus", True)},
        sleeve={t: LABEL[r["role"]] + (" · " + r["sleeve"] if r.get("sleeve") and r["sleeve"] != LABEL[r["role"]] else "") for t, r in m.items()},
    )

def validate(m):
    errs = []
    for t, r in m.items():
        if r.get("role") not in ROLES: errs.append(f"{t}: role {r.get('role')!r} not one of {ROLES}")
        if not r.get("status"): errs.append(f"{t}: no status text")
        if not r.get("plain"): errs.append(f"{t}: no plain-English role line ('plain')")
        for fld in ("plain", "status", "buy", "cut_rule"):
            mm = JARGON.search(str(r.get(fld) or ""))
            if mm: errs.append(f"{t}.{fld}: jargon {mm.group(0)!r} in visible text (keep it in 'detail')")
    return errs


# ---- Dec 14 follow-up: rule-card status and rules/INDEX.md come from the master plan ----
STATUS = {"core": "core", "board": "active_pick", "kept": "kept", "waiting_on_adriano": "waiting_on_adriano",
          "exiting": "selling_down", "lottery": "lottery", "watch": "watch", "new": "planned_buy",
          "short": "short_idea", "pass": "pass"}
INDEX = RULES / "INDEX.md"

def _num(x):
    try:
        x = float(x)
        return f"{x:,.0f}" if x >= 1000 else (f"{x:g}" if x >= 1 else f"{x:.6g}")
    except Exception:
        return str(x)

def _active_levels(t):
    try: E = load("plans.json").get("entries") or []
    except Exception: return [], [], []
    act = [e for e in E if e.get("ticker") == t and e.get("status") in ("planned", "armed")]
    buys = [e for e in act if e.get("kind") in ("buy_rung", "rebuy_rung")]
    sells = [e for e in act if e.get("kind") in ("sell_target", "runner")]
    paused = [e for e in act if e.get("paused")]
    return buys, sells, paused

def write_index(m):
    rows = []
    for f in sorted(glob.glob(str(RULES / "*.json"))):
        try: c = json.loads(Path(f).read_text())
        except Exception: continue
        rows.append((c.get("ticker") or Path(f).stem, c))
    out = ["# Conviction rule cards", "",
           "Rebuilt from the master plan (cockpit-deploy/plan-config.json, section names) by master_plan.py on every rebuild. "
           "Change a name's role, status or levels in the master plan, not here.", "",
           "These cards check chart signals against each name's planned levels. Nothing here places trades. "
           "Pablo places every order himself. Every sell level is a mental level he watches and acts on by hand; no stop orders rest in the market.", "",
           "## The plan in one view", "",
           "- **Core (long-term holds, never sold on a dip):** " + ", ".join(by_role(m, "core")) + ". Only sold as a last resort if one ever falls more than 80% below what we paid, for a full week.",
           "- **Active picks:** " + ", ".join(by_role(m, "board")) + ".",
           "- **Kept:** " + ", ".join(by_role(m, "kept")) + ".",
           "- **Waiting on Adriano (frozen until Pablo talks with him):** " + ", ".join(by_role(m, "waiting_on_adriano")) + ".",
           "- **Being sold down:** " + ", ".join(by_role(m, "exiting")) + " (ETH down to about 2 ETH).",
           "- **Goal:** turn the book into 5x by the end of 2028.", "",
           f"## All cards ({len(rows)})", "",
           "| Ticker | Name | Role | What we are doing (plain English) | Buy levels | Sell levels | Sell-if-it-falls level |",
           "|---|---|---|---|---|---|---|"]
    order = {r: i for i, r in enumerate(["core", "board", "kept", "exiting", "waiting_on_adriano", "lottery", "new", "watch", "short", "pass"])}
    def key(row):
        t = row[0]; r = m.get(t)
        return (order.get(r["role"], 50) if r else 60, t)
    for t, c in sorted(rows, key=key):
        r = m.get(t)
        buys, sells, paused = _active_levels(r.get("plans_ticker", t) if r else t)
        bl = ", ".join(_num(e.get("price")) for e in sorted(buys, key=lambda e: -(e.get("price") or 0)) if e.get("price")) or "on dips / signals only"
        sl = ", ".join(_num(e.get("price")) for e in sorted(sells, key=lambda e: (e.get("price") or 0)) if e.get("price")) or "none"
        if paused: bl = "paused"; sl = "paused (information only, waiting on Adriano)"
        if r:
            role = LABEL[r["role"]]; plain = (r.get("plain") or "") + " " + (r.get("status") or "")
            cut = (f"{_num(r['cut'])}: " + (r.get("cut_rule") or "")) if r.get("cut") is not None else (r.get("cut_rule") or "none")
            if r["role"] == "waiting_on_adriano": cut = "paused (waiting on Adriano)"
        else:
            role = "Retired" if c.get("status") == "retired" else "Watch list"
            plain = "Not in the current plan."; cut = "none"
        cell = lambda s: str(s).replace("|", "/").replace("\n", " ").strip()
        out.append(f"| {t} | {cell(c.get('name') or t)} | {role} | {cell(plain)} | {cell(bl)} | {cell(sl)} | {cell(cut)} |")
    out += ["", "Levels are PLANNED, NOT PLACED unless the account shows the order.", ""]
    INDEX.write_text("\n".join(out))

ALARMS = Path("/workspace/conviction/journal/entry-alarms.json")

def alarm_levels(m):
    """Exit alarms derived from the master: one weekly-close line per name that has a cut; none for names without one."""
    E = []
    try: E = load("plans.json").get("entries") or []
    except Exception: pass
    out = []
    for t, r in m.items():
        if r.get("cut") is None or r["role"] == "short": continue
        at = next((e.get("asset_type") for e in E if e.get("ticker") == r.get("plans_ticker", t) and e.get("asset_type")), "stock")
        pid = next((e["id"] for e in E if e.get("ticker") == r.get("plans_ticker", t) and e.get("kind") == "kill_line" and e.get("status") in ("planned", "armed") and abs(float(e.get("price") or 0) - float(r["cut"])) < 1e-9), None)
        out.append({"ticker": t, "class": "crypto" if at == "crypto" else "stock", "close_below": r["cut"], "close_time": "weekly close (Fri 4 PM ET stocks; Sun 8 PM ET crypto)", "plan_id": pid,
                    "note": ("[" + LABEL[r["role"]] + "] " + (r.get("cut_rule") or "")) + " Mental only: Pablo acts by hand.", "source": "master plan (plan-config.json names)"})
    return out

def sync_alarms(m):
    try: d = json.loads(ALARMS.read_text())
    except Exception: return
    ea = d.setdefault("exit_alarms", {}); keep = [l for l in ea.get("levels") or [] if l.get("ticker") not in m]
    ea["levels"] = alarm_levels(m) + keep
    ea["rule"] = "Ping on a confirmed WEEKLY close below the level (never intraday). Levels for every name in the master plan are DERIVED from plan-config.json names by master_plan.py sync. Core names are never sold on a kill line: their only line is the last-resort weekly close more than 80% below average cost. All stops are mental."
    ea["updated"] = "2026-12-14 (master plan)"
    d["focus_six"] = [t for t, r in m.items() if r["role"] == "core"]
    d["focus_six_note"] = "Retired name: this is the 7-name core from the master plan, not the old Focus Six."
    d["no_add"] = ["Names whose master status says no new money (for example VVV until a score of 60+ and a weekly Max Buy).", "Any name below its gate."]
    ALARMS.write_text(json.dumps(d, indent=1, ensure_ascii=False))

def sync():
    pc = load("plan-config.json"); m = master(pc); errs = validate(m)
    if errs: print("\n".join(errs)); return 1
    dv = derived(m)
    pc["core_names"] = dv["core_names"]; pc["roles"] = dv["roles"]; save("plan-config.json", pc)
    sc = load("sizing-config.json"); sc.update(dv["sizing"]); save("sizing-config.json", sc)
    rk = load("ranking.json"); rk["seat_weights"] = dv["seat_weights"]
    rk["seat_weights_note"] = "Target sizes (% of book) DERIVED from plan-config.json names by master_plan.py. Names without a target are not listed."
    for row in rk.get("board") or []:
        t = row.get("tk")
        if t in m:
            lab, old = LABEL[m[t]["role"]], str(row.get("seat") or "")
            if old != lab:
                if old and old != lab: row["seat_detail"] = old  # precise old wording kept in the data, not shown
                row["seat"] = lab
        elif STALE_SEAT.search(str(row.get("seat") or "")): row["seat"] = "Watch"
        if t in m and m[t]["role"] == "waiting_on_adriano":
            row["seat"] = LABEL["waiting_on_adriano"]; row["note"] = m[t]["status"]
    for th in (rk.get("themes") or {}).values():
        if STALE_SEAT.search(str(th.get("peers") or "")):
            th["peers"] = "Decentralized AI in the master plan: TAO is core; VVV is a held Board name (not exiting). Target sizes live in plan-config.json names."
    save("ranking.json", rk)
    fj = load("focus.json"); v = fj.setdefault("verdicts", {})
    for t, x in dv["verdicts"].items(): v[t] = x
    save("focus.json", fj)
    sync_alarms(m)
    n = 0
    for t, s in dv["sleeve"].items():
        f = RULES / (t + ".json")
        if not f.exists(): continue
        c = json.loads(f.read_text())
        if c.get("sleeve") != s or c.get("role") != m[t]["role"] or c.get("status") != STATUS[m[t]["role"]] or c.get("plain_status") != m[t].get("status") or (c.get("sell_level") or {}).get("price") != m[t].get("cut"):
            c["sleeve"] = s; c["role"] = m[t]["role"]; c["status"] = STATUS[m[t]["role"]]
            c["plain_status"] = m[t].get("status")
            c["sell_level"] = {"price": m[t].get("cut"), "plain": m[t].get("cut_rule"), "mental_only": True}
            f.write_text(json.dumps(c, indent=1, ensure_ascii=False)); n += 1
    # names not in the master: drop retired November seat words from the status shown
    for f in glob.glob(str(RULES / "*.json")):
        c = json.loads(Path(f).read_text()); t = c.get("ticker") or Path(f).stem
        if t in m: continue
        ch = False
        if STALE_SEAT.search(str(c.get("sleeve") or "")): c["sleeve"] = "Watch list"; ch = True
        if c.get("status") == "exit_only": c["status"] = "retired" if not c.get("held") else "watch"; ch = True
        if ch: Path(f).write_text(json.dumps(c, indent=1, ensure_ascii=False)); n += 1
    write_index(m)
    print(f"master sync: {len(m)} names; core {len(dv['core_names'])}; rules cards updated {n}")
    return 0

def check():
    """Return a list of disagreements between the master and every derived copy."""
    out = []
    pc = load("plan-config.json"); m = master(pc)
    if not m: return ["plan-config.json has no names block (the master plan)"]
    out += validate(m)
    dv = derived(m)
    if pc.get("core_names") != dv["core_names"]: out.append(f"plan-config core_names {pc.get('core_names')} != master {dv['core_names']} (run master_plan.py sync)")
    for k in ("board", "kept", "exit", "waiting_on_adriano"):
        if sorted((pc.get("roles") or {}).get(k) or []) != sorted(dv["roles"][k]): out.append(f"plan-config roles.{k} != master (run master_plan.py sync)")
    try:
        sc = load("sizing-config.json")
        for k, v in dv["sizing"].items():
            if sorted(sc.get(k) or []) != sorted(v): out.append(f"sizing-config.json {k} {sc.get(k)} != master {v}")
        for t, c in (sc.get("calls") or {}).items():
            r = m.get(t)
            if not r: continue
            if c.get("call") in ("cut", "exiting", "cut_after_adriano") and r["role"] not in ("exiting", "lottery"):
                out.append(f"sizing-config.json calls.{t} = {c.get('call')} but master role is {r['role']}")
            if r["role"] == "waiting_on_adriano" and c.get("call") != "talk_adriano":
                out.append(f"sizing-config.json calls.{t} = {c.get('call')} but master says waiting on Adriano")
    except Exception as e: out.append(f"sizing-config.json unreadable: {e}")
    try:
        sw = load("ranking.json").get("seat_weights") or {}
        for t in sw:
            if t not in dv["seat_weights"]: out.append(f"ranking.json seat_weights has {t}, which has no target in the master")
        for t, w in dv["seat_weights"].items():
            if t not in sw or abs(float(sw[t]) - w) > 0.6: out.append(f"ranking.json seat_weights {t}={sw.get(t)} != master {w}")
        rk = load("ranking.json")
        for row in rk.get("board") or []:
            t = row.get("tk")
            if t in m and row.get("seat") != LABEL[m[t]["role"]]: out.append(f"ranking.json board {t} seat {row.get('seat')!r} != master {LABEL[m[t]['role']]!r}")
            elif STALE_SEAT.search(str(row.get("seat") or "")): out.append(f"ranking.json board {t} seat {row.get('seat')!r} is retired Nov 15 seat language")
        for k, th in (rk.get("themes") or {}).items():
            if STALE_SEAT.search(str(th.get("peers") or "")): out.append(f"ranking.json theme {k} restates the retired Nov 15 seat plan")
    except Exception as e: out.append(f"ranking.json unreadable: {e}")
    try:
        v = load("focus.json").get("verdicts") or {}
        for t, x in dv["verdicts"].items():
            if v.get(t) != x: out.append(f"focus.json verdict {t}={v.get(t)} != master {x}")
    except Exception as e: out.append(f"focus.json unreadable: {e}")
    for t, s in dv["sleeve"].items():
        f = RULES / (t + ".json")
        if f.exists():
            c = json.loads(f.read_text())
            if c.get("sleeve") != s: out.append(f"rules/{t}.json sleeve {c.get('sleeve')!r} != master {s!r}")
            if c.get("status") != STATUS[m[t]["role"]]: out.append(f"rules/{t}.json status {c.get('status')!r} != master {STATUS[m[t]['role']]!r}")
    try:
        d = json.loads(ALARMS.read_text()); lv = (d.get("exit_alarms") or {}).get("levels") or []
        want = {(x["ticker"], x["close_below"]) for x in alarm_levels(m)}
        have = {(l.get("ticker"), l.get("close_below")) for l in lv if l.get("ticker") in m}
        if want != have: out.append(f"journal/entry-alarms.json exit alarms disagree with the master: extra {sorted(have - want)[:6]}, missing {sorted(want - have)[:6]}")
        if sorted(d.get("focus_six") or []) != sorted(dv["core_names"]): out.append("journal/entry-alarms.json focus_six != the 7 core names")
    except Exception as e: out.append(f"entry-alarms.json unreadable: {e}")
    try:
        ix = INDEX.read_text()
        for pat in ("Torque", "Survival", "343.50", "standing EXIT", "standing exit", "Focus Six", "Prime"):
            if pat in ix: out.append(f"rules/INDEX.md still has retired wording: {pat!r} (run master_plan.py sync)")
    except Exception as e: out.append(f"rules/INDEX.md unreadable: {e}")
    # paused ledger levels for names waiting on Adriano
    try:
        for e in load("plans.json").get("entries") or []:
            r = m.get(e.get("ticker"))
            if r and r["role"] == "waiting_on_adriano" and e.get("status") in ("planned", "armed") and not e.get("paused"):
                out.append(f"plans.json {e['id']}: {e['ticker']} is waiting on Adriano but its level is not marked paused")
    except Exception as ex: out.append(f"plans.json pause check failed: {ex}")
    # the plan ledger must carry each master cut line as an active kill line
    try:
        E = load("plans.json").get("entries") or []
        act = {}
        for e in E:
            if e.get("kind") == "kill_line" and e.get("status") in ("planned", "armed"): act.setdefault(e["ticker"], set()).add(round(float(e.get("price") or 0), 6))
        for t, r in m.items():
            c = r.get("cut")
            if c is None: continue
            key = r.get("plans_ticker", t)
            if round(float(c), 6) not in act.get(key, set()): out.append(f"{t}: master cut {c} is not an active kill_line in plans.json (has {sorted(act.get(key, []))})")
    except Exception as e: out.append(f"plans.json unreadable: {e}")
    return out

LOCK_REBUILD = Path("/tmp/cockpit-rebuild.lock")
LOCK_REFRESH = Path("/tmp/cockpit-refresh.lock")
PIPELINE_RESULT = Path("/tmp/cockpit-pipeline-result.json")

def _pid_alive(pid):
    try: return bool(pid) and Path(f"/proc/{int(pid)}").exists()
    except Exception: return False

def _lock_pid(p):
    try: return int(json.loads(p.read_text()).get("pid") or 0)
    except Exception: return 0

def rebuild(fast=False, bake=True):
    """THE one pipeline (Dec 15, 2026). Both the 3-hourly refresh (refresh_orch.py, after it has pulled the book)
    and a by-hand rebuild run exactly these steps, in this order, against ONE frozen book.json snapshot:
      sync -> risk-unit -> v2data -> engine -> focus -> candles -> sizing -> plan page -> model book -> threat -> stamp -> consistency
    book.json is read at the start and re-read at the end; if it changed in between the run reports FAIL
    (every file in it would otherwise be stamped from a different book). Nothing here places or changes an order."""
    import subprocess, time
    py = sys.executable
    parent = os.getppid()
    rl = _lock_pid(LOCK_REFRESH)
    if _pid_alive(rl) and rl != parent and rl != os.getpid():
        print(f"[FAIL] a book refresh is running (pid {rl}); a rebuild now would mix two book snapshots. Wait for it to finish.")
        return 2
    ol = _lock_pid(LOCK_REBUILD)
    if _pid_alive(ol) and ol != os.getpid():
        print(f"[FAIL] another rebuild is running (pid {ol}).")
        return 2
    LOCK_REBUILD.write_text(json.dumps({"pid": os.getpid()}))
    try:
        return _rebuild_locked(fast, bake, py, subprocess, time)
    finally:
        try:
            if _lock_pid(LOCK_REBUILD) == os.getpid(): LOCK_REBUILD.unlink()
        except Exception: pass

def _rebuild_locked(fast, bake, py, subprocess, time):
    def snap():
        try:
            b = load("book.json"); return (b.get("as_of"), (b.get("totals") or {}).get("book_usd"))
        except Exception: return (None, None)
    start = snap()
    if not start[0] or not start[1]:
        print("[FAIL] book.json has no as_of or book total; nothing was rebuilt"); return 1
    print(f"book snapshot for this run: {start[1]:,.2f} as of {start[0]}")
    MB = "/workspace/conviction/model-book"
    steps = [("sync", None, None),
             ("risk unit (1% of the book)", [py, "-c", "import sys;sys.path.insert(0,'.');import rr_rule;r=rr_rule.book_risk('.');print('risk-unit.json: book %s as of %s'%(r['book_usd'],r['as_of_et']))"], None),
             ("v2data (ticker cards, home, holdings, perps, plan page)", [py, "/workspace/conviction/cockpit/build_v2_data.py"], None)]
    if not fast:
        steps += [("engine (Charts, Top 25, fair-value marks, strategy table, plan P&L)", [py, "/workspace/conviction/engine/run_all.py", "--stage"], None),
                  ("v2data focus refresh", [py, "/workspace/conviction/cockpit/build_v2_data.py", "--focus-only"], None)]
        if bake:
            steps += [("candles (Charts)", [py, "-u", str(D / "plans.py"), "bake"], None)]
    steps += [("sizing page", [py, str(D / "regen_sizing.py")], None), ("plan + sleeves page", [py, str(D / "regen_plan_page.py")], None)]
    if not fast:
        steps += [("model book (Conviction's book page)", [py, MB + "/model_book.py", "mark"], MB),
                  ("threat page", [py, str(D / "threat.py")], None),
                  ("stamp (one book snapshot on every file)", [py, str(D / "stamp_sync.py")], None),
                  ("fresh prices + price audit (price_audit.py -> price_audit.json)", [py, str(D / "price_audit.py"), "--dir", str(D)], None),
                  ("earnings forecasts (fv_inputs.py; refetched when older than 6 days)", [py, str(D / "fv_inputs.py"), "--dir", str(D), "--max-age-days", "6"], None),
                  ("three-value fair values (fv3.py: today, Jan 2028, Jan 2029 against live prices)", [py, str(D / "fv3.py"), "--dir", str(D)], None),
                  ("Top 25 buy-now rank after fresh prices", [py, str(D / "buynow_rank.py"), "--dir", str(D)], None),
                  ("consistency check", [py, str(D / "check_consistency.py"), "--quiet"], None)]
    rc, results = 0, []
    for name, cmd, cwd in steps:
        t0 = time.time(); tail = ""
        if cmd is None:
            code = sync()
        else:
            env = dict(os.environ); env["ENGINE_MAX_AGE_H"] = env.get("ENGINE_MAX_AGE_H", "0.5")
            try:
                p = subprocess.run(cmd, cwd=cwd or str(D), capture_output=True, text=True, timeout=900, env=env); code = p.returncode
                tail = ((p.stdout or "").strip() or (p.stderr or "").strip())
            except Exception as e:
                code, tail = 1, "error: " + str(e)[:200]
        last = (tail.splitlines() or [""])[-1][:140]
        print(f"[{'ok' if code == 0 else 'FAIL'}] {name}" + (": " + last if last else ""), flush=True)
        results.append({"step": name, "ok": code == 0, "secs": round(time.time() - t0, 1), "tail": tail[-600:]})
        if code != 0: rc = 1
    end = snap()
    if end != start:
        print(f"[FAIL] book.json changed while rebuilding ({start} -> {end}); the files are not from one snapshot. Run the rebuild again.")
        results.append({"step": "book snapshot unchanged", "ok": False, "secs": 0, "tail": f"{start} -> {end}"}); rc = 1
    else:
        print(f"[ok] book snapshot unchanged: every file above was built from {start[1]:,.2f} as of {start[0]}")
        results.append({"step": "book snapshot unchanged", "ok": True, "secs": 0, "tail": ""})
    try: PIPELINE_RESULT.write_text(json.dumps({"ok": rc == 0, "book_usd": start[1], "book_as_of": start[0], "steps": results}))
    except Exception: pass
    return rc

if __name__ == "__main__":
    cmd = (sys.argv[1:] or ["check"])[0]
    if cmd == "rebuild": sys.exit(rebuild(fast="--fast" in sys.argv, bake="--no-bake" not in sys.argv))
    if cmd == "sync": sys.exit(sync())
    if cmd == "check":
        o = check(); print("\n".join(o) if o else "master plan: every derived copy agrees"); sys.exit(1 if o else 0)
    if cmd == "show":
        m = master(); ts = sys.argv[2:] or list(m)
        for t in ts: print(t, json.dumps(m.get(t), ensure_ascii=False))
