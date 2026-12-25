/**
 * FX margin-at-risk maths. No UI here, so every number can be unit-tested.
 * Method, evidence and limitations: research/fx-exposure/README.md
 */

export interface CurrencyLine {
  ccy: string;
  /** Next 12 months, in HOME-currency millions at today's rate. */
  revenue: number;
  cost: number;
  /** Forward premium in % a year. Positive = the currency is worth more forward than today. */
  forwardPremium: number;
}

export interface RiskTable {
  asOf: string;
  currencies: string[];
  /** Annualised covariance of weekly log returns, each currency against USD. */
  covariance: number[][];
}

export interface HedgeScenario {
  hedge: number;
  /** Cost of hedging in home-currency millions. Negative = hedging earns money. */
  hedgeCost: number;
  expectedMargin: number;
  /** Margin in the 1-in-20 bad year. */
  badYearMargin: number;
  /** Margin in the 1-in-20 good year: the upside given up by hedging. */
  goodYearMargin: number;
}

/** One-sided 95% point of the normal distribution: 1 year in 20 is worse. */
const Z95 = 1.645;

/**
 * Sales arrive through the year, so what matters is the AVERAGE rate, not the
 * year-end rate. The average of a random walk has one third of its final variance.
 */
const AVERAGE_RATE_FACTOR = Math.sqrt(1 / 3);

/** Forwards spread evenly over 12 months have an average life of half a year. */
const AVERAGE_HEDGE_LIFE = 0.5;

/** Net exposure = what you earn minus what you spend in that currency. */
export function netExposures(lines: CurrencyLine[], home: string) {
  return lines
    .filter((line) => line.ccy !== home)
    .map((line) => ({ ...line, net: line.revenue - line.cost }));
}

/**
 * Covariance of two currencies measured in the home currency.
 * Return of i in home terms = (i vs USD) - (home vs USD), then multiply out.
 */
export function homeCovariance(risk: RiskTable, home: string, a: string, b: string): number {
  const at = (x: string, y: string) => {
    const i = risk.currencies.indexOf(x);
    const j = risk.currencies.indexOf(y);
    if (i < 0 || j < 0) throw new Error(`No market data for ${i < 0 ? x : y}`);
    return risk.covariance[i][j];
  };
  return at(a, b) - at(a, home) - at(home, b) + at(home, home);
}

/** Unhedged loss in the 1-in-20 bad year, in home-currency millions. */
export function ebitAtRisk(lines: CurrencyLine[], home: string, risk: RiskTable): number {
  const exposures = netExposures(lines, home);
  let variance = 0;
  for (const a of exposures) {
    for (const b of exposures) {
      variance += a.net * b.net * homeCovariance(risk, home, a.ccy, b.ccy);
    }
  }
  return Z95 * Math.sqrt(Math.max(variance, 0)) * AVERAGE_RATE_FACTOR;
}

export function baseResult(lines: CurrencyLine[]) {
  const revenue = lines.reduce((sum, line) => sum + line.revenue, 0);
  const ebit = revenue - lines.reduce((sum, line) => sum + line.cost, 0);
  return { revenue, ebit, margin: revenue > 0 ? ebit / revenue : 0 };
}

export function hedgeScenarios(
  lines: CurrencyLine[],
  home: string,
  risk: RiskTable,
  bankSpreadPct: number,
  ratios = [0, 0.5, 0.75, 1],
): HedgeScenario[] {
  const { revenue, ebit } = baseResult(lines);
  const atRisk = ebitAtRisk(lines, home, risk);
  const exposures = netExposures(lines, home);

  return ratios.map((hedge) => {
    // Selling a currency at a forward premium earns it; buying pays it.
    const forwardGain = exposures.reduce(
      (sum, e) => sum + (e.net * e.forwardPremium * AVERAGE_HEDGE_LIFE) / 100,
      0,
    );
    const bankCharge = exposures.reduce(
      (sum, e) => sum + (Math.abs(e.net) * bankSpreadPct) / 100,
      0,
    );
    const hedgeCost = hedge * (bankCharge - forwardGain);
    const expected = ebit - hedgeCost;
    const swing = (1 - hedge) * atRisk;
    return {
      hedge,
      hedgeCost,
      expectedMargin: expected / revenue,
      badYearMargin: (expected - swing) / revenue,
      goodYearMargin: (expected + swing) / revenue,
    };
  });
}

/** EBIT change if one currency moves by movePct on day one and stays there. */
export function shockImpact(net: number, movePct: number): number {
  return (net * movePct) / 100;
}
