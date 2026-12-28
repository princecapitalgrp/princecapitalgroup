# Prince Capital Group research

Four small projects. Each has a question, reproducible data, a chart and its limits.

| Project | Question | Answer so far |
|---|---|---|
| [FX exposure calculator](fx-exposure/) | How much margin is at risk from exchange rates? | A made-up exporter: 8.0% margin falls to 5.5% in a one-in-twenty year |
| [5-Factor backtest](five-factor-backtest/) | Does my FX system beat costs? | No evidence that it does |
| [HYPE study](hype-study/) | Is HYPE just Bitcoin beta? | Bitcoin explains about a quarter; buybacks and funding add little; ETF flows not tested |
| [Forecast log](forecast-log/) | Are my calls better than a random walk? | Too early: see the [scoreboard](forecast-log/SCOREBOARD.md) |

```bash
pip install -r research/requirements.txt pytest
python -m pytest research/five-factor-backtest research/forecast-log
```

For education only. Not investment advice.
