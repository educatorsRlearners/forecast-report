// Pure scoring logic. No I/O, no adapter detail — operates only on normalised
// model types (students, criteria, entries, commitments). Mirrors what the
// FastAPI service would run server-side.

export const ZERO_HOURS = { work: 0, childcare: 0, eldercare: 0 };

const MAX_SCORE = 100;

export function normalise(earned, possible) {
  if (possible == null || possible <= 0) return null;
  if (earned == null) return null;
  return (MAX_SCORE * earned) / possible;
}

/** Sum raw entries into { [criterionKey]: {earned, possible} } for a window. */
export function aggregate(entries) {
  const out = {};
  for (const e of entries) {
    if (e.earned == null || e.possible == null) continue;
    const slot = out[e.criterion_key] || (out[e.criterion_key] = { earned: 0, possible: 0 });
    slot.earned += e.earned;
    slot.possible += e.possible;
  }
  return out;
}

/**
 * Step 1 — weighted raw score for one student in one window.
 * Missing criteria are excluded and the remaining weights are rescaled,
 * so absence of data is never scored as zero.
 */
export function scoreStudent({ entries, criteria, weights }) {
  const agg = aggregate(entries);
  const present = criteria.filter((c) => {
    const a = agg[c.key];
    return a && a.possible > 0 && (weights[c.key] ?? 0) > 0;
  });
  const weightSum = present.reduce((s, c) => s + (weights[c.key] ?? 0), 0);

  const parts = criteria.map((c) => {
    const a = agg[c.key];
    const weight = weights[c.key] ?? 0;
    const missing = !(a && a.possible > 0);
    const normalised = missing ? null : normalise(a.earned, a.possible);
    const effectiveWeight = missing || weightSum === 0 ? 0 : (weight / weightSum) * 100;
    return {
      key: c.key,
      label: c.label,
      earned: missing ? null : a.earned,
      possible: missing ? null : a.possible,
      normalised,
      weight,
      effectiveWeight,
      points: missing ? 0 : (normalised * effectiveWeight) / 100,
      missing,
    };
  });

  const score = parts.reduce((s, p) => s + p.points, 0);
  return {
    score: weightSum === 0 ? null : score,
    parts,
    missingKeys: parts.filter((p) => p.missing && p.weight > 0).map((p) => p.key),
  };
}

/* ------------------------------------------------------ commitment hours */

/** Which hours apply to a student in a given week. */
export function resolveHours({ baseline, weeklyUpdates = [], weekNumber }) {
  const approved = baseline && baseline.status === 'approved';
  if (!approved) {
    return { hours: { ...ZERO_HOURS }, source: baseline ? baseline.status : 'none' };
  }
  const update = weeklyUpdates.find((u) => u.week_number === weekNumber && !u.reversed_at);
  if (update) {
    return {
      hours: { work: update.work_hours, childcare: update.childcare_hours, eldercare: update.eldercare_hours },
      source: 'weekly',
    };
  }
  if (weekNumber >= (baseline.effective_from_week ?? 1)) {
    return {
      hours: { work: baseline.work_hours, childcare: baseline.childcare_hours, eldercare: baseline.eldercare_hours },
      source: 'baseline',
    };
  }
  return { hours: { ...ZERO_HOURS }, source: 'before-effective' };
}

/** Mean of the non-null values; null when there are none. */
export function mean(values) {
  const nums = values.filter((v) => v != null);
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** Normalise a weight map so the values total 100, preserving proportions. */
export function normaliseWeights(weights) {
  const keys = Object.keys(weights);
  const total = keys.reduce((s, k) => s + (weights[k] || 0), 0);
  if (total === 0) return Object.fromEntries(keys.map((k) => [k, 0]));
  return Object.fromEntries(keys.map((k) => [k, (weights[k] * 100) / total]));
}
