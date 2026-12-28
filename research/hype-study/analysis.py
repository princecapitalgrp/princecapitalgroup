"""Is HYPE just Bitcoin beta? The rules are fixed in SPEC.md.

Reads data/daily.csv and, if present, data/etf_flows.csv (date, net_flow_musd).
Writes beta.csv, results.csv and chart.png.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from style import plt, save, BLUE, ORANGE, AXIS, INK, MUTED

LAGS = 5                  # Newey-West: allows for correlated errors over 5 days
MIN_ETF_DAYS = 60


def ols(y, x):
    """Regression with Newey-West standard errors."""
    data = pd.concat([y.rename("y"), x], axis=1).dropna()
    return sm.OLS(data["y"], sm.add_constant(data.drop(columns="y"))).fit(
        cov_type="HAC", cov_kwds={"maxlags": LAGS})


def standardise(x):
    return (x - x.mean()) / x.std()


def load():
    d = pd.read_csv(HERE / "data/daily.csv", parse_dates=["date"], index_col="date").asfreq("D")
    out = pd.DataFrame({
        "hype": np.log(d["hype"]).diff() * 100,              # daily returns in %
        "btc": np.log(d["btc"]).diff() * 100,
        # Buybacks relative to their own recent level; the dollar amount trends.
        "buybacks": np.log(d["buybacks"] / d["buybacks"].rolling(30).mean().shift(1)),
        "funding": d["funding"],
    })
    path = HERE / "data/etf_flows.csv"
    if path.exists():
        flows = pd.read_csv(path, parse_dates=["date"], index_col="date")["net_flow_musd"]
        if flows.notna().sum() >= MIN_ETF_DAYS:
            out["etf_flows"] = flows                         # blank on days ETFs do not trade
    return out.iloc[1:]


def drivers_test(d, names, sample, lag):
    """Effect of each driver on HYPE's return after removing same-day Bitcoin.

    lag=0 is association. lag=1 uses yesterday's drivers, so it can test prediction.
    """
    x = d[names].dropna() if "etf_flows" in names else d[names]
    x = x.shift(lag)                       # for ETF flows: previous trading day
    data = pd.concat([d[["hype", "btc"]], x], axis=1).dropna()
    x = data[names].apply(standardise)
    base = ols(data["hype"], data[["btc"]])
    full = ols(data["hype"], pd.concat([data[["btc"]], x], axis=1))
    half = len(data) // 2
    halves = [ols(p["hype"], pd.concat([p[["btc"]], x.loc[p.index]], axis=1)).params
              for p in (data.iloc[:half], data.iloc[half:])]
    rows = []
    for name in names:
        low, high = full.conf_int().loc[name]
        same_sign = np.sign(halves[0][name]) == np.sign(halves[1][name])
        rows.append({
            "sample": sample, "timing": "previous day" if lag else "same day", "driver": name,
            "effect_pct_per_sd": full.params[name], "low95": low, "high95": high,
            "p": full.pvalues[name], "same_sign_both_halves": same_sign, "days": len(data),
            "r2_btc_only": base.rsquared, "r2_with_drivers": full.rsquared,
            "passes": bool(lag and full.pvalues[name] < 0.05 / len(names) and same_sign),
        })
    return rows


def main():
    d = load()
    beta = ols(d["hype"], d[["btc"]])
    low, high = beta.conf_int().loc["btc"]
    print(f"{len(d)} days, {d.index[0].date()} to {d.index[-1].date()}")
    print(f"beta {beta.params['btc']:.2f} (95% {low:.2f} to {high:.2f}), R2 {beta.rsquared:.1%}")
    print(f"daily alpha {beta.params['const']:.3f}% (p = {beta.pvalues['const']:.2f})")

    # Added after seeing the chart (see SPEC.md, Deviations): is one beta enough?
    half = len(d) // 2
    calm = d.drop(d["btc"].abs().nlargest(5).index)
    checks = []
    for name, part in (("full sample", d), ("first half", d.iloc[:half]),
                       ("second half", d.iloc[half:]), ("without 5 biggest BTC days", calm)):
        fit = ols(part["hype"], part[["btc"]])
        lo, hi = fit.conf_int().loc["btc"]
        checks.append({"sample": name, "from": part.index[0].date(), "days": len(part),
                       "beta": fit.params["btc"], "low95": lo, "high95": hi, "r2": fit.rsquared})
    checks = pd.DataFrame(checks)
    checks.round(4).to_csv(HERE / "beta.csv", index=False)
    print(checks.round(2).to_string(index=False))

    rows = []
    for lag in (0, 1):
        rows += drivers_test(d, ["buybacks", "funding"], "full history", lag)
        if "etf_flows" in d:
            rows += drivers_test(d, ["buybacks", "funding", "etf_flows"], "ETF era", lag)
    results = pd.DataFrame(rows)
    results.round(5).to_csv(HERE / "results.csv", index=False)
    print(results.round(3).to_string(index=False))
    chart(d, beta, results)


def chart(d, beta, results):
    rolling = d["hype"].rolling(90).cov(d["btc"]) / d["btc"].rolling(90).var()
    print(f"90-day beta range {rolling.min():.2f} to {rolling.max():.2f}, latest {rolling.iloc[-1]:.2f}")
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4), gridspec_kw={"width_ratios": [1.3, 1], "wspace": 0.45})
    a.plot(rolling.index, rolling, color=BLUE)
    a.axhline(beta.params["btc"], color=MUTED, linewidth=1)
    a.text(rolling.index[-1], beta.params["btc"], f" {beta.params['btc']:.2f}\n average", color=MUTED, va="center", fontsize=9)
    a.set_ylim(0); a.set_ylabel("90-day beta to Bitcoin")
    a.set_title(f"Bitcoin explains {beta.rsquared:.0%} of HYPE's daily moves")
    a.xaxis.set_major_locator(plt.matplotlib.dates.MonthLocator(interval=5))
    a.xaxis.set_major_formatter(plt.matplotlib.dates.DateFormatter("%b %Y"))

    label = {"buybacks": "Buybacks", "funding": "Funding", "etf_flows": "ETF flows"}
    rows = results[(results["sample"] == "full history")]
    if "etf_flows" in d:
        rows = pd.concat([rows, results[results["driver"] == "etf_flows"]])
    names = list(rows["driver"].unique())
    for timing, colour, shift in (("same day", ORANGE, -.14), ("previous day", BLUE, .14)):
        part = rows[rows["timing"] == timing]
        for i, r in enumerate(part.itertuples()):
            b.plot([r.low95, r.high95], [i + shift] * 2, color=colour, linewidth=3)
            b.plot(r.effect_pct_per_sd, i + shift, "o", color=colour, markersize=8,
                   label=timing if i == 0 else None)
    b.axvline(0, color=AXIS, linewidth=1)
    b.set_yticks(range(len(names)), [label[n] for n in names]); b.set_ylim(len(names) - .4, -.6)
    b.grid(axis="y", visible=False); b.legend(title="Driver measured", loc="best")
    b.set_xlabel("Change in HYPE's daily return (%)\nper one standard deviation, with 95% range")
    b.set_title("What the rest responds to")
    save(fig, HERE / "chart.png")


if __name__ == "__main__":
    main()
