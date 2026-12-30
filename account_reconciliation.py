"""Reconcile every account total with its listed positions."""
import math


def account_mismatches(book):
    errors = []
    accounts = book.get("accounts") or []
    positions = book.get("positions") or {}
    known = {a.get("id") for a in accounts}
    for k, rows in positions.items():
        if k not in known and rows:
            errors.append(f"book.json {k}: listed positions have no matching account")
    for a in accounts:
        k = a.get("id")
        rows = positions.get(k)
        value = a.get("value")
        if rows is None:
            errors.append(f"book.json {k}: account has no position list")
            continue
        if value is None:
            errors.append(f"book.json {k}: account value is missing")
            continue
        listed = sum(float(p.get("mv") or 0) for p in rows)
        # E*TRADE and Robinhood keep cash outside their position lists.
        cash = float(a.get("cash") or 0) if k in ("etrade", "robinhood") else 0.0
        tolerance = 0.10
        diff = round(float(value) - listed - cash, 2)
        if not math.isfinite(diff) or abs(diff) > tolerance:
            errors.append(
                f"book.json {k}: account value {float(value):,.2f} != listed positions {listed:,.2f}"
                + (f" + broker cash {cash:,.2f}" if k in ("etrade", "robinhood") else "")
                + f" (difference {diff:,.2f})")
        chains = a.get("chains")
        if isinstance(chains, dict) and (chains or rows):
            chain_sum = sum(float(v or 0) for v in chains.values())
            cd = round(float(value) - chain_sum, 2)
            if not math.isfinite(cd) or abs(cd) > tolerance:
                errors.append(
                    f"book.json {k}: account value {float(value):,.2f} != chain breakdown {chain_sum:,.2f}"
                    f" (difference {cd:,.2f})")
    bt = (book.get("totals") or {}).get("book_usd")
    if bt is not None:
        total = round(sum(float(a.get("value") or 0) for a in accounts), 2)
        if abs(float(bt) - total) > 0.10:
            errors.append(f"book.json: book value {float(bt):,.2f} != sum of accounts {total:,.2f}")
    return errors
