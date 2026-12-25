"""Score every forecast in forecasts.csv against Federal Reserve FX rates.

A forecast says: "I give P% to INSTRUMENT being above LEVEL on DATE."
  Brier score = (probability - outcome)^2. 0 is perfect, 0.25 is a coin flip.
  Skill = 1 - my average Brier / random walk's average Brier. Above 0 beats it.
"""
import math
import subprocess
import sys
from io import StringIO
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent))
from style import plt, save, BLUE, AXIS, INK, MUTED

URL = "https://raw.githubusercontent.com/datasets/exchange-rates/main/data/daily.csv"
NAMES = {"Euro": "EUR", "United Kingdom": "GBP", "Switzerland": "CHF", "Japan": "JPY",
         "Sweden": "SEK", "Norway": "NOK", "Canada": "CAD", "Australia": "AUD",
         "New Zealand": "NZD"}
VOL_DAYS = 60
KEY = ["made_on", "instrument", "above", "resolves_on", "probability", "reason"]


def load_rates(source=URL):
    raw = pd.read_csv(source, parse_dates=["Date"])
    raw = raw[raw["Country"].isin(NAMES)]
    rates = raw.pivot(index="Date", columns="Country", values="Exchange rate").rename(columns=NAMES)
    return rates.loc["1999-01-04":].assign(USD=1.0).ffill()


def price(rates, instrument):
    """EURUSD = USD per EUR. The file quotes every currency as units per USD."""
    base, quote = instrument[:3], instrument[3:]
    return rates[quote] / rates[base]


def random_walk_probability(series, made_on, above, resolves_on):
    """Chance of finishing above the level if the market has no trend.

    Uses only rates published before the forecast date.
    """
    known = series[series.index < made_on]
    daily_vol = np.log(known).diff().iloc[-VOL_DAYS:].std()
    days = max(np.busday_count(made_on.date(), resolves_on.date()), 1)
    z = math.log(known.iloc[-1] / above) / (daily_vol * math.sqrt(days))
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def validate(log, rates):
    """Stop on rows that cannot be scored fairly."""
    problems = []
    if log["id"].duplicated().any():
        problems.append("duplicate id")
    for row in log.itertuples():
        if not 0 < row.probability < 1:
            problems.append(f"{row.id}: probability must be between 0 and 1")
        if row.resolves_on <= row.made_on:
            problems.append(f"{row.id}: resolves_on must be after made_on")
        if len(row.instrument) != 6 or not {row.instrument[:3], row.instrument[3:]} <= set(rates.columns):
            problems.append(f"{row.id}: unknown instrument {row.instrument}")
        if not str(row.reason).strip() or str(row.reason) == "nan":
            problems.append(f"{row.id}: reason is empty")
    if problems:
        raise SystemExit("Invalid log:\n  " + "\n  ".join(problems))


def score(log, rates):
    rows = []
    for f in log.itertuples():
        series = price(rates, f.instrument)
        walk = random_walk_probability(series, f.made_on, f.above, f.resolves_on)
        row = {"id": f.id, "random_walk": round(walk, 4), "status": "open"}
        # First published rate on or after the date, so weekends roll forward.
        due = series[series.index >= f.resolves_on]
        if len(due):
            outcome = int(due.iloc[0] > f.above)
            row |= {"status": "resolved", "final": round(due.iloc[0], 5), "outcome": outcome,
                    "brier": round((f.probability - outcome) ** 2, 4),
                    "random_walk_brier": round((walk - outcome) ** 2, 4)}
        rows.append(row)
    columns = ["id", "status", "final", "outcome", "brier", "random_walk", "random_walk_brier"]
    return pd.DataFrame(rows, columns=columns)


def read_log(source):
    return pd.read_csv(source, parse_dates=["made_on", "resolves_on"], dtype={"id": str})


def audit(path):
    """Use git history to flag calls that were backdated, edited or deleted."""
    def git(*args):
        return subprocess.run(["git", *args], cwd=path.parent, capture_output=True,
                              text=True, check=True).stdout

    first_seen, flags = {}, {}
    history = git("log", "--reverse", "--format=%H %cI", "--", path.name).split("\n")
    versions = [line.split(" ") for line in history if line]
    snapshots = [(when, git("show", f"{commit}:./{path.name}")) for commit, when in versions]
    snapshots.append((pd.Timestamp.now(tz="UTC").isoformat(), path.read_text()))
    for when, text in snapshots:
        committed = pd.Timestamp(when).tz_convert("UTC").tz_localize(None)
        log = read_log(StringIO(text)).set_index("id")
        for missing in set(first_seen) - set(log.index):
            flags[missing] = "deleted"
        for key, row in log.iterrows():
            content = tuple(str(row[k]) for k in KEY)
            if key not in first_seen:
                first_seen[key] = content
                if committed.normalize() > row["made_on"] + pd.Timedelta(days=1):
                    flags[key] = "backdated"
            elif content != first_seen[key]:
                flags[key] = "edited"
    return flags


def baseline_history(rates):
    """How good is the random walk itself? Ask it about 30-day EUR/USD moves since
    2000: will the rate finish above a level 1% below, at, or 1% above today's?"""
    series = price(rates, "EURUSD")
    rows = []
    for start in series.index[(series.index >= "2000-01-01")][::21]:
        end = start + pd.Timedelta(days=30)
        due = series[series.index >= end]
        if not len(due):
            break
        spot = series[series.index < start].iloc[-1]
        for shift in (0.99, 1.0, 1.01):
            p = random_walk_probability(series, start, spot * shift, end)
            rows.append((p, int(due.iloc[0] > spot * shift)))
    return pd.DataFrame(rows, columns=["p", "outcome"])


def calibration(frame):
    """Group forecasts into 10-point buckets: average forecast vs what happened."""
    bucket = (frame["p"] * 10).astype(int)
    grouped = frame.groupby(bucket).agg(p=("p", "mean"), hit=("outcome", "mean"), n=("p", "size"))
    return grouped[grouped["n"] >= 20]


def chart(rates, log, results):
    history = baseline_history(rates)
    points = calibration(history)
    brier = ((history["p"] - history["outcome"]) ** 2).mean()
    fig, ax = plt.subplots(figsize=(6.6, 5))
    ax.plot([0, 100], [0, 100], color=AXIS, linewidth=1.2)
    ax.text(88, 92, "perfect", color=MUTED, ha="right", fontsize=9)
    ax.plot(points["p"] * 100, points["hit"] * 100, "o-", color=BLUE, markersize=8)
    done = results[results["status"] == "resolved"]
    ax.set_xlim(0, 100); ax.set_ylim(0, 100)
    ax.set_xlabel("Forecast probability (%)"); ax.set_ylabel("How often it happened (%)")
    ax.set_title(f"The score to beat: random walk on EUR/USD, Brier {brier:.3f}")
    ax.text(3, 95, f"{len(history):,} questions, 30 days ahead, 2000 to {rates.index[-1].year}\n"
            f"My resolved forecasts so far: {len(done)}", color=INK, va="top", fontsize=9)
    save(fig, HERE / "chart.png")
    print(f"random walk Brier on EUR/USD history: {brier:.4f} over {len(history)} questions")


def main():
    rates = load_rates()
    log = read_log(HERE / "forecasts.csv")
    validate(log, rates)
    results = score(log, rates)
    flags = audit(HERE / "forecasts.csv")
    results["flag"] = results["id"].map(flags).fillna("")
    results.to_csv(HERE / "results.csv", index=False)

    counted = results[(results["status"] == "resolved") & (results["flag"] == "")]
    lines = ["# Scoreboard", "", f"Rates to {rates.index[-1].date()}.", "",
             f"- Forecasts logged: {len(results)}",
             f"- Resolved and counted: {len(counted)}",
             f"- Flagged by the git audit: {len(flags)}"]
    if len(counted):
        mine, walk = counted["brier"].mean(), counted["random_walk_brier"].mean()
        lines += [f"- My Brier score: {mine:.3f}", f"- Random walk Brier score: {walk:.3f}",
                  f"- Skill against random walk: {1 - mine / walk:+.1%}"]
    if len(counted) < 30:
        lines += ["", "Fewer than 30 resolved forecasts: too few to judge skill."]
    if flags:
        lines += ["", "## Flagged"] + [f"- {k}: {v}" for k, v in sorted(flags.items())]
    (HERE / "SCOREBOARD.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines))
    chart(rates, log, results)


if __name__ == "__main__":
    main()
