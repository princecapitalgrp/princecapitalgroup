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

None yet.
