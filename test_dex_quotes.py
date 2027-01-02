import unittest
from unittest.mock import patch

import dex_quotes as dq
import price_audit as pa


def pool(i, price, liq=100000, addr=dq.STONK, chain="solana", quote="SOL"):
    return dict(chainId=chain, dexId="meteora" if i == 0 else "raydium",
                pairAddress=f"pool-{i}", baseToken=dict(address=addr, symbol="STONK"),
                quoteToken=dict(symbol=quote), priceUsd=str(price),
                liquidity=dict(usd=liq), marketCap=price * 1_000_000_000)


STONK_POOLS = [
    pool(0, 0.1171, 3492013, quote="MM"),
    pool(1, 0.05953, 956022, quote="SPYx"),
    pool(2, 0.06020, 917929),
    pool(3, 0.06006, 200748, quote="USDC"),
]


class DexQuoteTests(unittest.TestCase):
    def test_stonk_high_liquidity_outlier_is_excluded(self):
        good, bad = dq.consistent_pools(STONK_POOLS, dq.STONK)
        self.assertEqual([p["pairAddress"] for p in bad], ["pool-0"])
        self.assertEqual(len(good), 3)
        self.assertEqual(dq.best_pool(STONK_POOLS, dq.STONK)["pairAddress"], "pool-1")

    def test_audit_records_excluded_pool(self):
        with patch.object(pa, "get", return_value={"pairs": STONK_POOLS}):
            q = pa.dexscreener_quote(dq.STONK)
        self.assertEqual(q["price"], 0.05953)
        self.assertEqual(q["pool"]["quote_token"], "SPYx")
        self.assertEqual(q["rejected_pools"][0]["price"], 0.1171)
        self.assertAlmostEqual(q["market_cap"], 59530000)

    def test_shared_filter_applies_to_zcat_and_low_outliers(self):
        addr = pa.FLOOR["ZCAT"]
        pools = [pool(0, 0.04, 9000000, addr=addr), pool(1, 0.01, 8000000, addr=addr),
                 pool(2, 0.0226, 600000, addr=addr), pool(3, 0.0227, 200000, addr=addr),
                 pool(4, 0.0225, 100000, addr=addr)]
        good, bad = dq.consistent_pools(pools, addr)
        self.assertEqual(len(bad), 2)
        self.assertEqual(dq.best_pool(pools, addr)["pairAddress"], "pool-2")

    def test_single_pool_and_conflicting_two_pools(self):
        addr = pa.FLOOR["WOOD"]
        one = [pool(0, 0.00002021, addr=addr, chain="robinhood")]
        self.assertEqual(dq.best_pool(one, addr), one[0])
        self.assertIsNone(dq.best_pool(STONK_POOLS[:2], dq.STONK))

    def test_exact_contract_and_chain(self):
        pools = STONK_POOLS + [
            pool(9, 9, 99000000, addr="different-contract"),
            pool(10, 8, 99000000, chain="ethereum"),
        ]
        good, bad = dq.consistent_pools(pools, dq.STONK)
        self.assertEqual(len(good) + len(bad), 4)

    def test_audit_rejects_near_double_against_independent_marks(self):
        refs = [("recent chart closes", 0.06266), ("book mark", 0.0600)]
        self.assertTrue(pa.dex_reference_problems("fresh quote", 0.1171, refs))
        self.assertFalse(pa.dex_reference_problems("fresh quote", 0.0600, refs))
        # Current book mark supports a genuine move even if chart history lags.
        self.assertFalse(pa.dex_reference_problems("fresh quote", 0.12, [("chart", 0.06), ("book mark", 0.119)]))

    def test_stale_fallback_is_not_used(self):
        data = {"coins": {"robinhood:x": {"price": 1, "timestamp": pa.time.time() - 7200, "confidence": 0.99}}}
        with patch.object(pa, "get", return_value=data):
            self.assertIsNone(pa.alternate_contract_quote("x", "robinhood"))


if __name__ == "__main__":
    unittest.main()
