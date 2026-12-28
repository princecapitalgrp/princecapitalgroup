# Test specification: written before any yield data was downloaded

The commit that adds this file predates the commit that adds the yield data and
the results. Changes after that point are listed under "Deviations" at the end.

## The problem with "the" 5-Factor system

Two PCG documents define it differently, so two systems are tested:

| | A: "5-Factor Confluence System" (March 2026) | B: "No Edge, No Trade" (May 2026) |
|---|---|---|
| Z-score threshold | 2.3 | 2.0 |
| Pass rule | any 3 of 5 | every gate |
| Size | 0.50 / 0.75 / 1.00% risk | fixed 1% risk |
| Trade direction | **not stated** | fade the dislocation |

Document A also mixes contrarian factors (extreme z-score, long run of days)
with continuation factors (z-score rising, spread widening). It never says which
side to take, so both sides are tested. That makes three variants:
**A-fade, A-follow, B-fade**.

## Data

- EUR/USD: Federal Reserve H.10 noon New York rate.
- US 2-year: Treasury par yield curve (daily close).
- Euro 2-year: ECB AAA government curve, 2-year spot rate (starts Sept 2004).
- Spread = US 2Y minus euro 2Y, in basis points.

## Signals, all known at the close of day t

`s` = sign of the 60-day z-score of the spread. `s = +1` means the US yield
advantage is unusually high, which normally goes with a strong dollar.

| Factor | Document wording | Rule tested |
|---|---|---|
| BB | z-score >= 2.3 | abs(z60) >= 2.3 |
| CQ | 6+ days in one direction | EUR/USD moved 6+ days running in the direction the spread implies (down if s = +1) |
| CN | spread momentum > +5 bps | s x 5-day spread change > 5 bps |
| CH | z-momentum > +0.4 | s x 5-day change in z60 > 0.4 |
| CE | volatility regime LOW | 20-day volatility below its trailing 252-day 33rd percentile |

- **A** trades when 3 or more pass, sized 0.50 / 0.75 / 1.00% at 3 / 4 / 5.
  A-fade: long EUR/USD if s = +1. A-follow: the opposite.
- **B** trades when all hold: abs(z60) >= 2.0; the 5-day spread change is
  towards the mean; the 1-day US 2Y change is in the same direction as that move.

B's structure layer (CRT pattern, sweep, break of structure) is **not tested**.
It needs intraday highs and lows, and the document defines validity as
"unambiguous", which is a judgement and not a rule.

## Execution (the documents give no exit rule, so these are assumptions)

- Enter at the noon rate on day t+1. Never at the signal-day price.
- Exit after 10 trading days, or at the first noon rate beyond the stop.
- Stop distance = 1 x (20-day daily volatility x sqrt(10)). Fill at the observed
  rate, so gaps cost more than the planned risk.
- One position at a time. Position size = risk % / stop distance.
- Costs: 1.5 bps of notional per round trip, plus carry at the 2-year spread,
  plus a 0.50% a year broker financing markup. Stress case: double both costs.

## Sample split

- In-sample: start to end of 2018. Out-of-sample: 2019 onward.
- No parameter is fitted. The split tests stability; it is not a true blind
  test, because the documents were written in 2026 by someone who had seen the
  period. The only truly unseen data is after publication (29 March 2026).

## Verdict rule

A variant "shows an edge" only if its out-of-sample mean net trade return is
above zero with one-sided p < 0.0167 (0.05 / 3 variants). It is also compared
with 5,000 runs of random entry dates and directions with the same number of
trades. The smallest edge the test could have detected is reported, because
"no evidence of an edge" is not "evidence of no edge" when trades are few.

## Deviations

No rule, threshold or cost was changed. One count was **added after seeing the
results**: how many days survive each System B gate, because it traded so rarely.
