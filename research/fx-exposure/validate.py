"""Does "95% margin at risk" mean 95%? Test the formula on 27 years of rates.

For each week: estimate volatility from the previous five years, predict the 95%
worst case for the NEXT year's average rate, then check what actually happened.
A correct model is breached about 5% of the time.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from style import plt, save, BLUE, ORANGE, INK, MUTED

LOOKBACK, YEAR = 260, 52
Z95 = 1.645

# Hypothetical exporter: EUR home currency, figures in EUR m.
EXAMPLE = {"home": "EUR", "revenue": {"EUR": 40, "USD": 45, "GBP": 15},
           "cost": {"EUR": 75, "USD": 12, "GBP": 5}}

PORTFOLIOS = {
    "Example exporter (EUR; long USD, GBP)": ("EUR", {"USD": 33, "GBP": 10}),
    "EUR home, long USD": ("EUR", {"USD": 1}),
    "EUR home, short USD": ("EUR", {"USD": -1}),
    "GBP home, long USD": ("GBP", {"USD": 1}),
    "CHF home, long EUR": ("CHF", {"EUR": 1}),
    "SEK home, long EUR + USD": ("SEK", {"EUR": 1, "USD": 1}),
    "EUR home, long BRL": ("EUR", {"BRL": 1}),
}


def value_in_home(weekly, home, ccy):
    """Price of one unit of ccy in home currency."""
    rates = weekly.assign(USD=1.0)
    return rates[home] / rates[ccy]


def breaches(weekly, home, exposure):
    """1 where the actual loss beat the predicted 95% loss, week by week."""
    values = pd.DataFrame({c: value_in_home(weekly, home, c) for c in exposure})
    weights = np.array(list(exposure.values()), float)
    log_returns = np.log(values).diff().values
    v = values.values
    out = {}
    for t in range(LOOKBACK, len(v) - YEAR):
        cov = np.atleast_2d(np.cov(log_returns[t - LOOKBACK + 1:t + 1], rowvar=False)) * 52
        sigma = np.sqrt(weights @ cov @ weights)
        predicted = Z95 * sigma * np.sqrt(1 / 3)     # /3: average rate over a year
        average_move = v[t + 1:t + YEAR + 1].mean(axis=0) / v[t] - 1
        out[values.index[t]] = weights @ average_move < -predicted
    return pd.Series(out)


def example_risk():
    risk = json.loads((HERE / "../../client/src/data/fxRisk.json").read_text())
    c = pd.DataFrame(risk["covariance"], risk["currencies"], risk["currencies"])
    home = EXAMPLE["home"]
    w = pd.Series({k: EXAMPLE["revenue"][k] - EXAMPLE["cost"][k]
                   for k in EXAMPLE["revenue"] if k != home}, dtype=float)
    cov = pd.DataFrame({j: {i: c.loc[i, j] - c.loc[i, home] - c.loc[home, j] + c.loc[home, home]
                            for i in w.index} for j in w.index})
    at_risk = Z95 * np.sqrt(w @ cov @ w) * np.sqrt(1 / 3)
    revenue = sum(EXAMPLE["revenue"].values())
    ebit = revenue - sum(EXAMPLE["cost"].values())
    return at_risk, ebit, revenue


def main():
    weekly = pd.read_csv(HERE / "data/fx_weekly.csv", parse_dates=["date"], index_col="date")
    rows = []
    for name, (home, exposure) in PORTFOLIOS.items():
        hit = breaches(weekly, home, exposure)
        rows.append({"portfolio": name, "breach_rate": hit.mean(), "weeks": len(hit),
                     "independent_years": len(hit) // YEAR})
    table = pd.DataFrame(rows)
    table.round(4).to_csv(HERE / "data/validation.csv", index=False)
    print(table.to_string(index=False))

    at_risk, ebit, revenue = example_risk()
    (HERE / "data/example.json").write_text(json.dumps(
        {**EXAMPLE, "ebitAtRisk95": round(float(at_risk), 6)}, indent=1))
    print(f"example: EBIT {ebit}, 95% EBIT at risk {at_risk:.2f}, "
          f"margin {ebit / revenue:.1%} -> {(ebit - at_risk) / revenue:.1%}")

    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 3.9), gridspec_kw={"width_ratios": [1, 1.1], "wspace": 1.15})
    hedges = [0, .5, .75, 1]
    for i, h in enumerate(hedges):
        lo, hi = [(ebit + sign * (1 - h) * at_risk) / revenue * 100 for sign in (-1, 1)]
        a.plot([lo, hi], [i, i], color=BLUE, linewidth=8, solid_capstyle="round")
        a.plot(ebit / revenue * 100, i, "o", color=INK, markersize=5)
        a.text(lo, i + .28, f"{lo:.1f}%", ha="center", color=INK, fontsize=9)
        if h < 1:
            a.text(hi, i + .28, f"{hi:.1f}%", ha="center", color=INK, fontsize=9)
    a.set_yticks(range(4), [f"{h:.0%} hedged" for h in hedges])
    a.invert_yaxis(); a.set_ylim(3.6, -.6); a.margins(x=.15); a.grid(axis="y", visible=False)
    a.set_xlabel("EBIT margin, 5th to 95th percentile, before hedge cost (%)")
    a.set_title("Hypothetical exporter: hedging narrows the range")

    y = range(len(table))
    b.barh(y, table["breach_rate"] * 100, height=.55, color=BLUE)
    b.axvline(5, color=ORANGE)
    b.text(5.2, -.72, "5% = model is right", color=MUTED, fontsize=9)
    for i, r in enumerate(table["breach_rate"]):
        b.text(r * 100 + .2, i, f"{r:.1%}", va="center", fontsize=9, color=INK,
               bbox={"facecolor": "white", "edgecolor": "none", "pad": 1})
    b.set_yticks(y, table["portfolio"]); b.set_ylim(len(table) - .5, -1); b.grid(axis="y", visible=False)
    b.set_xlabel("Years where the loss beat the 95% estimate (%)")
    b.set_title("How often the estimate was too small")
    save(fig, HERE / "chart.png")


if __name__ == "__main__":
    main()
