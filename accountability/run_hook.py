#!/usr/bin/env python3
"""Fail-soft hook for the Sunday publish and the nightly EOD archive.

Never raises to the caller. Logs to stdout and /tmp/accountability-hook.log.
Daily snapshots will not overwrite a weekly snapshot already taken that day.

    python3 run_hook.py --kind weekly|daily [--dir DIR] [--date YYYY-MM-DD] [--baseline]
"""
from __future__ import annotations

import os
import sys
import traceback
from datetime import datetime
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DIR = os.path.dirname(HERE)
LOG = "/tmp/accountability-hook.log"


def log(msg):
    line = f"{datetime.now(ET).isoformat()} {msg}"
    print(msg, flush=True)
    try:
        with open(LOG, "a") as f:
            f.write(line + "\n")
    except Exception:
        pass


def run(kind="weekly", d=DEFAULT_DIR, date=None, baseline=False, offline=None):
    """Run snapshot + scorecard. Returns 0 on success or soft failure, never raises."""
    try:
        sys.path.insert(0, HERE)
        import snapshot as snap_mod
        import scorecard as card_mod
        kind = kind if kind in ("weekly", "daily") else "weekly"
        if offline is None:
            offline = kind == "daily"
        out = snap_mod.build(d=d, kind=kind, baseline=baseline, date=date)
        if out.get("skipped"):
            log(f"accountability snapshot skipped: {out['reason']}")
        else:
            log(
                f"accountability snapshot {out['date']} ({out['kind']}"
                f"{', baseline' if out.get('baseline') else ''}): "
                f"{out['n_names']} names, {out['n_buy_now']} buy-now"
            )
        card = card_mod.build(d=d, offline=offline)
        pending = [k for k, v in card["windows"].items() if v["status"] == "not_enough_time"]
        log(
            f"accountability scorecard updated; baseline {card.get('baseline_date')}; "
            f"waiting on {pending or 'no windows'}"
        )
        return 0
    except Exception as e:
        log(f"accountability hook failed ({kind}): {e}")
        try:
            with open(LOG, "a") as f:
                traceback.print_exc(file=f)
        except Exception:
            pass
        traceback.print_exc()
        return 0


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    d = argv[argv.index("--dir") + 1] if "--dir" in argv else DEFAULT_DIR
    kind = argv[argv.index("--kind") + 1] if "--kind" in argv else "weekly"
    date = argv[argv.index("--date") + 1] if "--date" in argv else None
    baseline = "--baseline" in argv
    offline = "--offline" in argv
    online = "--online" in argv
    return run(kind=kind, d=d, date=date, baseline=baseline, offline=(False if online else (True if offline else None)))


if __name__ == "__main__":
    raise SystemExit(main())
