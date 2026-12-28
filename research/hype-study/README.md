# Is HYPE just Bitcoin beta?

**Question:** how much of HYPE's daily move is Bitcoin, and do buybacks, ETF flows
or funding explain the rest?

**Answer:** Bitcoin explains about a quarter. Buybacks and funding add almost
nothing beyond it, and neither passed the test for predicting the next day.
**ETF flows are not tested yet**: I could not get the daily data.

![Rolling beta, and the effect of each driver](chart.png)

## Result

752 days, December 2024 to December 2026.

| Sample | Beta to Bitcoin (95% range) | Share of moves explained |
|---|---|---|
| Full sample | 1.14 (0.89 to 1.39) | 27% |
| First half | 1.55 (1.33 to 1.77) | 34% |
| Second half | 0.83 (0.55 to 1.11) | 22% |
| Without Bitcoin's 5 biggest days | 1.33 (1.17 to 1.49) | 31% |

**The single beta of 1.14 is misleading.** Beta roughly halved between the two
halves, and a few extreme days move the estimate. Hedging HYPE with a fixed
Bitcoin ratio would have been wrong in both periods.

| Driver | Same day: effect on HYPE's return | p | Previous day: effect | p | Passes |
|---|---|---|---|---|---|
| Buybacks | +0.38% | 0.03 | +0.30% | 0.07 | No |
| Funding | -0.19% | 0.45 | -0.22% | 0.18 | No |
| ETF flows | Not tested | | Not tested | | |

Effects are per one standard deviation. Together, buybacks and funding raise the
share explained from 29.0% to 29.6%.

**Why the buyback link is not proof.** Buybacks are paid from trading fees. When
HYPE jumps, people trade more, fees rise and buybacks rise. The price can cause
the buyback, so only the previous-day test counts. That one failed.

## Method

The rules were committed in [SPEC.md](SPEC.md) before the data was downloaded.
Later changes are listed there.

- Regression of HYPE's daily log return on Bitcoin's, with Newey-West errors.
- Buybacks: the day's amount compared with its previous 30-day average.
- Funding: the sum of 24 hourly rates.
- A driver passes only with a previous-day p below 0.025 **and** the same sign in
  both halves of the sample.

```bash
pip install -r research/requirements.txt
python research/hype-study/build_data.py    # Hyperliquid and DefiLlama
python research/hype-study/analysis.py
```

**To add ETF flows:** save `data/etf_flows.csv` with columns `date,net_flow_musd`,
leave out non-trading days, and rerun `analysis.py`. It needs 60 days or more.

## Limitations

- **ETF flows, one of the three drivers in the question, are missing.**
- Two years, one token, mostly one market cycle.
- "No effect found" may mean "too small to detect". The previous-day buyback range
  runs from -0.03% to +0.63%, so a useful effect is not ruled out.
- "Buybacks" is DefiLlama's holders' revenue, an estimate from fees, not a record
  of purchases. It starts later than the price, and the 30-day average uses up
  more days, so the driver test covers about 705 days.
- Prices are Hyperliquid's own perpetual contracts. Over the last year they were
  within 0.05% of CoinGecko on a typical day, and 3.2% apart at worst.
- Token unlocks, points seasons and other altcoins are left out. Some of the
  "unexplained" move is probably the wider altcoin market.
