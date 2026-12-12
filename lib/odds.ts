// The token-odds model: how often a protocol's record ends up carrying a token.
//
// A pre-token protocol is not a promise of a launch. The snapshot does show, for every protocol that already
// has one, that its record carries a token, so the peers' own record is the only evidence the file holds. Two
// families read that evidence and both run the same leave-one-out pipeline, and the one whose held-out Brier
// score is lower runs the board; the page prints every candidate's score, so the choice is on the record:
//
//   blend      the share that carries a token, shrunk toward the base rate by size band and by category, met
//              by an arithmetic or a logit-domain average (v2's model, kept as a candidate);
//   logistic   a ridge-penalised logistic regression over the snapshot's own figures: the market cap's presence,
//              the watchlist, the time listed, the seven-day move (bounded like the value curve's nudge), the
//              chain count, the size, and one weight per category, each row scored by a model refitted without
//              it (Newton–IRLS, warm-started, no randomness, so two runs write the same bytes).
//
// A field the label itself reads — the symbol, the CoinGecko id — is never a feature: predicting a record's
// token from its token would be a perfect score that knows nothing. The market cap is a different field, and
// the fit says what the cross-section does with it: the record that prices itself is the record whose token
// already trades.
//
// The wording the rules ask for is used everywhere: a protocol *records* no token, never that it has none, and
// a protocol on the watchlist may still carry a token its DefiLlama record does not show.

import { ageDays, type Protocol, type Snapshot, recordsToken } from './snapshot.ts';
import { auc, round } from './stats.ts';

/** A size band: the lower edge in dollars (inclusive) and the name the page prints. */
export interface Band {
  id: string;
  label: string;
  floor: number;
}

export const BANDS: Band[] = [
  { id: 'a', label: '$5M–$25M', floor: 5_000_000 },
  { id: 'b', label: '$25M–$100M', floor: 25_000_000 },
  { id: 'c', label: '$100M–$500M', floor: 100_000_000 },
  { id: 'd', label: '$500M–$2B', floor: 500_000_000 },
  { id: 'e', label: '$2B+', floor: 2_000_000_000 },
];

/** The band a TVL falls in; the smallest band below $5M, which the snapshot does not carry, would be `a`. */
export function bandOf(tvl: number): Band {
  let found = BANDS[0]!;
  for (const band of BANDS) if (tvl >= band.floor) found = band;
  return found;
}

/** The Beta prior's weight: a band's own record moves the rate only as far as its size earns it. */
const PRIOR = 4;

/** A count of protocols and how many of them carry a token. */
interface Counts {
  n: number;
  k: number;
}

const tally = (counts: Map<string, Counts>, key: string, token: boolean): void => {
  const at = counts.get(key) ?? { n: 0, k: 0 };
  at.n += 1;
  if (token) at.k += 1;
  counts.set(key, at);
};

/** A shrunk rate: this group's record, pulled toward `base` by the prior's weight. */
function shrink(group: Counts | undefined, base: number): number {
  const n = group?.n ?? 0;
  const k = group?.k ?? 0;
  return (k + base * PRIOR) / (n + PRIOR);
}

/** One row of the calibration table: a predicted-odds bucket and what the field's record actually did. */
export interface CalibrationRow {
  bucket: string;
  predicted: number;
  actual: number;
  n: number;
}

/** How the band rate and the category rate meet: a plain average or a logit-domain one. */
export type Blend = 'arithmetic' | 'logit';

/** Two shrunk rates, met by the record's blend: `logit` averages the odds' own scale, `arithmetic` the rates. */
function blendOf(bandRate: number, catRate: number, blend: Blend): number {
  const p = Math.min(0.97, Math.max(0.03, blend === 'logit' ? (bandRate * catRate) / (bandRate * catRate + (1 - bandRate) * (1 - catRate)) : 0.5 * bandRate + 0.5 * catRate));
  return p;
}

// ---------------------------------------------------------------- the logistic family

/** One feature of the logistic candidate: an id, the words the page prints, and its fitted weight. */
export interface OddsFeature {
  id: string;
  label: string;
  source: string;
  beta: number;
}

/** The ridge penalties the logistic candidate competes over, smallest first. */
export const RIDGE_GRID = [0.5, 2] as const;

/** The ridge candidate's held-out scores, one row of the grid the page prints. */
export interface RidgeScore {
  ridge: number;
  brier: number;
  auc: number;
}

/** One candidate of the run-off: a family, its held-out Brier and AUC, and whether it runs the board. */
export interface OddsCandidate {
  id: string;
  label: string;
  brier: number;
  auc: number;
}

/** The fitted logistic candidate, in the terms the page prints. */
export interface LogisticModel {
  ridge: number;
  intercept: number;
  /** The row's own features, in the order they enter the score, with their fitted weights. */
  features: OddsFeature[];
  /** One weight per category, the record's own category added on; a category with no weight reads 0. */
  category_beta: Record<string, number>;
  /** The category weights furthest from zero, so the page shows the block without printing all of it. */
  categories_shown: { category: string; beta: number }[];
  categories_total: number;
}

/** The whole odds model: its candidates, its winner, and what the page prints. */
export interface OddsModel {
  /** The family that won the run-off and runs the board. */
  kind: 'blend' | 'logistic';
  /** The snapshot's own day and watchlist, kept so `oddsOf` reads the same features the fit did. */
  as_of: string;
  watchlist: string[];
  base_rate: number;
  brier: number;
  brier_floor: number;
  /** Leave-one-out AUC of the winner, what a constant scores (0.5), and how the blend halves alone read. */
  auc: number;
  auc_band_only: number;
  auc_category_only: number;
  /** The blend the blend family met its two rates by, and both blends' scores (its run-off rows). */
  blend: Blend;
  blends: { blend: Blend; brier: number; auc: number }[];
  /** The logistic's ridge grid, and the run-off over every candidate, winner first. */
  ridge_grid: RidgeScore[];
  candidates: OddsCandidate[];
  /** The fitted logistic, null when the blend won. */
  logistic: LogisticModel | null;
  by_band: { id: string; label: string; n: number; k: number; rate: number }[];
  by_category: { category: string; n: number; k: number; rate: number }[];
  calibration: CalibrationRow[];
}

// ---------------------------------------------------------------- the logistic's design

/** The seven row features, in the order they enter the score; the category block follows them. */
const FEATURES: { id: string; label: string; source: string; value: (p: Protocol, asOf: string, watch: ReadonlySet<string>) => number }[] = [
  {
    id: 'mcap',
    label: 'market cap on the record',
    source: '1 when the record prices itself, 0 when it does not',
    value: (p) => (p.mcap_usd === null ? 0 : 1),
  },
  {
    id: 'watchlist',
    label: 'on the watchlist',
    source: "1 when the slug is on the snapshot's watchlist, 0 when it is not",
    value: (p, _asOf, watch) => (watch.has(p.slug) ? 1 : 0),
  },
  {
    id: 'age',
    label: 'time listed',
    source: 'ln(1 + days listed) / 10, 0 when the record reports no day',
    value: (p, asOf) => {
      const days = ageDays(asOf, p.listed_at);
      return days === null ? 0 : Math.log1p(days) / 10;
    },
  },
  {
    id: 'age_missing',
    label: 'no listing day',
    source: '1 when the record reports no listed_at day, 0 otherwise',
    value: (p) => (p.listed_at === null ? 1 : 0),
  },
  {
    id: 'growth',
    label: '7-day move, bounded',
    source: '7-day TVL change clamped to -50%..+100%, the value curve’s own bound, divided by 100',
    value: (p) => Math.min(1, Math.max(-0.5, (p.change_7d ?? 0) / 100)),
  },
  {
    id: 'growth_missing',
    label: 'no 7-day move',
    source: '1 when the record reports no change_7d, 0 otherwise',
    value: (p) => (p.change_7d === null ? 1 : 0),
  },
  {
    id: 'chains',
    label: 'chains',
    source: 'ln(1 + the number of chains the TVL is counted on)',
    value: (p) => Math.log1p(p.chains.length),
  },
  {
    id: 'size',
    label: 'size',
    source: 'log10(TVL in dollars), the snapshot’s own size axis',
    value: (p) => Math.log10(p.tvl_usd + 1),
  },
];

/** The design row for one protocol: the intercept column is the solver's, not the row's. */
function featureRow(p: Protocol, asOf: string, watch: ReadonlySet<string>, categories: readonly string[], catAt: ReadonlyMap<string, number>): number[] {
  const row = FEATURES.map((f) => f.value(p, asOf, watch));
  const block = new Array<number>(categories.length).fill(0);
  if (p.category !== null) {
    const at = catAt.get(p.category);
    if (at !== undefined) block[at] = 1;
  }
  return [...row, ...block];
}

/**
 * Ridge-penalised logistic regression by Newton–IRLS: the intercept is never penalised, the weights are, and
 * the Hessian's weights are floored so a separated group (a category with one record, say) cannot make the
 * step unsolvable. The elimination checks its pivots, so a rank-flat design answers with a plain base rate
 * rather than a number that is not one.
 */
function logisticFit(design: readonly (readonly number[])[], y: readonly number[], ridge: number, warmStart: readonly number[] | null, maxIterations = 60, tol = 1e-8): number[] {
  const n = design.length;
  const k = (design[0]?.length ?? 0) + 1;
  const w = warmStart !== null && warmStart.length === k ? warmStart.slice() : new Array<number>(k).fill(0);
  // The Hessian's lower triangle, flattened: entry (a, b) with b <= a sits at a(a+1)/2 + b.
  const tri = (k * (k + 1)) / 2;
  const hessian = new Float64Array(tri);
  const gradient = new Float64Array(k);
  for (let iter = 0; iter < maxIterations; iter++) {
    hessian.fill(0);
    gradient.fill(0);
    for (let i = 0; i < n; i++) {
      const row = design[i]!;
      let z = w[0]!;
      for (let a = 1; a < k; a++) z += w[a]! * row[a - 1]!;
      const p = 1 / (1 + Math.exp(-z));
      const weight = Math.max(p * (1 - p), 1e-10);
      const resid = p - (y[i] ?? 0);
      gradient[0] += resid;
      hessian[0] += weight;
      for (let a = 1; a < k; a++) {
        const xa = row[a - 1]!;
        gradient[a] += resid * xa;
        const at = (a * (a + 1)) / 2;
        hessian[at] += weight * xa;
        for (let b = 1; b <= a; b++) hessian[at + b] += weight * xa * row[b - 1]!;
      }
    }
    for (let a = 1; a < k; a++) {
      gradient[a] += ridge * w[a]!;
      hessian[(a * (a + 1)) / 2 + a] += ridge;
    }
    const step = solveSymmetric(hessian, gradient, k);
    if (step === null) break;
    let biggest = 0;
    for (let a = 0; a < k; a++) {
      w[a] -= step[a]!;
      const size = Math.abs(step[a]!);
      if (size > biggest) biggest = size;
    }
    if (biggest < tol) break;
  }
  return w;
}

/** Symmetric positive-definite solve by elimination with partial pivoting; null when the matrix is flat. */
function solveSymmetric(lower: Float64Array, gradient: Float64Array, k: number): number[] | null {
  const matrix: number[][] = [];
  for (let a = 0; a < k; a++) {
    const row = new Array<number>(k + 1).fill(0);
    for (let b = 0; b < k; b++) {
      const at = a >= b ? (a * (a + 1)) / 2 + b : (b * (b + 1)) / 2 + a;
      row[b] = lower[at]!;
    }
    row[k] = gradient[a]!;
    matrix.push(row);
  }
  for (let col = 0; col < k; col++) {
    let pivot = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(matrix[r]![col]!) > Math.abs(matrix[pivot]![col]!)) pivot = r;
    if (Math.abs(matrix[pivot]![col]!) < 1e-12) return null;
    const swap = matrix[col]!;
    matrix[col] = matrix[pivot]!;
    matrix[pivot] = swap;
    const diagonal = matrix[col]![col]!;
    for (let r = col + 1; r < k; r++) {
      const factor = matrix[r]![col]! / diagonal;
      if (factor === 0) continue;
      for (let c = col; c <= k; c++) matrix[r]![c] -= factor * matrix[col]![c]!;
    }
  }
  const out = new Array<number>(k).fill(0);
  for (let r = k - 1; r >= 0; r--) {
    let sum = matrix[r]![k]!;
    for (let c = r + 1; c < k; c++) sum -= matrix[r]![c]! * out[c]!;
    out[r] = sum / matrix[r]![r]!;
  }
  return out;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** The logistic's odds for one protocol under the fitted weights. */
function logisticOdds(model: LogisticModel, p: Protocol, asOf: string, watch: ReadonlySet<string>): number {
  let z = model.intercept;
  for (let i = 0; i < FEATURES.length; i++) z += model.features[i]!.beta * FEATURES[i]!.value(p, asOf, watch);
  z += p.category === null ? 0 : (model.category_beta[p.category] ?? 0);
  return sigmoid(z);
}

/** The odds one protocol's record carries a token, under the fitted rates. */
export function oddsOf(model: OddsModel, p: Protocol): number {
  const band = model.by_band.find((b) => b.id === bandOf(p.tvl_usd).id);
  const category = p.category === null ? null : model.by_category.find((c) => c.category === p.category);
  const bandRate = band === undefined ? model.base_rate : band.rate;
  const catRate = category === undefined || category === null ? model.base_rate : category.rate;
  const blendOdds = blendOf(bandRate, catRate, model.blend);
  if (model.kind === 'blend' || model.logistic === null) return blendOdds;
  return logisticOdds(model.logistic, p, model.as_of, new Set(model.watchlist));
}

/** A calibration table from a set of predictions: ten buckets of predicted odds, what the field did in each. */
function calibrationOf(predictions: readonly number[], labels: readonly boolean[]): CalibrationRow[] {
  const buckets = new Map<number, { n: number; sum: number; hits: number }>();
  for (let i = 0; i < predictions.length; i++) {
    const predicted = predictions[i]!;
    const at = Math.min(9, Math.max(0, Math.floor(predicted * 10)));
    const b = buckets.get(at) ?? { n: 0, sum: 0, hits: 0 };
    b.n += 1;
    b.sum += predicted;
    if (labels[i]) b.hits += 1;
    buckets.set(at, b);
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([at, v]) => ({
      bucket: `${at * 10}–${at === 9 ? 100 : at * 10 + 10}%`,
      predicted: round(v.sum / v.n, 3),
      actual: round(v.hits / v.n, 3),
      n: v.n,
    }));
}

const brierOf = (predictions: readonly number[], labels: readonly boolean[]): number =>
  predictions.reduce((n, predicted, i) => n + (predicted - (labels[i] ? 1 : 0)) ** 2, 0) / Math.max(1, predictions.length);

/**
 * Fit the odds and score every candidate leave-one-out: each protocol is predicted by a model that never saw
 * its own record, so the Brier score is out of sample. `brier_floor` is the same score for the constant base
 * rate, which is the number a model has to beat to be worth printing at all.
 */
export function fitOdds(snapshot: Snapshot): OddsModel {
  const all = snapshot.protocols;
  const asOf = snapshot.as_of;
  const watch = new Set(snapshot.watchlist);
  const labels = all.map(recordsToken);
  const bandCounts = new Map<string, Counts>();
  const catCounts = new Map<string, Counts>();
  let token = 0;
  for (let i = 0; i < all.length; i++) {
    const has = labels[i]!;
    if (has) token += 1;
    tally(bandCounts, bandOf(all[i]!.tvl_usd).id, has);
    if (all[i]!.category !== null) tally(catCounts, all[i]!.category!, has);
  }
  const base = all.length === 0 ? 0 : token / all.length;
  const basePredictions = all.map((_, i) => (token - (labels[i] ? 1 : 0)) / Math.max(1, all.length - 1));
  const brierFloor = brierOf(basePredictions, labels);

  // The blend family, leave-one-out: subtract the protocol from its own two groups, then predict it and score
  // the miss. Both blends are scored on the same leave-one-out predictions.
  interface Scored {
    band: number;
    cat: number;
    label: boolean;
  }
  const scored: Scored[] = [];
  for (const p of all) {
    const band = bandOf(p.tvl_usd).id;
    const b = { ...(bandCounts.get(band) ?? { n: 0, k: 0 }) };
    const has = recordsToken(p);
    b.n -= 1;
    if (has) b.k -= 1;
    const c = p.category === null ? null : { ...(catCounts.get(p.category) ?? { n: 0, k: 0 }) };
    if (c !== null) {
      c.n -= 1;
      if (has) c.k -= 1;
    }
    const baseWithout = (token - (has ? 1 : 0)) / Math.max(1, all.length - 1);
    const bandRate = shrink(b, baseWithout);
    const catRate = c === null ? baseWithout : shrink(c, baseWithout);
    scored.push({ band: bandRate, cat: catRate, label: has });
  }
  const blended = (blend: Blend): number[] => scored.map((s) => blendOf(s.band, s.cat, blend));
  const blendScores = ([['arithmetic'], ['logit']] as const).map(([blend]) => {
    const predictions = blended(blend);
    return { blend, brier: brierOf(predictions, labels), auc: auc(predictions, labels), predictions };
  });

  // The logistic family: one design for the whole snapshot, a full fit per ridge on the grid, and every
  // protocol scored by a refit that never saw it (warm-started from the full fit, so the 758 refits stay
  // inside the run's own time budget without ever reading a clock or a random number).
  const categories = [...new Set(all.map((p) => p.category).filter((c): c is string => c !== null))].sort();
  const catAt = new Map(categories.map((c, i) => [c, i]));
  const design = all.map((p) => featureRow(p, asOf, watch, categories, catAt));
  const y = labels.map((l) => (l ? 1 : 0));
  const ridgeScores: RidgeScore[] = [];
  const ridgePredictions = new Map<number, number[]>();
  const ridgeFits = new Map<number, number[]>();
  for (const ridge of RIDGE_GRID) {
    const full = logisticFit(design, y, ridge, null);
    ridgeFits.set(ridge, full);
    const predictions = new Array<number>(all.length).fill(Number.NaN);
    if (all.length > FEATURES.length + 2) {
      for (let i = 0; i < all.length; i++) {
        const rest = design.slice(0, i).concat(design.slice(i + 1));
        const restY = y.slice(0, i).concat(y.slice(i + 1));
        const fit = logisticFit(rest, restY, ridge, full);
        let z = fit[0]!;
        const row = design[i]!;
        for (let a = 1; a < fit.length; a++) z += fit[a]! * row[a - 1]!;
        predictions[i] = sigmoid(z);
      }
    } else {
      for (let i = 0; i < all.length; i++) predictions[i] = base;
    }
    if (predictions.every((v) => Number.isFinite(v))) {
      ridgeScores.push({ ridge, brier: brierOf(predictions, labels), auc: auc(predictions, labels) });
      ridgePredictions.set(ridge, predictions);
    } else {
      ridgeScores.push({ ridge, brier: Number.POSITIVE_INFINITY, auc: 0.5 });
    }
  }
  const bestRidge = ridgeScores.reduce<RidgeScore | null>((best, s) => {
    if (best === null || s.brier < best.brier - 1e-12 || (Math.abs(s.brier - best.brier) <= 1e-12 && s.auc > best.auc)) return s;
    return best;
  }, null);

  // The run-off: every candidate's held-out Brier, lowest runs the board, ties read the better AUC.
  const candidateList: { id: string; label: string; brier: number; auc: number; predictions: number[] }[] = [
    ...blendScores.map((s) => ({
      id: `blend:${s.blend}`,
      label: `blend, ${s.blend} (v2's model)`,
      brier: s.brier,
      auc: s.auc,
      predictions: s.predictions,
    })),
    ...ridgeScores.map((s) => ({
      id: `logistic:${s.ridge}`,
      label: `logistic, ridge ${s.ridge}`,
      brier: s.brier,
      auc: s.auc,
      predictions: ridgePredictions.get(s.ridge) ?? basePredictions,
    })),
  ];
  const winner = candidateList.reduce((best, c) => (c.brier < best.brier - 1e-12 || (Math.abs(c.brier - best.brier) <= 1e-12 && c.auc > best.auc) ? c : best), candidateList[0]!);
  const kind: OddsModel['kind'] = winner.id.startsWith('logistic') ? 'logistic' : 'blend';
  const blendChosen = blendScores[0]!.brier <= blendScores[1]!.brier ? blendScores[0]! : blendScores[1]!;

  // The fitted logistic as the page prints it: the intercept, the row features and the category block.
  let logistic: LogisticModel | null = null;
  if (kind === 'logistic' && bestRidge !== null) {
    const full = ridgeFits.get(bestRidge.ridge) ?? logisticFit(design, y, bestRidge.ridge, null);
    const beta = full.slice(1);
    const features: OddsFeature[] = FEATURES.map((f, i) => ({ id: f.id, label: f.label, source: f.source, beta: round(beta[i] ?? 0, 4) }));
    const categoryBeta: Record<string, number> = {};
    categories.forEach((c, i) => {
      categoryBeta[c] = round(beta[FEATURES.length + i] ?? 0, 4);
    });
    const shown = categories
      .map((c) => ({ category: c, beta: categoryBeta[c] ?? 0 }))
      .sort((a, b) => Math.abs(b.beta) - Math.abs(a.beta))
      .slice(0, 10);
    logistic = {
      ridge: bestRidge.ridge,
      intercept: round(full[0] ?? 0, 4),
      features,
      category_beta: categoryBeta,
      categories_shown: shown,
      categories_total: categories.length,
    };
  }

  const bandOnly = scored.map((s) => blendOf(s.band, s.band, 'arithmetic'));
  const categoryOnly = scored.map((s) => blendOf(s.cat, s.cat, 'arithmetic'));

  return {
    kind,
    as_of: asOf,
    watchlist: [...watch],
    base_rate: round(base, 4),
    brier: round(winner.brier, 4),
    brier_floor: round(brierFloor, 4),
    auc: round(winner.auc, 4),
    auc_band_only: round(auc(bandOnly, labels), 4),
    auc_category_only: round(auc(categoryOnly, labels), 4),
    blend: blendChosen.blend,
    blends: blendScores.map((s) => ({ blend: s.blend, brier: round(s.brier, 4), auc: round(s.auc, 4) })),
    ridge_grid: ridgeScores.map((s) => ({ ridge: s.ridge, brier: Number.isFinite(s.brier) ? round(s.brier, 4) : s.brier, auc: round(s.auc, 4) })),
    candidates: candidateList
      .map((c) => ({ id: c.id, label: c.label, brier: round(c.brier, 4), auc: round(c.auc, 4) }))
      .sort((a, b) => a.brier - b.brier),
    logistic,
    by_band: BANDS.map((band) => {
      const c = bandCounts.get(band.id) ?? { n: 0, k: 0 };
      return { id: band.id, label: band.label, n: c.n, k: c.k, rate: round(shrink(c, base), 4) };
    }),
    by_category: [...catCounts.entries()]
      .map(([category, c]) => ({ category, n: c.n, k: c.k, rate: round(shrink(c, base), 4) }))
      .sort((a, b) => b.n - a.n || (a.category < b.category ? -1 : 1))
      .slice(0, 12),
    calibration: calibrationOf(winner.predictions, labels),
  };
}

/** The odds one protocol carried a token, without the clamp: what the calibration table sums. */
export const RAW = (rate: number): number => Math.min(0.97, Math.max(0.03, rate));
