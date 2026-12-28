"""Download the public HYPE series and save data/daily.csv (UTC days).

hype, btc   Hyperliquid perpetual closing prices, USD
funding     sum of the day's 24 hourly HYPE funding rates
buybacks    DefiLlama "holders revenue": fees used to buy HYPE, USD
"""
import time
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).parent
HL = "https://api.hyperliquid.xyz/info"
LLAMA = "https://api.llama.fi/summary/fees/hyperliquid?dataType=dailyHoldersRevenue"
START = 1732000000000          # Nov 2024, before HYPE launched


def ask(body):
    for attempt in range(5):
        response = requests.post(HL, json=body, timeout=60)
        if response.status_code != 429:
            break
        time.sleep(2 ** attempt)
    response.raise_for_status()
    return response.json()


def closes(coin):
    now = int(time.time() * 1000)
    candles = ask({"type": "candleSnapshot",
                   "req": {"coin": coin, "interval": "1d", "startTime": START, "endTime": now}})
    return pd.Series({pd.to_datetime(c["t"], unit="ms"): float(c["c"]) for c in candles})


def funding():
    rows, start = [], START
    while True:                # the API returns 500 hours at a time
        page = ask({"type": "fundingHistory", "coin": "HYPE", "startTime": start})
        if not page:
            break
        rows += page
        start = page[-1]["time"] + 1
        time.sleep(0.4)
    hourly = pd.Series([float(r["fundingRate"]) for r in rows],
                       pd.to_datetime([r["time"] for r in rows], unit="ms"))
    daily = hourly.resample("D")
    return daily.sum().where(daily.count() >= 23)      # drop days with missing hours


def main():
    chart = requests.get(LLAMA, timeout=60).json()["totalDataChart"]
    buybacks = pd.Series({pd.to_datetime(t, unit="s"): float(v) for t, v in chart})
    daily = pd.DataFrame({"hype": closes("HYPE"), "btc": closes("BTC"),
                          "funding": funding(), "buybacks": buybacks})
    daily.index.name = "date"
    today = pd.Timestamp.now(tz="UTC").tz_localize(None).normalize()
    daily = daily[(daily.index < today) & daily["hype"].notna()]   # today is not finished
    daily["funding"] = daily["funding"].round(9)
    daily.to_csv(HERE / "data/daily.csv")
    print(f"{len(daily)} days, {daily.index[0].date()} to {daily.index[-1].date()}")
    print("missing:", daily.isna().sum().to_dict(), "| zero buyback days:", (daily["buybacks"] <= 0).sum())
    print(daily.describe().to_string())


if __name__ == "__main__":
    main()
