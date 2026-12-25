"""Download Federal Reserve FX rates and turn them into the risk table the
website calculator uses.

Outputs
  data/fx_weekly.csv                     Wednesday rates, currency units per USD
  ../../client/src/data/fxRisk.json      annualised covariance of weekly returns
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
URL = "https://raw.githubusercontent.com/datasets/exchange-rates/main/data/daily.csv"
NAMES = {
    "Euro": "EUR", "United Kingdom": "GBP", "Switzerland": "CHF", "Japan": "JPY",
    "Sweden": "SEK", "Norway": "NOK", "Denmark": "DKK", "Canada": "CAD",
    "Australia": "AUD", "New Zealand": "NZD", "China": "CNY", "Mexico": "MXN",
    "Brazil": "BRL", "India": "INR", "South Africa": "ZAR", "South Korea": "KRW",
    "Singapore": "SGD",
}
WEEKS = 260  # five years of weekly returns


def main():
    raw = pd.read_csv(URL, parse_dates=["Date"])
    raw = raw[raw["Country"].isin(NAMES)]
    daily = raw.pivot(index="Date", columns="Country", values="Exchange rate").rename(columns=NAMES)
    weekly = daily.loc["1999-01-04":].ffill().resample("W-WED").last()
    weekly = weekly[weekly.index <= daily.index[-1]]
    weekly.index.name = "date"
    weekly.round(5).to_csv(HERE / "data/fx_weekly.csv")

    # Minus sign: the file quotes units per USD, so a rise means the currency FELL.
    returns = -np.log(weekly).diff().iloc[-WEEKS:]
    covariance = returns.cov() * 52
    covariance["USD"] = 0.0          # USD measured against itself never moves
    covariance.loc["USD"] = 0.0
    out = {
        "asOf": str(weekly.index[-1].date()),
        "weeks": WEEKS,
        "source": "Federal Reserve H.10 noon rates",
        "currencies": list(covariance.columns),
        "covariance": covariance.round(8).values.tolist(),
    }
    path = HERE / "../../client/src/data/fxRisk.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(out))
    print("as of", out["asOf"], "| EUR/USD annual volatility",
          f"{covariance.loc['EUR', 'EUR'] ** 0.5:.1%}")


if __name__ == "__main__":
    main()
