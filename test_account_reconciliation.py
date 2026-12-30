import unittest
from copy import deepcopy
from unittest.mock import patch

from account_reconciliation import account_mismatches
import wallet_defi


class ReconciliationTests(unittest.TestCase):
    def book(self):
        return {
            "as_of": "2026-12-30T17:00:00+00:00",
            "accounts": [
                {"id": "wallet", "value": 100.0, "chains": {"ethereum": 100.0}},
                {"id": "etrade", "value": 80.0, "cash": -20.0},
            ],
            "positions": {
                "wallet": [{"symbol": "ABC", "mv": 100.0}],
                "etrade": [{"symbol": "XYZ", "mv": 100.0}],
            },
            "totals": {"book_usd": 180.0},
        }

    def test_reconciled_with_separate_broker_cash(self):
        self.assertEqual(account_mismatches(self.book()), [])

    def test_missing_position_is_error(self):
        b = self.book()
        b["positions"]["wallet"] = []
        self.assertTrue(any("listed positions" in e for e in account_mismatches(b)))

    def test_duplicate_position_is_error(self):
        b = self.book()
        b["positions"]["wallet"] *= 2
        self.assertTrue(account_mismatches(b))

    def test_chain_and_book_mismatches_are_errors(self):
        b = self.book()
        b["accounts"][0]["chains"]["ethereum"] = 90
        b["totals"]["book_usd"] = 190
        errors = account_mismatches(b)
        self.assertTrue(any("chain breakdown" in e for e in errors))
        self.assertTrue(any("sum of accounts" in e for e in errors))


class DeFiFallbackTests(unittest.TestCase):
    def setUp(self):
        self.stake = {
            "id": "stake", "symbol": "ABC", "chain": "base", "impl": "base:0xabc",
            "name": "Pool", "position_type": "staked", "amount": 10,
            "price_usd": 2, "value_usd": 20, "feed": "only_complex",
        }
        self.liquid = {
            "id": "liquid", "symbol": "ABC", "chain": "base", "impl": "base:0xabc",
            "name": "ABC", "position_type": "wallet", "amount": 1,
            "price_usd": 3, "value_usd": 3, "feed": "only_simple",
        }
        self.prior = {
            "as_of": "2026-12-30T17:00:00+00:00",
            "accounts": [{"id": "test", "evm_complex_cache": [deepcopy(self.stake)]}],
            "positions": {"test": [{"symbol": "ABC", "impl": "base:0xabc",
                                    "position_type": "wallet", "qty": 1}]},
        }

    def failed(self, rows):
        return wallet_defi.restore("test", "0x1234", {
            "positions": deepcopy(rows), "complex_complete": False,
            "complex_error": "rate-limited"}, self.prior)

    def test_carry_forward_reprices_and_persists(self):
        rows, cache, warning = self.failed([self.liquid])
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1]["value_usd"], 30)
        self.assertEqual(len(cache), 1)
        self.assertTrue(warning)

    def test_partial_response_does_not_duplicate(self):
        rows, _, _ = self.failed([self.liquid, self.stake])
        self.assertEqual(len(rows), 2)

    def test_unstaked_tokens_are_not_double_counted(self):
        liquid = dict(self.liquid, amount=11, value_usd=33)
        rows, cache, _ = self.failed([liquid])
        self.assertEqual(len(rows), 1)
        self.assertEqual(cache, [])

    def test_complete_response_replaces_cache(self):
        rows, cache, warning = wallet_defi.restore(
            "test", "0x1234", {"positions": [self.liquid], "complex_complete": True}, self.prior)
        self.assertEqual(rows, [self.liquid])
        self.assertEqual(cache, [])
        self.assertIsNone(warning)

    def test_svvv_live_simple_copy_is_used_once(self):
        self.prior["accounts"][0]["evm_complex_cache"][0]["symbol"] = "sVVV"
        liquid = dict(self.liquid, symbol="sVVV", amount=12, value_usd=36)
        rows, _, _ = self.failed([liquid])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["position_type"], "staked")
        self.assertEqual(rows[0]["amount"], 12)

    def test_onchain_zero_removes_closed_superverse_stake(self):
        stake = self.prior["accounts"][0]["evm_complex_cache"][0]
        stake.update(symbol="SUPER", chain="ethereum", name="SuperVerse DAO NFT Staked")
        self.prior["accounts"][0]["id"] = "evm_453e"
        with patch.object(wallet_defi, "read_superverse", return_value={"staked": 0, "reward": 0}):
            rows, cache, _ = wallet_defi.restore(
                "evm_453e", "0x1234", {"positions": [], "complex_complete": False}, self.prior)
        self.assertEqual(rows, [])
        self.assertEqual(cache, [])


if __name__ == "__main__":
    unittest.main()
