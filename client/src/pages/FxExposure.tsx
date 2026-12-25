/*
 * FX exposure calculator: revenue and cost by currency in, margin at risk and
 * hedge scenarios out. Maths in lib/fxExposure.ts. Nothing entered here leaves the browser.
 */
import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Plus, X } from "lucide-react";
import { useSEO } from "@/hooks/useSEO";
import riskData from "@/data/fxRisk.json";
import {
  baseResult, ebitAtRisk, hedgeScenarios, netExposures, shockImpact, type CurrencyLine,
} from "@/lib/fxExposure";

const INK = "oklch(0.22 0.04 243)";
const MUTED = "oklch(0.45 0.02 243)";
const RULE = "1px solid oklch(0 0 0 / 12%)";
const SERIF = "'Playfair Display', serif";
const inputClass = "w-full min-w-0 border bg-white px-2 sm:px-3 py-2 text-sm tabular-nums";
const inputStyle = { borderColor: "oklch(0 0 0 / 20%)", color: INK };

const EXAMPLE: CurrencyLine[] = [
  { ccy: "EUR", revenue: 40, cost: 75, forwardPremium: 0 },
  { ccy: "USD", revenue: 45, cost: 12, forwardPremium: 0 },
  { ccy: "GBP", revenue: 15, cost: 5, forwardPremium: 0 },
];

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const money = (x: number) => `${x < -0.005 ? "−" : ""}${Math.abs(x).toFixed(2)}m`;

function NumberInput({ label, value, onChange, step = 1, min }: {
  label: string; value: number; onChange: (n: number) => void; step?: number; min?: number;
}) {
  // Keep the raw text so "-" and "1." can be typed on the way to a number.
  const [text, setText] = useState(String(value));
  return (
    <input
      type="number" inputMode="decimal" step={step} min={min} aria-label={label} value={text}
      className={inputClass} style={inputStyle}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (Number.isFinite(n)) onChange(min !== undefined ? Math.max(min, n) : n);
      }}
    />
  );
}

export default function FxExposure() {
  useSEO({
    title: "FX Exposure Calculator | Prince Capital Group",
    description: "Enter revenue and costs by currency. See how much operating margin exchange rates put at risk, and what hedging would change.",
    canonical: "https://princecapitalgroup.com/fx-exposure",
  });

  const [home, setHome] = useState("EUR");
  const [lines, setLines] = useState<CurrencyLine[]>(EXAMPLE);
  const [bankSpread, setBankSpread] = useState(0.2);

  const update = (ccy: string, patch: Partial<CurrencyLine>) =>
    setLines((all) => all.map((line) => (line.ccy === ccy ? { ...line, ...patch } : line)));
  const addCurrency = (ccy: string) =>
    setLines((all) => [...all, { ccy, revenue: 0, cost: 0, forwardPremium: 0 }]);
  const changeHome = (ccy: string) => {
    setHome(ccy);
    if (!lines.some((line) => line.ccy === ccy)) addCurrency(ccy);
  };

  const result = useMemo(() => ({
    base: baseResult(lines),
    atRisk: ebitAtRisk(lines, home, riskData),
    exposures: netExposures(lines, home),
    scenarios: hedgeScenarios(lines, home, riskData, bankSpread),
  }), [lines, home, bankSpread]);

  const { base, atRisk, exposures, scenarios } = result;
  const unused = riskData.currencies.filter((c) => !lines.some((line) => line.ccy === c));
  const unhedged = scenarios[0];

  const ends = scenarios.flatMap((s) => [s.badYearMargin, s.goodYearMargin]);
  const low = Math.min(...ends);
  const span = Math.max(...ends) - low || 1;
  const position = (x: number) => 4 + ((x - low) / span) * 92;

  return (
    <div className="container pt-28 pb-20" style={{ color: INK }}>
      <header className="max-w-3xl mb-10">
        <p className="pcg-section-label mb-3">FX exposure calculator</p>
        <h1 className="text-4xl md:text-5xl mb-4" style={{ fontFamily: SERIF }}>
          How much of your margin depends on exchange rates?
        </h1>
        <p style={{ color: MUTED }}>
          Enter the next 12 months of revenue and costs by currency. The figures shown are a
          made-up exporter. What you type stays in your browser.
        </p>
      </header>

      <section className="mb-12" aria-labelledby="inputs">
        <h2 id="inputs" className="text-2xl mb-4" style={{ fontFamily: SERIF }}>Your currencies</h2>
        <div className="flex flex-wrap gap-6 mb-5">
          <label className="text-sm">
            <span className="block mb-1">Home currency</span>
            <select className={inputClass} style={inputStyle} value={home} onChange={(e) => changeHome(e.target.value)}>
              {riskData.currencies.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <div className="text-sm w-44">
            <span className="block mb-1">Bank charge on hedges, %</span>
            <NumberInput label="Bank charge on hedges, percent" value={bankSpread} step={0.05} min={0} onChange={setBankSpread} />
          </div>
        </div>

        <p className="text-sm mb-3" style={{ color: MUTED }}>
          Amounts in {home} millions, converted at today&apos;s rate.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full max-w-3xl text-sm" >
            <thead>
              <tr className="text-left" style={{ borderBottom: RULE }}>
                {["Currency", "Revenue", "Costs", "Forward premium, % a year", ""].map((h) => (
                  <th key={h} className="py-2 pr-3 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.ccy} style={{ borderBottom: RULE }}>
                  <th scope="row" className="py-2 pr-3 text-left font-semibold">
                    {line.ccy}{line.ccy === home && " (home)"}
                  </th>
                  <td className="py-2 pr-3"><NumberInput label={`${line.ccy} revenue`} min={0} value={line.revenue} onChange={(revenue) => update(line.ccy, { revenue })} /></td>
                  <td className="py-2 pr-3"><NumberInput label={`${line.ccy} costs`} min={0} value={line.cost} onChange={(cost) => update(line.ccy, { cost })} /></td>
                  <td className="py-2 pr-3">
                    {line.ccy === home ? <span style={{ color: MUTED }}>None</span> : (
                      <NumberInput label={`${line.ccy} forward premium`} step={0.1} value={line.forwardPremium} onChange={(forwardPremium) => update(line.ccy, { forwardPremium })} />
                    )}
                  </td>
                  <td className="py-2">
                    {line.ccy !== home && (
                      <button type="button" className="p-2" aria-label={`Remove ${line.ccy}`} onClick={() => setLines((all) => all.filter((l) => l.ccy !== line.ccy))}>
                        <X size={16} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {unused.length > 0 && (
          <label className="inline-flex items-center gap-2 mt-4 text-sm">
            <Plus size={16} aria-hidden /> Add a currency
            <select className="border bg-white px-2 py-1" style={inputStyle} value="" onChange={(e) => addCurrency(e.target.value)}>
              <option value="" disabled>Choose</option>
              {unused.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        )}
        <p className="text-sm mt-4 max-w-3xl" style={{ color: MUTED }}>
          Forward premiums start at zero, which leaves out most of the cost or gain from hedging.
          Ask your bank for the 12-month forward and enter how far it sits above (+) or below (−)
          today&apos;s rate.
        </p>
      </section>

      {base.revenue <= 0 ? (
        <p role="status">Enter some revenue to see a result.</p>
      ) : (
        <>
          <section className="mb-12" aria-live="polite">
            <h2 className="text-3xl md:text-4xl max-w-3xl mb-3" style={{ fontFamily: SERIF }}>
              {atRisk < 0.005
                ? "Your costs and revenue show no net currency exposure."
                : `In a bad year, your margin goes from ${pct(base.margin)} to ${pct(unhedged.badYearMargin)}.`}
            </h2>
            <p className="max-w-3xl" style={{ color: MUTED }}>
              That is {home} {money(atRisk)} of operating profit. A bad year means one in twenty,
              based on five years of rates to {riskData.asOf}, with prices and volumes unchanged.
            </p>
          </section>

          <section className="mb-12" aria-labelledby="hedges">
            <h2 id="hedges" className="text-2xl mb-1" style={{ fontFamily: SERIF }}>What hedging changes</h2>
            <p className="text-sm mb-5" style={{ color: MUTED }}>
              Operating margin in a bad, expected and good year.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums" >
                <thead>
                  <tr className="text-left" style={{ borderBottom: RULE }}>
                    <th className="py-2 pr-4 font-medium">Hedged</th>
                    <th className="hidden md:table-cell py-2 pr-4 font-medium w-2/5">Range</th>
                    <th className="py-2 pr-4 font-medium text-right">Bad year</th>
                    <th className="py-2 pr-4 font-medium text-right">Expected</th>
                    <th className="py-2 pr-4 font-medium text-right">Good year</th>
                    <th className="py-2 font-medium text-right">Hedge cost, {home}</th>
                  </tr>
                </thead>
                <tbody>
                  {scenarios.map((s) => {
                    const left = position(s.badYearMargin);
                    const width = position(s.goodYearMargin) - left;
                    return (
                      <tr key={s.hedge} style={{ borderBottom: RULE }}>
                        <th scope="row" className="py-3 pr-4 text-left font-semibold">{Math.round(s.hedge * 100)}%</th>
                        <td className="hidden md:table-cell py-3 pr-4">
                          <div className="relative h-5" title={`${pct(s.badYearMargin)} to ${pct(s.goodYearMargin)}`} aria-hidden>
                            <div className="absolute top-1.5 h-2" style={{ left: `${left}%`, width: `${width}%`, borderRadius: 4, background: "oklch(0.52 0.07 228)" }} />
                            <div className="absolute top-0 h-5" style={{ left: `calc(${position(s.expectedMargin)}% - 1px)`, width: 2, background: INK }} />
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-right font-semibold">{pct(s.badYearMargin)}</td>
                        <td className="py-3 pr-4 text-right">{pct(s.expectedMargin)}</td>
                        <td className="py-3 pr-4 text-right">{pct(s.goodYearMargin)}</td>
                        <td className="py-3 text-right">{money(s.hedgeCost)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {exposures.length > 0 && (
            <section className="mb-12" aria-labelledby="sources">
              <h2 id="sources" className="text-2xl mb-1" style={{ fontFamily: SERIF }}>Where the exposure comes from</h2>
              <p className="text-sm mb-4" style={{ color: MUTED }}>
                Profit change if a currency moves on day one and stays there all year, in {home}.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full max-w-3xl text-sm tabular-nums" >
                  <thead>
                    <tr style={{ borderBottom: RULE }}>
                      <th className="py-2 pr-4 font-medium text-left">Currency</th>
                      <th className="py-2 pr-4 font-medium text-right">Net position</th>
                      <th className="py-2 pr-4 font-medium text-right">Falls 10%</th>
                      <th className="py-2 font-medium text-right">Rises 10%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {exposures.map((e) => (
                      <tr key={e.ccy} style={{ borderBottom: RULE }}>
                        <th scope="row" className="py-2 pr-4 text-left font-semibold">{e.ccy}</th>
                        <td className="py-2 pr-4 text-right">{money(e.net)}</td>
                        <td className="py-2 pr-4 text-right">{money(shockImpact(e.net, -10))}</td>
                        <td className="py-2 text-right">{money(shockImpact(e.net, 10))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="max-w-3xl mb-12" aria-labelledby="limits">
            <h2 id="limits" className="text-2xl mb-3" style={{ fontFamily: SERIF }}>What this leaves out</h2>
            <ul className="list-disc pl-5 space-y-2 text-sm" style={{ color: MUTED }}>
              <li>The one-in-twenty label is approximate. Tested on rates since 1999, some currency pairs beat the estimate in 11% of years and others in 1%.</li>
              <li>It assumes you cannot reprice. If you can pass currency moves on to customers, your real risk is smaller.</li>
              <li>It misses indirect exposure, such as a rival whose costs are in a weaker currency.</li>
              <li>Hedges already in place are not counted. Enter only what is still unhedged.</li>
            </ul>
            <p className="text-sm mt-4">
              <a className="underline" href="https://github.com/princecapitalgrp/princecapitalgroup/tree/main/research/fx-exposure">Method, data and accuracy test</a>
            </p>
          </section>

          <section className="max-w-3xl pt-8" style={{ borderTop: RULE }}>
            <h2 className="text-2xl mb-3" style={{ fontFamily: SERIF }}>Want this done on your real accounts?</h2>
            <p className="mb-5" style={{ color: MUTED }}>
              Send your currency split and we will check the figures, including the exposures this page cannot see.
            </p>
            <Link href="/contact" className="pcg-btn-primary inline-block">Ask for an exposure review</Link>
          </section>
        </>
      )}
      <p className="pcg-disclaimer mt-10">For education only. This is not investment or hedging advice.</p>
    </div>
  );
}
