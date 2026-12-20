#!/usr/bin/env python3
"""Build data/ck.json: Card Kingdom retail price (USD) per card name.

Reads Card Kingdom's public price list and keeps, for each card name, the
cheapest non-foil RETAIL price (not the buylist). Copies in stock win over
copies out of stock. Run daily by .github/workflows/ck-prices.yml.
"""
import json, sys, time, urllib.request

URL = "https://api.cardkingdom.com/api/v2/pricelist"
SKIP_VARIATIONS = {"Not Tournament Legal"}


def main(out_path):
    req = urllib.request.Request(URL, headers={"User-Agent": "grimorio-de-mana price builder", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = json.load(r)["data"]
    best = {}
    for x in data:
        if x.get("is_foil") == "true" or x.get("variation") in SKIP_VARIATIONS:
            continue
        try:
            p = float(x.get("price_retail") or 0)
        except ValueError:
            continue
        if p <= 0:
            continue
        name = x["name"].lower()
        key = (0 if (x.get("qty_retail") or 0) > 0 else 1, p)
        if name not in best or key < best[name]:
            best[name] = key
    prices = {n: round(k[1], 2) for n, k in sorted(best.items())}
    if len(prices) < 10000:
        sys.exit("price list looks too small (%d cards), keeping the old file" % len(prices))
    out = {"at": time.strftime("%Y-%m-%d"), "src": "Card Kingdom retail, cheapest non-foil", "p": prices}
    with open(out_path, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    print("wrote %d prices" % len(prices))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data/ck.json")
