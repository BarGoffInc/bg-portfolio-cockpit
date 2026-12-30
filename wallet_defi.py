"""Preserve EVM DeFi holdings when Zerion's complex-position feed is unavailable."""
import json
import time
from copy import deepcopy
from datetime import datetime, timezone
from urllib.request import Request, urlopen

UA = "Mozilla/5.0 BG-Portfolio-Cockpit-Refresh/1.0"


def num(x, default=0.0):
    try:
        return float(x) if x is not None else default
    except (TypeError, ValueError):
        return default


def is_complex(p):
    if p.get("feed"):
        return p["feed"] == "only_complex"
    return (p.get("position_type") or "wallet") not in ("wallet", "dust")


def key(p):
    return (str(p.get("chain") or "").lower(), str(p.get("impl") or "").lower(),
            str(p.get("symbol") or "").lower(), str(p.get("position_type") or "wallet"),
            str(p.get("name") or ""))


def matches(a, b):
    if a.get("id") and b.get("id"):
        return a["id"] == b["id"]
    return key(a) == key(b)


def get_json(url, payload=None):
    req = Request(url, data=json.dumps(payload).encode() if payload is not None else None,
                  headers={"User-Agent": UA, "Accept": "application/json", "Content-Type": "application/json"})
    with urlopen(req, timeout=12) as r:
        return json.loads(r.read().decode())


def read_superverse(wallet, selector):
    contract = "0x8c96edc82d111e3c5686f5abe738a82d54d0b887"
    data = selector + wallet[2:].lower().rjust(64, "0")
    for endpoint in ("https://ethereum-rpc.publicnode.com", "https://eth.llamarpc.com"):
        try:
            result = get_json(endpoint, {"jsonrpc": "2.0", "id": 1, "method": "eth_call",
                                         "params": [{"to": contract, "data": data}, "latest"]}).get("result") or ""
            raw = result[2:]
            if len(raw) >= 5 * 64:
                # stakerInfo returns stakerPower, stakedTokens, claimedReward,
                # missedReward, availableToClaim; SUPER and ETH both have 18 decimals.
                return {"staked": int(raw[64:128], 16) / 1e18,
                        "reward": int(raw[256:320], 16) / 1e18}
        except Exception:
            continue
    return None


SUPERVERSE_SELECTOR = "0x4e745f1f"


def restore(aid, wallet, data, prior):
    current = [deepcopy(p) for p in data.get("positions") or []]
    now = datetime.now(timezone.utc).isoformat()
    if data.get("complex_complete", True):
        cache = [deepcopy(p) for p in current if is_complex(p)]
        for p in cache:
            p["last_seen"] = now
        return current, cache, None

    prev_acct = next((a for a in prior.get("accounts") or [] if a.get("id") == aid), {})
    prev = prev_acct.get("evm_complex_cache")
    prior_rows = (prior.get("positions") or {}).get(aid) or []
    if prev is None:
        prev = []
        for row in prior_rows:
            if (row.get("position_type") or "wallet") in ("wallet", "dust"):
                continue
            prev.append({
                "id": row.get("zerion_id"), "impl": row.get("impl"), "symbol": row.get("symbol"),
                "name": row.get("name"), "amount": row.get("qty"), "value_usd": row.get("mv"),
                "price_usd": row.get("mark"), "chain": row.get("chain"),
                "position_type": row.get("position_type"), "feed": "only_complex",
                "last_seen": row.get("carried_from") or prior.get("as_of"),
            })

    unmatched = [p for p in current if is_complex(p)]
    carried = []
    superverse = None
    checked = False
    for old in prev:
        found = next((i for i, p in enumerate(unmatched) if matches(old, p)), None)
        if found is not None:
            unmatched.pop(found)
            continue
        p = deepcopy(old)
        p["feed"] = "only_complex"
        p["carried_from"] = old.get("carried_from") or old.get("last_seen") or prior.get("as_of")
        p.pop("carry_price_source", None)
        p.pop("onchain_verified", None)

        # Zerion's simple feed also reports staked sVVV. Use the live simple
        # balance once and retain the staked classification.
        if str(p.get("symbol") or "").lower() == "svvv" and p.get("position_type") == "staked":
            simple = [x for x in current if not is_complex(x)
                      and str(x.get("symbol") or "").lower() == "svvv"
                      and str(x.get("impl") or "").lower() == str(p.get("impl") or "").lower()]
            if len(simple) == 1:
                live = simple[0]
                for field in ("amount", "price_usd", "value_usd"):
                    p[field] = live.get(field)
                p["carry_price_source"] = "current Zerion wallet feed"
                current.remove(live)
                carried.append(p)
                continue
            if not simple:
                # No longer present in the live simple feed: don't recreate it.
                continue

        if aid == "evm_453e" and p.get("chain") == "ethereum" and p.get("name") == "SuperVerse DAO NFT Staked":
            if not checked:
                superverse = read_superverse(wallet, SUPERVERSE_SELECTOR)
                checked = True
            field = None
            if p.get("symbol") == "SUPER" and p.get("position_type") == "staked":
                field = "staked"
            elif p.get("symbol") == "ETH" and p.get("position_type") == "reward":
                field = "reward"
            if superverse is not None and field:
                p["amount"] = superverse[field]
                p["onchain_verified"] = True
                if p["amount"] <= 0:
                    continue
        elif p.get("position_type") in ("staked", "locked", "deposited"):
            def same_token(x):
                return (str(x.get("impl") or "").lower() == str(p.get("impl") or "").lower()
                        and str(x.get("symbol") or "").lower() == str(p.get("symbol") or "").lower())
            before = sum(num(x.get("qty")) for x in prior_rows
                         if (x.get("position_type") or "wallet") == "wallet" and same_token(x))
            after = sum(num(x.get("amount")) for x in current if not is_complex(x) and same_token(x))
            amount = num(p.get("amount"))
            # The missing stake reappeared as liquid tokens: the live row owns it.
            if amount > 0 and after - before >= amount * 0.99:
                continue
        carried.append(p)

    chains = {"ethereum": "ethereum", "base": "base", "binance-smart-chain": "bsc",
              "zksync-era": "era", "optimism": "optimism", "arbitrum": "arbitrum",
              "polygon": "polygon", "avalanche": "avax"}
    needed = {}
    for i, p in enumerate(carried):
        if p.get("carry_price_source"):
            continue
        impl = str(p.get("impl") or "").lower()
        same = [x for x in current if x not in carried and impl
                and str(x.get("impl") or "").lower() == impl and num(x.get("price_usd")) > 0
                and not x.get("mark_override")]
        if not same and str(p.get("symbol") or "").upper() == "ETH" and impl.endswith(":"):
            same = [x for x in current if x not in carried and str(x.get("symbol") or "").upper() == "ETH"
                    and str(x.get("impl") or "").endswith(":") and num(x.get("price_usd")) > 0]
        if same:
            p["price_usd"] = num(same[0]["price_usd"])
            p["carry_price_source"] = "current Zerion wallet feed"
            continue
        chain, _, token = impl.partition(":")
        if token and chain in chains:
            needed[i] = f"{chains[chain]}:{token}"
        elif str(p.get("symbol") or "").upper() == "ETH":
            needed[i] = "coingecko:ethereum"

    # Venice staked token and its rewards are valued with VVV.
    for i, k in list(needed.items()):
        if str(carried[i].get("symbol") or "").lower() == "svvv":
            vvv = next((x for x in current if x not in carried
                        and str(x.get("symbol") or "").upper() == "VVV" and num(x.get("price_usd")) > 0), None)
            if vvv:
                carried[i]["price_usd"] = num(vvv["price_usd"])
                carried[i]["carry_price_source"] = "current Zerion VVV feed"
                del needed[i]

    if needed:
        try:
            coins = get_json("https://coins.llama.fi/prices/current/" + ",".join(sorted(set(needed.values())))).get("coins") or {}
            for i, k in needed.items():
                q = coins.get(k) or {}
                px, ts = num(q.get("price")), num(q.get("timestamp"))
                if px > 0 and ts and abs(time.time() - ts) <= 3600:
                    carried[i]["price_usd"] = px
                    carried[i]["carry_price_source"] = "DefiLlama"
        except Exception as e:
            print(f"  {aid}: carried DeFi price lookup failed ({type(e).__name__})", flush=True)

    for p in carried:
        if p.get("amount") is not None and p.get("price_usd") is not None:
            p["value_usd"] = num(p["amount"]) * num(p["price_usd"])
        if not p.get("carry_price_source"):
            p["carry_price_source"] = "previous mark (unverified)"

    current.extend(carried)
    cache = [deepcopy(p) for p in current if is_complex(p)]
    for p in cache:
        p.setdefault("last_seen", now)
    warning = str(data.get("complex_error") or "Zerion DeFi positions unavailable")
    warning += f"; {len(carried)} previous DeFi position(s) carried forward"
    return current, cache, warning
