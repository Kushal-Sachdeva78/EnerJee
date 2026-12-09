// EnerJeePT's demo mode: answers from the numbers of the current run only, quotes them, and says
// when a question is outside the model. Used when no AI key is configured and in the public demo.

export interface MentorContext {
  region?: string;
  optimizedCost?: number;
  baselineCost?: number;
  optimizedEmissions?: number;     // tonnes CO2 per year
  baselineEmissions?: number;      // tonnes CO2 per year
  renewableShare?: number;         // %
  baselineRenewableShare?: number; // %
  reliability?: number;            // %
  newSolarMW?: number;
  newWindMW?: number;
  batteryMWh?: number;
  batteryMW?: number;
  curtailment?: number;            // %
  carbonPriceRsPerTonne?: number;
}

const SCOPE =
  "It plans how much solar, wind and battery storage six Indian regions should add, and how to run them " +
  "hour by hour against grid imports and hydro, from 2023 weather.";

const IN_SCOPE = /\b(cost|cheap|expens|price|rupee|₹|tariff|emission|co2|co₂|carbon|clean|solar|sun|wind|batter|storage|hydro|water|grid|renewable|reliab|backup|diesel|curtail|plan|mix|build|capacit|demand|load|peak|week|monsoon|winter|summer|slider|weight|trade|optimi|baseline|rule of thumb|greedy|why|how|explain|result|number|lp|linear|dual|marginal|region|jodhpur|bengaluru|bangalore|chennai|kutch|uttarkashi|satara)/i;
const OUT_OF_SCOPE = /\b(stock|sensex|nifty|share price|crypto|bitcoin|election|politic|cricket|match score|recipe|movie|weather (tomorrow|forecast)|homework|write (me )?(an? )?(essay|poem|code))/i;

const inr = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const kt = (t: number) => `${(t / 1000).toFixed(1)} kt CO₂`;

export function isInScope(question: string): boolean {
  if (OUT_OF_SCOPE.test(question)) return false;
  return IN_SCOPE.test(question) || question.trim().length === 0;
}

export function offlineMentorResponse(question = "", context?: MentorContext): string {
  if (!isInScope(question)) {
    return `That's outside what this model covers. ${SCOPE} Ask me about the cost, emissions, renewable share, ` +
      "reliability or the capacity this plan builds.";
  }
  if (!context || context.optimizedCost === undefined || context.baselineCost === undefined) {
    return "Run an optimisation on the Planner page first, then ask again: I answer from that run's numbers.";
  }

  const region = context.region ?? "this region";
  const q = question.toLowerCase();
  const lines: string[] = [];

  const costDelta = context.baselineCost - context.optimizedCost;
  const costPct = context.baselineCost > 0 ? (costDelta / context.baselineCost) * 100 : 0;
  const costLine = costDelta >= 0
    ? `From this run: the optimised plan for ${region} costs ${inr(context.optimizedCost)}/MWh against ${inr(context.baselineCost)}/MWh for the rule-of-thumb plan, ${costPct.toFixed(1)}% cheaper.`
    : `From this run: the optimised plan for ${region} costs ${inr(context.optimizedCost)}/MWh, ${Math.abs(costPct).toFixed(1)}% more than the rule-of-thumb plan (${inr(context.baselineCost)}/MWh), because the slider weights emissions${context.carbonPriceRsPerTonne ? ` at about ${inr(context.carbonPriceRsPerTonne)} per tonne` : ""}.`;

  const emissionsLine = (context.optimizedEmissions !== undefined && context.baselineEmissions !== undefined)
    ? (context.baselineEmissions >= context.optimizedEmissions
      ? `It emits ${kt(context.baselineEmissions - context.optimizedEmissions)} a year less than the rule-of-thumb plan (${kt(context.optimizedEmissions)} against ${kt(context.baselineEmissions)}).`
      : `It emits ${kt(context.optimizedEmissions - context.baselineEmissions)} a year more than the rule-of-thumb plan.`)
    : undefined;

  const buildParts: string[] = [];
  if (context.newSolarMW !== undefined) buildParts.push(`${Math.round(context.newSolarMW).toLocaleString("en-IN")} MW of solar`);
  if (context.newWindMW !== undefined) buildParts.push(`${Math.round(context.newWindMW).toLocaleString("en-IN")} MW of wind`);
  if (context.batteryMWh !== undefined) buildParts.push(`${Math.round(context.batteryMWh).toLocaleString("en-IN")} MWh of batteries`);
  const buildLine = buildParts.length ? `The plan adds ${buildParts.join(", ")}.` : undefined;

  const renewableLine = context.renewableShare !== undefined
    ? `Renewables meet ${context.renewableShare.toFixed(1)}% of demand${context.baselineRenewableShare !== undefined ? `, against ${context.baselineRenewableShare.toFixed(1)}% for the rule of thumb` : ""}.`
    : undefined;

  if (/batter|storage/.test(q)) {
    lines.push(buildLine ?? costLine);
    lines.push("Storage moves midday solar into the evening peak, when grid power is dearest and dirtiest. The rule of thumb ranks technologies by levelised cost alone, which gives storage no value, so it never builds any.");
    if (renewableLine) lines.push(renewableLine);
  } else if (/emission|co2|co₂|carbon|clean/.test(q)) {
    if (emissionsLine) lines.push(`From this run: ${emissionsLine.charAt(0).toLowerCase()}${emissionsLine.slice(1)}`);
    if (renewableLine) lines.push(renewableLine);
    lines.push("Grid imports are counted at about 0.72 t CO₂ per MWh and diesel backup at 0.8; solar, wind and hydro carry only their life-cycle emissions.");
  } else if (/reliab|backup|diesel/.test(q)) {
    lines.push(context.reliability !== undefined
      ? `From this run: ${context.reliability.toFixed(2)}% of demand is met without diesel backup.`
      : costLine);
    lines.push("Backup is needed only when local supply and the grid import limit together fall short; the optimiser pays ₹30 per kWh for it, so it avoids it whenever storage or hydro can cover the gap.");
  } else if (/curtail|waste/.test(q)) {
    lines.push(context.curtailment !== undefined
      ? `From this run: ${context.curtailment.toFixed(1)}% of the available solar and wind is curtailed.`
      : costLine);
    lines.push("Curtailment happens when supply exceeds demand plus what the battery can absorb, mostly around midday.");
  } else {
    lines.push(costLine);
    if (emissionsLine) lines.push(emissionsLine);
    if (buildLine) lines.push(buildLine);
    if (renewableLine) lines.push(renewableLine);
  }
  lines.push("(Demo mode: answers come from this run's numbers, not a language model.)");
  return lines.join("\n\n");
}
