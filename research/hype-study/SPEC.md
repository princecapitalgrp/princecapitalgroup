# Test specification: written before any HYPE data was downloaded

**Question.** How much of HYPE's daily return is Bitcoin beta, and do buybacks,
ETF flows or funding explain what is left?

**Step 1: beta.** OLS of daily HYPE log returns on same-day BTC log returns,
with Newey-West standard errors (5 lags). Report beta, 95% interval, R-squared,
and a 90-day rolling beta. The residual is "HYPE minus Bitcoin".

**Step 2: drivers.** Regress on BTC and the drivers jointly, each standardised:

- Buybacks: daily holders' revenue (fees sent to the Assistance Fund) divided by
  market cap or, if history is missing, log change versus its 30-day mean.
- Funding: daily sum of hourly HYPE funding.
- ETF net flows, if a daily series covers at least 60 trading days. With fewer,
  no coefficient is reported.

Two versions, never mixed:
- **Same-day**: association only. High HYPE prices raise trading, fees and
  therefore buybacks, so causality can run backwards.
- **Previous-day drivers**: the only version that can support "predicts".

**Verdict rule.** A driver "adds something" only if its previous-day coefficient
has p < 0.05 / number of drivers AND keeps its sign in both halves of the sample.
The increase in R-squared is always shown next to it.

## Deviations

1. **ETF flows are missing.** No allowed source publishes them as data, and
   Farside's table is behind a bot check. The code accepts `data/etf_flows.csv`.
2. **Buybacks** use the 30-day version, because free market cap history covers
   only the last year.
3. **Added after seeing the results:** beta by half-sample, and without the five
   biggest Bitcoin days, because the rolling beta jumped on single days.
