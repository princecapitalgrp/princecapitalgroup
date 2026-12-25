# FX exposure calculator

**Question:** how much of a company's operating margin depends on exchange rates,
and what would hedging change?

**Use it:** the `/fx-exposure` page of the site. Enter revenue and costs by currency.

![Margin range by hedge ratio, and accuracy test](chart.png)

## Result

For a made-up exporter with an 8.0% margin (EUR home, net long USD 33m and GBP
10m), a one-in-twenty bad year cuts the margin to **5.5%**. Hedging half the
exposure limits it to about 6.7%, but also halves the gain in a good year.

I then tested the "one in twenty" claim on Federal Reserve rates since 1999. A
correct model is breached 5% of the time. The actual range was **0.9% to 11.2%**
depending on the currencies. The number is a useful guide, not a guarantee.

## Method

1. Net exposure per currency = revenue minus cost. Costs in the same currency
   are a natural hedge.
2. Volatility and correlation come from five years of weekly rate changes.
3. EBIT at risk = 1.645 x portfolio volatility x sqrt(1/3).
4. Hedging removes that share of the risk, and costs the bank charge plus or
   minus the forward premium.

**Why sqrt(1/3)?** Sales arrive all year, so the *average* rate matters. The average
of a random walk has a third of its final variance. Using the full 12-month
volatility would overstate the risk by 73%.

## Reproduce

```bash
pip install -r research/requirements.txt
python research/fx-exposure/build_data.py   # downloads rates, writes the risk table
python research/fx-exposure/validate.py     # accuracy test and chart
pnpm test                                   # maths tests, including Python vs TypeScript
```

| File | Purpose |
|---|---|
| `client/src/lib/fxExposure.ts` | All the maths used by the page |
| `client/src/pages/FxExposure.tsx` | The page |
| `data/fx_weekly.csv` | Wednesday rates, currency units per USD |
| `data/validation.csv` | Breach rate for each test portfolio |

## Limitations

- **Tail risk is understated for some pairs.** Swiss exporters to the euro area
  were hit 11.2% of the time: the franc trended for years and jumped in January
  2015. Normal distributions do not contain jumps or trends.
- The accuracy test has only 22 independent years. Its weekly windows overlap,
  so the breach rates are themselves uncertain.
- Prices and volumes are held fixed. A firm that can reprice has less risk.
- Competitor exposure is invisible here: a rival with costs in a falling currency
  hurts you even if you invoice only at home.
- Forward premiums default to zero. Until real ones are entered, hedge cost covers
  only the bank charge.
- Forwards only. No options, credit lines, margin calls or hedge accounting.
- Margin at risk is divided by unchanged base revenue, though translated revenue
  would move too.
