"""Select DexScreener pools for one exact token contract, excluding outlier quotes."""
import math
import statistics

STONK = "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx"
# Simultaneous prices for the same token should agree closely. The previous
# 0.5x-2x band let STONK/MM through at 1.95x the median (Jan 1, 2027).
MAX_POOL_RATIO = 1.25


def agrees(a, b):
    a, b = positive(a), positive(b)
    return bool(a and b and max(a / b, b / a) <= MAX_POOL_RATIO)


def positive(x):
    try:
        v = float(x)
        return v if math.isfinite(v) and v > 0 else None
    except (TypeError, ValueError):
        return None


def same_address(a, b):
    if not isinstance(a, str) or not isinstance(b, str) or not a or not b:
        return False
    if a.lower().startswith("0x") and b.lower().startswith("0x"):
        return a.lower() == b.lower()
    return a == b


def liquidity(p):
    return positive((p.get("liquidity") or {}).get("usd")) or 0.0


def consistent_pools(pairs, addr):
    """Return (consistent exact-base pools, rejected outlier pools).

    DexScreener can report a bogus price and inflated liquidity for a single pool.
    Use the unweighted median across pools so that pool cannot outvote the others.
    """
    valid = []
    seen = set()
    for p in pairs or []:
        if not isinstance(p, dict):
            continue
        if not same_address((p.get("baseToken") or {}).get("address"), addr):
            continue
        if addr == STONK and p.get("chainId") != "solana":
            continue
        if positive(p.get("priceUsd")) is None:
            continue
        key = (p.get("chainId"), p.get("pairAddress"))
        if key[1] and key in seen:
            continue
        seen.add(key)
        valid.append(p)
    if len(valid) < 2:
        return valid, []

    liquid = [p for p in valid if liquidity(p) > 0]
    voters = liquid if len(liquid) >= 3 else valid
    prices = [float(p["priceUsd"]) for p in voters]
    median = statistics.median(prices)
    good, bad = [], []
    for p in valid:
        (good if agrees(p["priceUsd"], median) else bad).append(p)

    # Two pools that disagree give no majority. Fail closed rather than guess.
    agreeing = [p for p in voters if p in good]
    if len(voters) == 2 and len(good) < len(valid):
        return [], valid
    if len(agreeing) * 2 <= len(voters) and len(voters) > 1:
        return [], valid
    return good, bad


def best_pool(pairs, addr):
    good, _ = consistent_pools(pairs, addr)
    return max(good, key=liquidity) if good else None
