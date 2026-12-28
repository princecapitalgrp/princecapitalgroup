"""Download the three public series and save data/daily.csv.

eurusd  Federal Reserve H.10 noon New York rate, USD per EUR
us2y    US Treasury 2-year par yield, %
eur2y   ECB AAA government curve, 2-year spot rate, %
"""
from io import StringIO
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).parent
FX = "https://raw.githubusercontent.com/datasets/exchange-rates/main/data/daily.csv"
ECB = ("https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y"
       "?format=csvdata&startPeriod=2004-09-01")
UST = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
       "daily-treasury-rates.csv/{y}/all?type=daily_treasury_yield_curve"
       "&field_tdr_date_value={y}&page&_format=csv")


def get(url):
    response = requests.get(url, timeout=60)
    response.raise_for_status()
    return pd.read_csv(StringIO(response.text))


def main():
    fx = pd.read_csv(FX, parse_dates=["Date"])
    fx = fx[fx["Country"] == "Euro"].set_index("Date")["Exchange rate"].dropna()

    ecb = get(ECB)
    eur2y = pd.Series(ecb["OBS_VALUE"].values, pd.to_datetime(ecb["TIME_PERIOD"]))

    years = [get(UST.format(y=y)) for y in range(2004, pd.Timestamp.today().year + 1)]
    ust = pd.concat(years)
    us2y = pd.Series(ust["2 Yr"].values, pd.to_datetime(ust["Date"], format="%m/%d/%Y")).sort_index()

    daily = pd.DataFrame({"eurusd": (1 / fx).round(5)})        # source quotes EUR per USD
    # Holidays differ, so carry a yield forward for at most five days.
    daily["us2y"] = us2y.reindex(daily.index, method="ffill", tolerance=pd.Timedelta(days=5))
    daily["eur2y"] = eur2y.reindex(daily.index, method="ffill", tolerance=pd.Timedelta(days=5)).round(4)
    daily = daily.loc[eur2y.index[0]:]
    daily.index.name = "date"
    print(f"{len(daily)} days, {daily.index[0].date()} to {daily.index[-1].date()}")
    print("missing:", daily.isna().sum().to_dict())
    daily.dropna().to_csv(HERE / "data/daily.csv")


if __name__ == "__main__":
    main()
