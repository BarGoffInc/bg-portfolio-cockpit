import copy
import unittest
from datetime import datetime, timedelta, timezone

import coinbase_quotes as cq
import price_audit


class CoinbaseQuoteTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.fresh = self.now.isoformat()
        self.old = (self.now - timedelta(hours=9)).isoformat()
        self.product = dict(id="TAO-USD", status="online", cancel_only=False, trading_disabled=False)
        self.tick = dict(price="163.89", time=self.fresh)
        self.hl_ok = True
        self.hl_fresh = True
        self.cg_fresh = True
        self.delisted_hl = False

    def get(self, url, data=None):
        if url == "https://api.exchange.coinbase.com/products":
            return [copy.deepcopy(self.product)]
        if url.startswith("https://api.exchange.coinbase.com/products/"):
            if self.tick is None:
                raise RuntimeError("unavailable")
            return copy.deepcopy(self.tick)
        if url.startswith("https://api.exchange.coinbase.com/currencies/"):
            return dict(id="TAO", name="Bittensor", status="online")
        if url == "https://api.hyperliquid.xyz/info":
            if not self.hl_ok:
                raise RuntimeError("unavailable")
            if data["type"] == "metaAndAssetCtxs":
                return [{"universe": [{"name": "TAO", "isDelisted": self.delisted_hl}]}, [{"markPx": "155.0"}]]
            if data["type"] == "l2Book":
                tm = self.now if self.hl_fresh else self.now - timedelta(hours=2)
                return dict(time=int(tm.timestamp()*1000), levels=[[{"px": "154.9"}], [{"px": "155.1"}]])
        if url.startswith("https://api.coingecko.com/"):
            tm = self.now if self.cg_fresh else self.now - timedelta(hours=2)
            return {"bittensor": {"usd": 154.8, "last_updated_at": int(tm.timestamp())}}
        raise RuntimeError("unexpected URL " + url)

    def resolve(self, private=None):
        return cq.Resolver(get=self.get, coinbase_private=private).resolve("TAO")

    def test_fresh_coinbase(self):
        q = self.resolve()
        self.assertEqual((q["status"], q["price"]), ("coinbase", 163.89))

    def test_suspended_even_with_recent_trade(self):
        for flags in ({"cancel_only": True}, {"trading_disabled": True}, {"status": "delisted"},
                      {"status": "offline"}, {"auction_mode": True}):
            with self.subTest(flags=flags):
                self.setUp()
                self.product.update(flags)
                q = self.resolve(private=lambda path: {"price": "163.89"})
                self.assertEqual(q["status"], "fallback")
                self.assertEqual(q["price"], 155.0)

    def test_old_and_missing_timestamp(self):
        for tm in (self.old, None, "invalid"):
            self.tick["time"] = tm
            self.assertEqual(self.resolve()["status"], "fallback")

    def test_switch_back(self):
        r = cq.Resolver(get=self.get)
        self.product["cancel_only"] = True
        self.assertEqual(r.resolve("TAO")["status"], "fallback")
        self.product["cancel_only"] = False
        self.tick = dict(price="156.10", time=self.fresh)
        q = cq.Resolver(get=self.get).resolve("TAO")
        self.assertEqual((q["status"], q["price"]), ("coinbase", 156.10))

    def test_coingecko_if_hyperliquid_unavailable_or_stale(self):
        self.tick["time"] = self.old
        for mode in ("down", "stale", "delisted"):
            self.hl_ok = mode != "down"
            self.hl_fresh = mode != "stale"
            self.delisted_hl = mode == "delisted"
            q = self.resolve()
            self.assertEqual(q["price"], 154.8)
            self.assertTrue(q["source"].startswith("CoinGecko"))

    def test_all_sources_stale(self):
        self.tick["time"] = self.old
        self.hl_ok = False
        self.cg_fresh = False
        q = self.resolve()
        self.assertEqual(q["status"], "unresolved")
        self.assertIsNone(q["price"])

    def test_secondary_coinbase_requires_fresh_trade(self):
        self.tick = None
        def private(path):
            if "/market/products/" in path:
                return dict(product_id="TAO-USD", price="163.89", status="online")
            return {"trades": [{"price": "157.0", "time": self.fresh}]}
        q = self.resolve(private)
        self.assertEqual((q["status"], q["price"]), ("coinbase", 157.0))
        def stale_private(path):
            if "/market/products/" in path:
                return dict(product_id="TAO-USD", price="163.89", status="online")
            return {"trades": [{"price": "163.89", "time": self.old}]}
        self.assertEqual(self.resolve(stale_private)["status"], "fallback")

    def test_nanoseconds(self):
        d = cq.timestamp("2026-12-30T07:40:25.970601914Z")
        self.assertEqual(d.microsecond, 970601)

    def test_audit_flags_stale_and_corrected_holdings(self):
        self.product["cancel_only"] = True
        p = dict(symbol="TAO", kind="crypto", mark=163.89)
        b = dict(positions=dict(coinbase=[p]))
        flags = price_audit.audit_coinbase_holdings(b, cq.Resolver(get=self.get))
        self.assertEqual(len(flags), 1)
        self.assertTrue(flags[0]["problems"])

        q = self.resolve()
        p.update(mark=q["price"], mark_source=q["source"], mark_time=q["time"])
        b["coinbase_quotes"] = {"TAO": q}
        flags = price_audit.audit_coinbase_holdings(b, cq.Resolver(get=self.get))
        self.assertTrue(flags[0]["fallback_used"])
        self.assertEqual(flags[0]["problems"], [])
        rows, bad = [], []
        price_audit.apply_coinbase_audit(rows, bad, flags)
        self.assertTrue(rows[0]["warnings"])

        self.product["cancel_only"] = False
        b["coinbase_quotes"] = {"TAO": self.resolve()}
        self.assertEqual(price_audit.audit_coinbase_holdings(b, cq.Resolver(get=self.get)), [])


if __name__ == "__main__":
    unittest.main()
