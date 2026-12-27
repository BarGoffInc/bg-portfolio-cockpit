#!/usr/bin/env python3
"""Offline tests: snapshots are append-only, and the scorecard never invents numbers."""
import json, os, shutil, tempfile, unittest
from datetime import datetime
from zoneinfo import ZoneInfo
import snapshot, scorecard

ET = ZoneInfo("America/New_York")

def write(d, name, obj):
    path = os.path.join(d, name)
    with open(path, "w") as f:
        json.dump(obj, f)

def mini_buynow():
    def row(t, rank, status, px, score, fv, tier="gun"):
        return {
            "t": t, "rank": rank, "pos": rank or 99, "status": status,
            "status_label": "Buy now" if status=="buy" else "Waiting",
            "px": px, "score": score, "fair_value": fv, "fv_conf": "medium",
            "tier": tier, "points": 50 if rank==1 else 30, "core": False,
            "gate_pass": True, "reason": "",
        }
    top = [
        row("MRVL", 1, "buy", 140.0, 68, 89.0, "buy"),
        row("ALAB", 2, "buy", 200.0, 62, 80.0, "held"),
        row("NVDA", 3, "wait", 150.0, 64, 220.0, "gun"),
        row("TSLA", 4, "wait", 400.0, 77, None, "core"),
        row("APP", 5, "wait", 399.0, 76, 359.0, "gun"),
        row("SAIL", 8, "wait", 20.0, 72, 25.0, "gun"),
    ]
    rest = [row("ZZZ", None, "wait", 10.0, 40, 12.0, "plain")]
    return {
        "as_of_et": "Nov 29, 2026 9:00 PM ET",
        "inputs": {}, "universe": 7, "top": top, "rest": rest,
    }

class AccountabilityTest(unittest.TestCase):
    def setUp(self):
        self.td = tempfile.mkdtemp(prefix="acct-")
        write(self.td, "buynow-rank.json", mini_buynow())
        write(self.td, "ranking.json", {"as_of": "test", "board": [
            {"tk": "MRVL", "score": 68, "cls": "stock", "action": "x", "pillars": {}, "gate_pass": True},
            {"tk": "ALAB", "score": 62, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "NVDA", "score": 64, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "TSLA", "score": 77, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "APP", "score": 76, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "SAIL", "score": 72, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "ZZZ", "score": 40, "cls": "stock", "action": "x", "pillars": {}},
            {"tk": "BTC", "score": 50, "cls": "crypto", "action": "x", "pillars": {}},
        ]})
        write(self.td, "values.json", {"updated_et": "test", "names": {}})
        write(self.td, "engine.json", {"as_of_et": "test", "names": [
            {"t": "BTC", "px": 60000, "cls": "crypto"},
            {"t": "MRVL", "px": 140.0, "cls": "stock"},
        ]})
        write(self.td, "plans.json", {"updated_at": "test", "entries": []})

    def tearDown(self):
        shutil.rmtree(self.td, ignore_errors=True)

    def test_baseline_and_daily_does_not_clobber_weekly(self):
        a = snapshot.build(d=self.td, kind="weekly", baseline=True, date="2026-11-29")
        self.assertFalse(a.get("skipped"))
        self.assertTrue(a["baseline"])
        self.assertEqual(a["n_buy_now"], 2)
        self.assertEqual(a["names"]["MRVL"]["rank"], 1)
        self.assertAlmostEqual(a["names"]["MRVL"]["pct_vs_fair_value"], (140/89-1)*100, places=2)
        self.assertEqual(a["benchmarks"]["BTC"]["price"], 60000)
        # daily must not overwrite
        b = snapshot.build(d=self.td, kind="daily", date="2026-11-29")
        self.assertTrue(b.get("skipped"))
        kept = json.load(open(os.path.join(self.td, "accountability", "snapshots", "2026-11-29.json")))
        self.assertEqual(kept["kind"], "weekly")
        self.assertTrue(kept["baseline"])

    def test_scorecard_waits_honestly(self):
        snapshot.build(d=self.td, kind="weekly", baseline=True, date="2026-11-29")
        now = datetime(2026, 11, 29, 21, 30, tzinfo=ET)
        card = scorecard.build(d=self.td, now=now, offline=True)
        self.assertEqual(card["baseline_date"], "2026-11-29")
        for k, w in card["windows"].items():
            self.assertEqual(w["status"], "not_enough_time", k)
            self.assertIn("Not enough time", w["message"])
            self.assertIsNone(card["results"][k]["groups"])
        self.assertEqual(card["windows"]["1w"]["matures_on"], "2026-12-06")
        self.assertEqual(card["windows"]["4w"]["matures_on"], "2026-12-27")
        self.assertEqual(card["windows"]["52w"]["matures_on"], "2027-11-28")

    def test_forward_returns_from_later_snapshot_no_invention(self):
        snapshot.build(d=self.td, kind="weekly", baseline=True, date="2026-11-29")
        # A week later: MRVL +10%, ALAB -5%, others unchanged; SPY +2%; BTC +4%.
        later = mini_buynow()
        later["top"][0]["px"] = 154.0
        later["top"][1]["px"] = 190.0
        write(self.td, "buynow-rank.json", later)
        write(self.td, "engine.json", {"as_of_et": "test", "names": [
            {"t": "BTC", "px": 62400, "cls": "crypto"},
        ]})
        snapshot.build(d=self.td, kind="weekly", date="2026-12-06")
        # Patch SPY into both snapshots (Yahoo is skipped offline)
        def patch_spy(day, px):
            path = os.path.join(self.td, "accountability", "snapshots", f"{day}.json")
            s = json.load(open(path))
            s["benchmarks"]["SPY"] = {"price": px, "source": "test"}
            json.dump(s, open(path, "w"))
        patch_spy("2026-11-29", 100.0)
        patch_spy("2026-12-06", 102.0)

        now = datetime(2026, 12, 6, 21, 0, tzinfo=ET)
        card = scorecard.build(d=self.td, now=now, offline=True)
        w = card["results"]["1w"]
        self.assertEqual(w["status"], "ready")
        self.assertEqual(w["benchmarks"]["SPY"]["avg_return"], 0.02)
        self.assertAlmostEqual(w["benchmarks"]["BTC"]["avg_return"], 0.04, places=6)
        ranks = {r["bucket"]: r for r in w["groups"]["rank"]}
        # Ranks 1-5: MRVL +10%, ALAB -5%, NVDA 0, TSLA 0, APP 0 → avg 0.01, hit rate 1/5
        self.assertEqual(ranks["1-5"]["n_measured"], 5)
        self.assertAlmostEqual(ranks["1-5"]["avg_return"], 0.01, places=6)
        self.assertAlmostEqual(ranks["1-5"]["hit_rate"], 0.2, places=4)
        # vs SPY: 0.01 - 0.02 = -0.01
        self.assertAlmostEqual(ranks["1-5"]["vs_spy"], -0.01, places=6)
        buy = {r["bucket"]: r for r in w["groups"]["status"]}
        # MRVL +10%, ALAB -5% → avg 0.025, hit 50%
        self.assertAlmostEqual(buy["buy"]["avg_return"], 0.025, places=6)
        self.assertAlmostEqual(buy["buy"]["hit_rate"], 0.5, places=4)
        # 4w still waiting
        self.assertEqual(card["results"]["4w"]["status"], "not_enough_time")
        # Missing price is not invented: drop ZZZ price on the start snap and ensure no fake return
        start = json.load(open(os.path.join(self.td, "accountability", "snapshots", "2026-11-29.json")))
        start["names"]["NOPE"] = {"rank": None, "status": "wait", "buy_now": False, "score": 10,
                                   "fair_value": None, "pct_vs_fair_value": None, "price": None,
                                   "tier": "plain", "cls": "stock"}
        json.dump(start, open(os.path.join(self.td, "accountability", "snapshots", "2026-11-29.json"), "w"))
        card2 = scorecard.build(d=self.td, now=now, offline=True)
        unr = {r["bucket"]: r for r in card2["results"]["1w"]["groups"]["rank"]}["unranked"]
        # ZZZ still measured; NOPE counted as missing start, not a 0% return
        self.assertGreaterEqual(unr["missing"], 1)
        self.assertIsNotNone(unr["avg_return"])

    def test_wrong_asset_price_is_replaced_from_engine_history(self):
        # NU recorded as the NuCypher token ($0.1656) instead of Nu Holdings (~$12.62).
        bn = mini_buynow()
        bn["rest"].append({
            "t": "NU", "rank": None, "pos": 50, "status": "wait", "status_label": "Waiting",
            "px": 0.1656, "score": 69, "fair_value": 15.52, "fv_conf": "medium",
            "tier": "plain", "points": 40, "core": False, "gate_pass": False, "reason": "",
        })
        write(self.td, "buynow-rank.json", bn)
        live = os.path.join(os.path.dirname(self.td), "engine", "data_live")
        os.makedirs(live, exist_ok=True)
        ts = int(datetime(2026, 12, 11, 16, 0, tzinfo=ET).timestamp())
        write(live, "NU.json", {"meta": {"src": "Yahoo v8 NU"}, "rows": [[ts, 12.6, 12.7, 12.5, 12.62, 1]]})
        out = snapshot.build(d=self.td, kind="weekly", baseline=True, date="2026-12-13")
        nu = out["names"]["NU"]
        self.assertAlmostEqual(nu["price"], 12.62, places=6)
        self.assertEqual(nu["price_original"], 0.1656)
        self.assertAlmostEqual(nu["pct_vs_fair_value"], (12.62 / 15.52 - 1) * 100, places=2)
        # A normal price is left alone.
        self.assertEqual(out["names"]["MRVL"]["price"], 140.0)
        self.assertNotIn("price_correction", out["names"]["MRVL"])

if __name__ == "__main__":
    unittest.main()
