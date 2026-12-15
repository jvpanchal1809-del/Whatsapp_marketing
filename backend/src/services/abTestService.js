/**
 * Computes statistical significance using two-proportion z-test approximation.
 * Never declares a winner if sample size < 20 per variant or confidence < thresholdPct.
 */
function computeAbTestConfidence({ sentA = 0, winsA = 0, sentB = 0, winsB = 0, thresholdPct = 90 } = {}) {
  const n1 = Math.max(0, Number(sentA));
  const n2 = Math.max(0, Number(sentB));
  const k1 = Math.min(n1, Math.max(0, Number(winsA)));
  const k2 = Math.min(n2, Math.max(0, Number(winsB)));
  const threshold = Math.max(80, Math.min(99, Number(thresholdPct || 90)));

  const r1 = n1 > 0 ? Math.round((k1 / n1) * 1000) / 10 : 0;
  const r2 = n2 > 0 ? Math.round((k2 / n2) * 1000) / 10 : 0;
  const absoluteUpliftPct = Math.round(Math.abs(r2 - r1) * 10) / 10;
  const baseline = Math.min(r1, r2);
  const relativeUpliftPct = baseline > 0 ? Math.round((Math.abs(r2 - r1) / baseline) * 1000) / 10 : 0;

  if (n1 < 20 || n2 < 20) {
    return {
      insufficientData: true,
      confidencePct: 0,
      rateA: r1,
      rateB: r2,
      absoluteUpliftPct,
      relativeUpliftPct,
      winnerSuggestion: "INCONCLUSIVE",
      reason: "Minimum 20 sends per variant required for statistical evaluation.",
    };
  }

  const p1 = k1 / n1;
  const p2 = k2 / n2;
  const pPool = (k1 + k2) / (n1 + n2);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / n1 + 1 / n2));

  if (se === 0) {
    return {
      insufficientData: true,
      confidencePct: 0,
      rateA: Math.round(p1 * 1000) / 10,
      rateB: Math.round(p2 * 1000) / 10,
      absoluteUpliftPct: 0,
      relativeUpliftPct: 0,
      winnerSuggestion: "INCONCLUSIVE",
      reason: "Identical conversion rates across both groups.",
    };
  }

  const z = Math.abs(p1 - p2) / se;
  // Normal CDF approximation (Abramowitz & Stegun)
  const t = 1 / (1 + 0.2316419 * z);
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const pOneTail = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  const confidencePct = Math.max(0, Math.min(99.9, Math.round((1 - 2 * pOneTail) * 1000) / 10));

  const winnerSuggestion = confidencePct >= threshold ? (p1 >= p2 ? "A" : "B") : "INCONCLUSIVE";

  return {
    insufficientData: false,
    confidencePct,
    rateA: Math.round(p1 * 1000) / 10,
    rateB: Math.round(p2 * 1000) / 10,
    absoluteUpliftPct,
    relativeUpliftPct,
    winnerSuggestion,
    reason: confidencePct >= threshold
      ? `Variant ${winnerSuggestion} leads at ${confidencePct}% statistical confidence (threshold ${threshold}%).`
      : `Results inconclusive (${confidencePct}% confidence < ${threshold}% threshold).`,
  };
}

/**
 * Randomly splits recipients into Variant A, Variant B, and Holdout groups (mutually exclusive).
 */
function splitAbAudience(recipients = [], samplePct = 20, ratioAPct = 50) {
  const shuffled = recipients.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const pct = Math.max(10, Math.min(100, Number(samplePct || 20)));
  const testTotal = Math.max(2, Math.round((shuffled.length * pct) / 100));
  const boundedRatioA = Math.max(10, Math.min(90, Number(ratioAPct || 50)));
  let countA = Math.max(1, Math.round((testTotal * boundedRatioA) / 100));
  if (countA >= testTotal && testTotal >= 2) countA = testTotal - 1;
  return {
    groupA: shuffled.slice(0, countA),
    groupB: shuffled.slice(countA, testTotal),
    holdout: shuffled.slice(testTotal),
  };
}

module.exports = {
  computeAbTestConfidence,
  splitAbAudience,
};
