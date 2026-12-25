import { describe, expect, it } from "vitest";
import example from "../../../research/fx-exposure/data/example.json";
import riskData from "../data/fxRisk.json";
import {
  baseResult, ebitAtRisk, hedgeScenarios, homeCovariance, netExposures,
  type CurrencyLine, type RiskTable,
} from "./fxExposure";

// Round numbers so the answers can be checked by hand: USD vs EUR has 10% volatility.
const simple: RiskTable = { asOf: "test", currencies: ["EUR", "USD"], covariance: [[0.01, 0], [0, 0]] };
const line = (ccy: string, revenue: number, cost: number, forwardPremium = 0): CurrencyLine =>
  ({ ccy, revenue, cost, forwardPremium });
const firm = [line("EUR", 50, 90), line("USD", 50, 0)];

describe("fxExposure", () => {
  it("nets costs against revenue and ignores the home currency", () => {
    expect(netExposures([line("EUR", 1, 1), line("USD", 50, 20)], "EUR").map((e) => e.net)).toEqual([30]);
  });

  it("matches a hand calculation: 50 x 10% x 1.645 x sqrt(1/3) = 4.749", () => {
    expect(ebitAtRisk(firm, "EUR", simple)).toBeCloseTo(4.749, 3);
  });

  it("gives long and short exposures the same risk", () => {
    const short = [line("EUR", 100, 40), line("USD", 0, 50)];
    expect(ebitAtRisk(short, "EUR", simple)).toBeCloseTo(ebitAtRisk(firm, "EUR", simple), 10);
  });

  it("removes all risk but not the cost at 100% hedged", () => {
    const full = hedgeScenarios(firm, "EUR", simple, 0.2)[3];
    expect(full.badYearMargin).toBeCloseTo(full.goodYearMargin, 10);
    expect(full.hedgeCost).toBeCloseTo(0.1, 10); // 0.2% of 50
  });

  it("charges an exporter for selling a currency at a forward discount", () => {
    const discounted = [line("EUR", 50, 90), line("USD", 50, 0, -2)];
    expect(hedgeScenarios(discounted, "EUR", simple, 0)[3].hedgeCost).toBeCloseTo(0.5, 10); // 50 x 2% x half a year
  });

  it("shows no FX risk for a purely domestic firm", () => {
    expect(ebitAtRisk([line("EUR", 100, 90)], "EUR", simple)).toBe(0);
    expect(baseResult([line("EUR", 100, 90)]).margin).toBeCloseTo(0.1);
  });

  it("sees almost no EUR risk for a Danish firm, because DKK is pegged", () => {
    expect(Math.sqrt(homeCovariance(riskData, "DKK", "EUR", "EUR"))).toBeLessThan(0.01);
  });

  it("agrees with the independent Python version on real data", () => {
    const lines = Object.keys(example.revenue).map((ccy) =>
      line(ccy, example.revenue[ccy as "EUR"], example.cost[ccy as "EUR"]));
    expect(ebitAtRisk(lines, example.home, riskData)).toBeCloseTo(example.ebitAtRisk95, 4);
  });
});
