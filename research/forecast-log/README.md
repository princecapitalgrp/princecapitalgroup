# Public forecast log

**Question:** are my market calls better than assuming markets have no trend?

Every call has a date, a level, a deadline and a probability. A script scores it
automatically, and git history shows whether it was changed afterwards.

**Status:** see [SCOREBOARD.md](SCOREBOARD.md).

![The random walk is well calibrated, so it is a fair benchmark](chart.png)

The chart shows the benchmark, not my record. A random walk with no opinion
scored **0.232** on 1,002 EUR/USD questions since 2000 (lower is better), and its
probabilities were close to what happened. That is what I have to beat.

## Add a forecast

Add a row to `forecasts.csv` and commit it the same day:

| Column | Meaning |
|---|---|
| `id` | Any unique name, such as `2027-001` |
| `made_on` | Today, `YYYY-MM-DD` |
| `instrument` | `EURUSD`, `USDJPY`, `EURCHF`: any pair of USD, EUR, GBP, CHF, JPY, SEK, NOK, CAD, AUD, NZD |
| `above` | The level |
| `resolves_on` | The deadline |
| `probability` | Your chance, 0 to 1, that the rate is **above** the level on that date |
| `reason` | One line. Use quotes if it contains a comma |

To forecast a fall, use a probability below 0.5.

## Scoring

- **Brier score** = (probability - outcome)². 0 is perfect; always saying 50% earns 0.25.
- **Skill** = 1 - my score / random walk's score. Above zero beats the benchmark.
- The benchmark sees only rates published before the call was made.
- The audit reads git history and excludes calls that were **backdated** (first
  committed over a day late), **edited** or **deleted**. They stay listed.

GitHub Actions rescores every Tuesday, once this is on the `main` branch.

```bash
pip install -r research/requirements.txt pytest
python -m pytest research/forecast-log
python research/forecast-log/score.py
```

## Limitations

- Fewer than 30 resolved calls says almost nothing about skill. At a few calls a
  month, a fair verdict takes a year or more.
- Calls on related pairs over the same weeks are not independent.
- Choosing which questions to ask is a choice too. Easy questions earn low Brier
  scores, which is why skill is measured against the random walk on the *same* question.
- Commit dates can be faked by someone determined. The push record on GitHub is
  stronger evidence, but it is not checked here.
- FX only, scored at the Fed's noon New York rate, not the day's close.
