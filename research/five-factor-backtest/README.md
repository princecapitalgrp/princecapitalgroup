# Honest backtest of the 5-Factor system

**Question:** does the 5-Factor FX system make money on EUR/USD after costs, on
data after 2018?

**Answer: no evidence that it does.** None of the three versions passed.

![Account growth and out-of-sample trade results](chart.png)

## Result

Out-of-sample, January 2019 to December 2026, after costs:

| Version | Trades | Win rate | Average trade, bps of account (95% range) | A year | Beats random trades |
|---|---|---|---|---|---|
| A-fade: 3 of 5 factors, bet on reversal | 86 | 43% | -6 (-20 to +8) | -0.7% | 26% of the time |
| A-follow: same signals, opposite side | 81 | 47% | +1 (-14 to +15) | +0.1% | 67% of the time |
| B-fade: every macro gate must pass | 4 | 25% | -56 (-117 to +5) | -0.3% | 17% of the time |

Three things I learned:

1. **The system was never one system.** Two of my own documents disagree on the
   threshold (2.3 or 2.0), the pass rule (3 of 5, or all) and the size. The first
   never says which side to trade.
2. **The gates of version B contradict each other.** The spread was stretched
   beyond 2 standard deviations on 802 days. It was also already reverting on
   only 27 of them, and passed the last macro gate on 12, over 21 years.
3. **A-follow looked good before 2019** (+0.8% a year, p = 0.045), then faded to
   nothing. Testing three versions makes one lucky result likely, which is why
   the pass mark was set at p < 0.0167 beforehand.

## Method

The rules were written in [SPEC.md](SPEC.md) and committed **before** any yield
data was downloaded. Check it with `git log -- research/five-factor-backtest`.

- Signal: 60-day z-score of the US minus euro 2-year yield spread, plus four filters.
- Enter the next day at noon New York. Exit after 10 days or at the stop.
- Costs: 1.5 bps a round trip, 2-year carry, and 0.5% a year broker financing.
- Benchmark: 5,000 sets of random dates and directions with the same trade count.
- Tests check that signals cannot see the future and that gaps lose more than the stop.

```bash
pip install -r research/requirements.txt pytest
python -m pytest research/five-factor-backtest
python research/five-factor-backtest/build_data.py   # Fed, US Treasury, ECB
python research/five-factor-backtest/backtest.py
```

## Limitations

- **This does not prove there is no edge.** With about 85 trades, the test would
  reliably catch only an edge of about 0.4 times the amount risked per trade.
  With 4 trades, version B is effectively untested.
- **The chart-structure layer is not tested** (CRT pattern, sweep, break of
  structure). It needs intraday highs and lows, and its rule is "unambiguous",
  which two people could apply differently. This tests the macro filters only.
- **My documents give no exit rule.** The 10-day hold and stop are my
  assumptions. Trying others now, until one worked, would be curve-fitting.
- **Out-of-sample is not truly unseen.** I wrote the system in 2026, having lived
  through the period. Since publication on 29 March 2026 there are only 10 trades.
- One currency pair, one noon price a day, and a stop checked once a day.
- The 2-year spread stands in for real broker swap rates. The ECB curve covers all
  AAA euro governments, not Germany alone.
- The account kill switches in the March document are not applied.
