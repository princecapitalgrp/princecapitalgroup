"""Backtest of the 5-Factor system. The rules are fixed in SPEC.md.

Reads data/daily.csv (date, eurusd, us2y, eur2y). Writes results.csv,
trades.csv and chart.png.
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from style import plt, save, BLUE, ORANGE, AQUA, AXIS, INK, MUTED

HOLD = 10                 # trading days
TRADE_COST = 0.00015      # 1.5 basis points per round trip
FINANCING = 0.005         # broker markup, per year
SPLIT = pd.Timestamp("2019-01-01")
PUBLISHED = pd.Timestamp("2026-03-29")
VARIANTS = {"A-fade": BLUE, "A-follow": ORANGE, "B-fade": AQUA}
ALPHA = 0.05 / len(VARIANTS)


def signals(d):
    """Position wanted at the close of each day. +1 = long EUR/USD.

    Every line uses today's or earlier data only.
    """
    spread = (d["us2y"] - d["eur2y"]) * 100                       # basis points
    z = (spread - spread.rolling(60).mean()) / spread.rolling(60).std()
    s = np.sign(z)                                                # +1: US yield advantage is high
    ret = np.log(d["eurusd"]).diff()

    direction = np.sign(ret)
    run = direction.groupby((direction != direction.shift()).cumsum()).cumcount() + 1
    vol = ret.rolling(20).std()

    factors = pd.DataFrame({
        "BB": z.abs() >= 2.3,
        "CQ": (run >= 6) & (direction == -s),
        "CN": s * spread.diff(5) > 5,
        "CH": s * z.diff(5) > 0.4,
        "CE": vol < vol.rolling(252).quantile(1 / 3),
    })
    passed = factors.sum(axis=1)
    size_a = passed.map({3: 0.005, 4: 0.0075, 5: 0.01}).fillna(0.0)
    gate_b = (z.abs() >= 2.0) & (s * spread.diff(5) < 0) & (s * d["us2y"].diff() < 0)

    out = pd.DataFrame({"stop": vol * np.sqrt(HOLD)}, index=d.index)
    out["A-fade"] = s * size_a
    out["A-follow"] = -s * size_a
    out["B-fade"] = s * gate_b * 0.01
    ready = vol.rolling(252).quantile(1 / 3).notna() & z.notna()
    out.loc[~ready, list(VARIANTS)] = 0.0
    return out, factors[ready]


def gate_overlap(d):
    """System B: how many days survive each gate in turn?"""
    spread = (d["us2y"] - d["eur2y"]) * 100
    z = (spread - spread.rolling(60).mean()) / spread.rolling(60).std()
    s = np.sign(z)
    extreme = z.abs() >= 2.0
    turning = extreme & (s * spread.diff(5) < 0)
    confirmed = turning & (s * d["us2y"].diff() < 0)
    return pd.Series({"days with a z-score": z.notna().sum(), "z-score beyond 2.0": extreme.sum(),
                      "and spread reverting": turning.sum(), "and US 2Y confirms": confirmed.sum()})


def one_trade(d, t, side, stop, cost_multiple=1.0):
    """Signal at row t, enter at row t+1. Returns (exit row, gross, net), where
    1.0 means a gain equal to the planned risk."""
    price = d["eurusd"].values
    entry = t + 1
    exit_ = min(entry + HOLD, len(price) - 1)
    for k in range(entry + 1, exit_ + 1):
        if side * (price[k] / price[entry] - 1) <= -stop:
            exit_ = k
            break
    gross = side * (price[exit_] / price[entry] - 1)
    years = (d.index[exit_] - d.index[entry]).days / 365
    # Long EUR/USD earns the euro rate and pays the dollar rate.
    carry = side * (d["eur2y"].values[t] - d["us2y"].values[t]) / 100 * years
    costs = (TRADE_COST + FINANCING * years) * cost_multiple
    return exit_, gross / stop, (gross + carry - costs) / stop


def run(d, sig, variant, cost_multiple=1.0):
    trades, t = [], 0
    wanted, stops = sig[variant].values, sig["stop"].values
    while t < len(d) - 2:
        if wanted[t] == 0:
            t += 1
            continue
        side, risk = np.sign(wanted[t]), abs(wanted[t])
        exit_, gross, net = one_trade(d, t, side, stops[t], cost_multiple)
        trades.append({"variant": variant, "entry": d.index[t + 1], "exit": d.index[exit_],
                       "side": int(side), "risk": risk, "gross": gross * risk, "net": net * risk})
        t = exit_                     # next signal can come on the exit day
    return pd.DataFrame(trades, columns=["variant", "entry", "exit", "side", "risk", "gross", "net"])


def random_benchmark(d, sig, trades, period, runs=5000, seed=1):
    """Mean trade if entry dates and directions had been drawn at random."""
    rng = np.random.default_rng(seed)
    rows = np.flatnonzero(period[:-2] & sig["stop"].notna().values[:-2])
    pool = np.array([[one_trade(d, t, side, sig["stop"].iloc[t])[2] for side in (1, -1)] for t in rows])
    risk = trades["risk"].values
    picks = pool[rng.integers(len(pool), size=(runs, len(risk))), rng.integers(2, size=(runs, len(risk)))]
    return (picks * risk).mean(axis=1)


def summarise(trades, years):
    r = trades["net"]
    n = len(r)
    if n < 2:
        return {"trades": n}
    se = r.std() / np.sqrt(n)
    equity = (1 + r).cumprod()
    peak = np.maximum(equity.cummax(), 1)
    return {
        "trades": n, "win_rate": (r > 0).mean(), "mean_gross": trades["gross"].mean(),
        "mean_net": r.mean(), "low95": r.mean() - 1.96 * se, "high95": r.mean() + 1.96 * se,
        "p_one_sided": stats.t.sf(r.mean() / se, n - 1),
        "detectable": (stats.norm.isf(ALPHA) + stats.norm.isf(0.2)) * se,   # 80% power
        "annual_net": equity.iloc[-1] ** (1 / years) - 1,
        "max_drawdown": (equity / peak - 1).min(),
    }


def main():
    d = pd.read_csv(HERE / "data/daily.csv", parse_dates=["date"], index_col="date")
    sig, factors = signals(d)
    start = factors.index[0]
    periods = {"in-sample": (start, SPLIT), "out-of-sample": (SPLIT, d.index[-1] + pd.Timedelta(days=1)),
               "after publication": (PUBLISHED, d.index[-1] + pd.Timedelta(days=1))}

    results, all_trades = [], []
    for variant in VARIANTS:
        trades = run(d, sig, variant)
        doubled = run(d, sig, variant, cost_multiple=2.0)
        all_trades.append(trades)
        for name, (a, b) in periods.items():
            inside = lambda x: x[(x["entry"] >= a) & (x["entry"] < b)]
            part = inside(trades)
            row = {"variant": variant, "period": name, **summarise(part, (b - a).days / 365.25)}
            if len(part) >= 2 and name != "after publication":
                bench = random_benchmark(d, sig, part, np.asarray((d.index >= a) & (d.index < b)))
                row["beats_random"] = (part["net"].mean() > bench).mean()
                row["mean_net_double_cost"] = inside(doubled)["net"].mean()
            results.append(row)
    results, trades = pd.DataFrame(results), pd.concat(all_trades)
    results["edge"] = (results["mean_net"] > 0) & (results["p_one_sided"] < ALPHA)
    results.round(6).to_csv(HERE / "results.csv", index=False)
    trades.to_csv(HERE / "trades.csv", index=False, float_format="%.6f")
    print(f"{start.date()} to {d.index[-1].date()}")
    print((factors.mean() * 100).round(1).rename("% of days passed").to_string())
    print("System B gates:", gate_overlap(d).to_dict())
    print(results.round(4).T.to_string())
    chart(trades, results, start, d.index[-1])


def chart(trades, results, start, end):
    fig, (a, b) = plt.subplots(1, 2, figsize=(11, 4.2), gridspec_kw={"width_ratios": [1.6, 1], "wspace": 0.35})
    for variant, colour in VARIANTS.items():
        t = trades[trades["variant"] == variant]
        x = [start, *t["exit"], end]
        y = [0, *(((1 + t["net"]).cumprod() - 1) * 100)]
        a.step(x, [*y, y[-1]], where="post", color=colour, label=variant)
    a.axhline(0, color=AXIS, linewidth=1)
    a.axvline(SPLIT, color=MUTED, linewidth=1)
    a.text(SPLIT, 1.01, " out-of-sample", transform=a.get_xaxis_transform(), color=MUTED, fontsize=9)
    a.set_ylabel("Cumulative return after costs (%)")
    a.set_title("Growth of the account", pad=18); a.legend(loc="best")

    oos = results[results["period"] == "out-of-sample"].reset_index(drop=True)
    for i, r in oos.iterrows():
        if pd.isna(r["mean_net"]):
            continue
        b.plot([r["low95"] * 1e4, r["high95"] * 1e4], [i, i], color=VARIANTS[r["variant"]], linewidth=3)
        b.plot(r["mean_net"] * 1e4, i, "o", color=VARIANTS[r["variant"]], markersize=9)
        b.text(r["mean_net"] * 1e4, i - .2, f"{r['mean_net'] * 1e4:+.0f}", ha="center", color=INK, fontsize=9)
    b.axvline(0, color=AXIS, linewidth=1)
    b.set_yticks(range(len(oos)), [f"{r['variant']} (n={r['trades']})" for _, r in oos.iterrows()])
    b.set_ylim(len(oos) - .4, -.6); b.grid(axis="y", visible=False)
    b.set_xlabel("Average return per trade, bps of account")
    b.set_title("Out-of-sample, with 95% range", pad=18)
    save(fig, HERE / "chart.png")


if __name__ == "__main__":
    main()
