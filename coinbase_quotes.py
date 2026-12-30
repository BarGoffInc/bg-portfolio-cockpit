"""Coinbase crypto marks with fresh fallbacks when Coinbase is stale or suspended.

Every refresh checks Coinbase first. There is no persistent override: as soon as
Coinbase is trading normally and prints a fresh trade, its price is used again.
Public market data only.
"""
import json
import math
import re
import time
import urllib.request
from datetime import datetime, timezone
from urllib.parse import quote, urlencode

MAX_AGE_S = 30 * 60
FUTURE_TOLERANCE_S = 5 * 60
CG = {
    "BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple", "HYPE": "hyperliquid",
    "UNI": "uniswap", "DRIFT": "drift-protocol", "NEAR": "near", "RENDER": "render-token", "RNDR": "render-token",
    "SUI": "sui", "TAO": "bittensor", "ZEC": "zcash", "AKT": "akash-network", "VVV": "venice-token",
    "LINK": "chainlink", "ENA": "ethena", "ASTER": "aster-2", "MORPHO": "morpho", "JUPITER": "jupiter-exchange-solana",
    "CAKE": "pancakeswap-token", "FET": "fetch-ai", "SEI": "sei-network", "VIRTUAL": "virtual-protocol",
    "PYR": "vulcan-forged", "SKY": "sky", "LIGHTER": "lighter", "DOGE": "dogecoin", "ADA": "cardano",
    "AVAX": "avalanche-2", "DOT": "polkadot", "LTC": "litecoin", "BCH": "bitcoin-cash",
    "BNB": "binancecoin", "AAVE": "aave", "ONDO": "ondo-finance", "SUPER": "superverse",
}
# Only verified equivalent assets. Hyperliquid also lists unrelated tokens with similar names.
HL_PERPS = {
    "BTC": "bitcoin", "ETH": "ethereum", "SOL": "solana", "XRP": "ripple", "HYPE": "hyperliquid",
    "UNI": "uniswap", "NEAR": "near", "RENDER": "render-token", "RNDR": "render-token", "SUI": "sui", "TAO": "bittensor",
    "ZEC": "zcash", "AKT": "akash-network", "VVV": "venice-token", "LINK": "chainlink",
    "ENA": "ethena", "ASTER": "aster-2", "MORPHO": "morpho", "CAKE": "pancakeswap-token",
    "FET": "fetch-ai", "SEI": "sei-network", "VIRTUAL": "virtual-protocol", "PYR": "vulcan-forged",
    "SKY": "sky", "DOGE": "dogecoin", "ADA": "cardano", "AVAX": "avalanche-2", "DOT": "polkadot",
    "LTC": "litecoin", "BCH": "bitcoin-cash", "BNB": "binancecoin", "AAVE": "aave",
    "ONDO": "ondo-finance", "SUPER": "superverse", "PONS": "pons",
}
HL_SPOT = {
    "BTC": ("UBTC", "Unit Bitcoin"), "ETH": ("UETH", "Unit Ethereum"),
    "SOL": ("USOL", "Unit Solana"), "HYPE": ("HYPE", "Hyperliquid"),
}


def positive(x):
    try:
        v = float(x)
        return v if math.isfinite(v) and v > 0 else None
    except (TypeError, ValueError):
        return None


def timestamp(x):
    if x is None or x == "":
        return None
    try:
        if isinstance(x, (int, float)):
            v = float(x)
            return datetime.fromtimestamp(v / 1000 if v > 1e11 else v, timezone.utc)
        s = str(x).strip().replace("Z", "+00:00")
        s = re.sub(r"\.(\d+)", lambda m: "." + m.group(1)[:6].ljust(6, "0"), s)
        d = datetime.fromisoformat(s)
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def iso(d):
    return d.astimezone(timezone.utc).isoformat() if d else None


def is_fresh(x, now=None):
    d = timestamp(x)
    if d is None:
        return False
    now = now or datetime.now(timezone.utc)
    age = (now - d).total_seconds()
    return -FUTURE_TOLERANCE_S <= age <= MAX_AGE_S


def suspension(product):
    if not isinstance(product, dict):
        return []
    out = []
    status = str(product.get("status") or "online").lower()
    if status != "online":
        out.append("Coinbase status " + status)
    for key, label in (
        ("trading_disabled", "trading disabled"),
        ("cancel_only", "cancel-only"),
        ("is_disabled", "disabled"),
        ("view_only", "view-only"),
        ("auction_mode", "auction mode"),
    ):
        if product.get(key):
            out.append("Coinbase " + label)
    return out


def request(url, data=None):
    last = None
    for i in range(2):
        try:
            req = urllib.request.Request(
                url,
                data=json.dumps(data).encode() if data is not None else None,
                headers={"User-Agent": "Mozilla/5.0 BG-Portfolio-Cockpit-Refresh/1.0",
                         "Accept": "application/json", "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=15) as r:
                return json.loads(r.read().decode())
        except Exception as e:
            last = e
            code = getattr(e, "code", None)
            if code and code not in (429, 500, 502, 503, 504):
                break
            if i == 0:
                time.sleep(1)
    raise last


def norm(s):
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


class Resolver:
    def __init__(self, get=request, coinbase_private=None):
        self.raw_get = get
        self.private = coinbase_private
        self.cache = {}

    def get(self, url, data=None):
        key = (url, json.dumps(data, sort_keys=True) if data is not None else None)
        if key not in self.cache:
            try:
                self.cache[key] = self.raw_get(url, data) if data is not None else self.raw_get(url)
            except Exception as e:
                self.cache[key] = e
        v = self.cache[key]
        if isinstance(v, Exception):
            raise v
        return v

    def optional(self, url, data=None):
        try:
            return self.get(url, data)
        except Exception:
            return None

    def hl(self, payload):
        return self.optional("https://api.hyperliquid.xyz/info", payload)

    def product(self, product):
        products = self.optional("https://api.exchange.coinbase.com/products")
        if isinstance(products, list):
            for p in products:
                if isinstance(p, dict) and p.get("id") == product:
                    return p, False
            return None, True
        p = self.optional("https://api.exchange.coinbase.com/products/" + quote(product, safe="-"))
        return (p if isinstance(p, dict) and p.get("id") else None), False

    def currency(self, sym):
        c = self.optional("https://api.exchange.coinbase.com/currencies/" + quote(sym, safe=""))
        return c if isinstance(c, dict) and c.get("id") else {}

    def coinbase(self, sym):
        candidates = []
        missing = 0
        for q in ("USD", "USDC"):
            pair = f"{sym}-{q}"
            p, absent = self.product(pair)
            if absent and q == "USDC":
                missing += 1
                continue
            issues = suspension(p)
            tick = {}
            try:
                t = self.get(f"https://api.exchange.coinbase.com/products/{quote(pair, safe='-')}/ticker")
                if isinstance(t, dict):
                    tick = t
            except Exception:
                pass
            px = positive(tick.get("price"))
            c = dict(product=pair, price=px, time=iso(timestamp(tick.get("time"))), issues=list(issues))
            if px is None:
                c["issues"].append("Coinbase ticker unavailable")
            elif not is_fresh(tick.get("time")):
                c["issues"].append("Coinbase last trade is stale or has no valid timestamp")
            candidates.append(c)
            if not c["issues"]:
                return c, candidates

        suspended = any(suspension(self.product(c["product"])[0]) for c in candidates)
        # Keep the existing Advanced Trade fallbacks, but only accept timestamped,
        # fresh trades from an unrestricted product. Never let them restore a stale mark.
        if self.private and not suspended:
            pair = f"{sym}-USD"
            product = {}
            try:
                product = self.private(f"/api/v3/brokerage/market/products/{pair}") or {}
            except Exception:
                pass
            blocked = suspension(product)
            if blocked:
                candidates.append(dict(product=pair, price=positive(product.get("price")), time=None, issues=blocked))
            else:
                tick = {}
                try:
                    data = self.private(f"/api/v3/brokerage/products/{pair}/ticker") or {}
                    trades = data.get("trades") or []
                    if trades:
                        tick = trades[0]
                    elif data.get("price") and data.get("time"):
                        tick = data
                except Exception:
                    pass
                if not tick:
                    data = self.optional(f"https://api.coinbase.com/api/v3/brokerage/market/products/{pair}/ticker?limit=1") or {}
                    trades = data.get("trades") or [] if isinstance(data, dict) else []
                    if trades:
                        tick = trades[0]
                px = positive(tick.get("price"))
                if px and product.get("product_id") == pair and is_fresh(tick.get("time")):
                    c = dict(product=pair, price=px, time=iso(timestamp(tick["time"])), issues=[])
                    return c, candidates
        return None, candidates

    def identity(self, sym):
        c = self.currency(sym)
        name = c.get("name") or ""
        return c, name

    def cg_id(self, sym):
        if sym in CG:
            return CG[sym]
        c, name = self.identity(sym)
        # Match exact contract first, to avoid ticker collisions.
        platforms = {"ethereum": "ethereum", "base": "base", "solana": "solana", "arbitrum": "arbitrum-one",
                     "optimism": "optimistic-ethereum", "polygon": "polygon-pos", "bsc": "binance-smart-chain",
                     "avalanche": "avalanche"}
        for n in c.get("supported_networks") or []:
            addr = n.get("contract_address")
            chain = platforms.get(n.get("id"))
            if addr and chain:
                d = self.optional(
                    f"https://api.coingecko.com/api/v3/coins/{chain}/contract/{quote(addr, safe='')}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false")
                if isinstance(d, dict) and d.get("id") and str(d.get("symbol", "")).upper() == sym.upper():
                    return d["id"]
        if name:
            d = self.optional("https://api.coingecko.com/api/v3/search?" + urlencode({"query": name})) or {}
            matches = [x for x in (d.get("coins") or []) if isinstance(x, dict)
                       and str(x.get("symbol", "")).upper() == sym.upper() and norm(x.get("name")) == norm(name)]
            # Only trust unambiguous identity: multiple coins can share a name and ticker.
            if len(matches) == 1:
                return matches[0]["id"]
        return None

    def hl_live_time(self, coin):
        d = self.hl({"type": "l2Book", "coin": coin})
        if not isinstance(d, dict) or not is_fresh(d.get("time")):
            return None
        levels = d.get("levels") or []
        if len(levels) != 2 or not levels[0] or not levels[1]:
            return None
        bid, ask = positive(levels[0][0].get("px")), positive(levels[1][0].get("px"))
        if not bid or not ask or ask < bid:
            return None
        # A very wide book is not a reliable valuation.
        if (ask - bid) / ((ask + bid) / 2) > 0.05:
            return None
        return dict(time=d["time"], mid=(bid + ask) / 2)

    def hyperliquid(self, sym):
        # Do not translate ambiguous Coinbase symbols (old LIT / JUP products, etc.).
        identity_ok = True
        c = self.currency(sym)
        name = c.get("name")
        spot = sym in HL_SPOT or sym in HL_PERPS
        if not spot:
            return None

        # Known native names must match when Coinbase supplies a currency record.
        expected = {
            "BTC": ("bitcoin",), "ETH": ("ethereum",), "SOL": ("solana",), "HYPE": ("hyperliquid",),
            "TAO": ("bittensor",), "SUI": ("sui",), "PYR": ("vulcanforged",), "SKY": ("sky",),
            "PONS": ("pons",),
        }
        if name and sym in expected and norm(name) not in expected[sym]:
            identity_ok = False
        if not identity_ok:
            return None

        if sym in HL_SPOT:
            token_name, full_name = HL_SPOT[sym]
            d = self.hl({"type": "spotMetaAndAssetCtxs"})
            if isinstance(d, list) and len(d) == 2:
                tokens = {t["index"]: t for t in d[0].get("tokens") or []}
                contexts = {x.get("coin"): x for x in d[1] if isinstance(x, dict)}
                for u in d[0].get("universe") or []:
                    pair = u.get("tokens") or []
                    if len(pair) != 2:
                        continue
                    base, q = tokens.get(pair[0]) or {}, tokens.get(pair[1]) or {}
                    if base.get("name") != token_name or base.get("fullName") != full_name or q.get("name") != "USDC":
                        continue
                    ctx = contexts.get(u.get("name")) or {}
                    if not positive(ctx.get("dayNtlVlm")):
                        continue
                    live = self.hl_live_time(u["name"])
                    px = positive(ctx.get("midPx")) or positive(ctx.get("markPx"))
                    if live and px and abs(px / live["mid"] - 1) <= 0.03:
                        return dict(price=px, source=f"Hyperliquid spot {token_name}/USDC",
                                    time=iso(timestamp(live["time"])))

        if sym in HL_PERPS:
            d = self.hl({"type": "metaAndAssetCtxs"})
            if isinstance(d, list) and len(d) == 2:
                for u, ctx in zip(d[0].get("universe") or [], d[1]):
                    if u.get("name") != sym or u.get("isDelisted"):
                        continue
                    px = positive(ctx.get("markPx"))
                    live = self.hl_live_time(sym)
                    if live and px and abs(px / live["mid"] - 1) <= 0.03:
                        return dict(price=px, source=f"Hyperliquid mark {sym}", time=iso(timestamp(live["time"])))
        return None

    def coingecko(self, sym):
        cid = self.cg_id(sym)
        if not cid:
            return None
        d = self.optional("https://api.coingecko.com/api/v3/simple/price?" +
                          urlencode({"ids": cid, "vs_currencies": "usd", "include_last_updated_at": "true"})) or {}
        q = d.get(cid) or {}
        px = positive(q.get("usd"))
        if px and is_fresh(q.get("last_updated_at")):
            return dict(price=px, source=f"CoinGecko ({cid})", time=iso(timestamp(q["last_updated_at"])))
        return None

    def resolve(self, sym):
        checked = datetime.now(timezone.utc).isoformat()
        good, candidates = self.coinbase(sym)
        currency = {}
        # Coinbase can delist a currency independently of reporting a product.
        if good:
            return dict(symbol=sym, status="coinbase", price=good["price"],
                        source="Coinbase " + good["product"], time=good["time"], checked_at=checked,
                        coinbase_price=good["price"], coinbase_time=good["time"], issues=[])

        useful = [c for c in candidates if c.get("price") or any("status" in i or "cancel-only" in i or "disabled" in i for i in c["issues"])]
        main = next((c for c in candidates if c.get("product") == f"{sym}-USD"), candidates[0] if candidates else {})
        if not useful and self.currency(sym):
            currency = self.currency(sym)
        issues = list(main.get("issues") or [])
        cs = str(currency.get("status") or "online").lower()
        if cs != "online":
            issues.append("Coinbase currency " + cs)
        alt = None
        for provider in (self.hyperliquid, self.coingecko):
            try:
                alt = provider(sym)
            except Exception:
                alt = None
            if alt:
                break
        result = dict(symbol=sym, checked_at=checked, coinbase_price=main.get("price"),
                      coinbase_time=main.get("time"), issues=issues or ["Coinbase quote unavailable"])
        if alt:
            result.update(status="fallback", price=alt["price"], source=alt["source"], time=alt["time"])
        else:
            result.update(status="unresolved", price=None, source=None, time=None)
        return result
