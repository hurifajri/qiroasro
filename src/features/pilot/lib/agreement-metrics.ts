import type { AssessmentState, TruthClass } from '@/lib/tajwid-eval';

export const MIN_AGREEMENT_PAIRS = 10;

export type MadRatingObservation = Readonly<{
  state: AssessmentState;
  perceivedHarakat: number | null;
  truthClass: TruthClass;
}>;

export type MadRatingPair = Readonly<{
  ruleCode: string;
  teacher: MadRatingObservation;
  assessor: MadRatingObservation;
}>;

export type BinaryAgreementMetrics = Readonly<{
  /** Positive = `coarse_violation`; negative = `clearly_ok ∪ gray`. */
  n: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  unweightedKappa: number | null;
  positiveSpecificAgreement: number | null;
  negativeSpecificAgreement: number | null;
  gwetsAc1: number | null;
}>;

export type AgreementCell = Readonly<{
  ruleCode: string;
  totalPairCount: number;
  unsurePairCount: number;
  unsureRate: number | null;
  assessedPairCount: number;
  isSuppressed: boolean;
  exactHarakatAgreement: number | null;
  truthClassAgreement: number | null;
  binary: BinaryAgreementMetrics | null;
}>;

export function computeMedian(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1];
  const right = sorted[mid];
  return (left + right) / 2;
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function isBinaryPositive(truthClass: TruthClass): boolean {
  return truthClass === 'coarse_violation';
}

function computeBinaryAgreement(
  assessedPairs: readonly MadRatingPair[],
): BinaryAgreementMetrics {
  const scoredPairs = assessedPairs.filter(
    (p) =>
      p.teacher.truthClass !== 'not_scored' &&
      p.assessor.truthClass !== 'not_scored',
  );
  const n = scoredPairs.length;
  if (n === 0) {
    return {
      n: 0,
      tp: 0,
      fp: 0,
      fn: 0,
      tn: 0,
      unweightedKappa: null,
      positiveSpecificAgreement: null,
      negativeSpecificAgreement: null,
      gwetsAc1: null,
    };
  }

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  for (const pair of scoredPairs) {
    const tPos = isBinaryPositive(pair.teacher.truthClass);
    const aPos = isBinaryPositive(pair.assessor.truthClass);
    if (tPos && aPos) tp += 1;
    else if (tPos && !aPos) fn += 1;
    else if (!tPos && aPos) fp += 1;
    else tn += 1;
  }

  const po = (tp + tn) / n;
  const pTeacherPos = (tp + fn) / n;
  const pAssessorPos = (tp + fp) / n;
  const peKappa =
    pTeacherPos * pAssessorPos + (1 - pTeacherPos) * (1 - pAssessorPos);
  const unweightedKappa =
    peKappa >= 1 ? null : round4((po - peKappa) / (1 - peKappa));

  const posDenom = 2 * tp + fp + fn;
  const positiveSpecificAgreement =
    posDenom === 0 ? null : round4((2 * tp) / posDenom);

  const negDenom = 2 * tn + fp + fn;
  const negativeSpecificAgreement =
    negDenom === 0 ? null : round4((2 * tn) / negDenom);

  const pi = (pTeacherPos + pAssessorPos) / 2;
  const peAc1 = 2 * pi * (1 - pi);
  const gwetsAc1 = peAc1 >= 1 ? null : round4((po - peAc1) / (1 - peAc1));

  return {
    n,
    tp,
    fp,
    fn,
    tn,
    unweightedKappa,
    positiveSpecificAgreement,
    negativeSpecificAgreement,
    gwetsAc1,
  };
}

/**
 * Computes Teacher-vs-Assessor agreement aligned with Phase 0 `label_gate`:
 * - Excludes pairs where either rating is `unsure` (reports `unsurePairCount` / `unsureRate`).
 * - Excludes pairs where either rating is `not_assessed` from assessed stats.
 * - Uses binary `coarse_violation` vs `clearly_ok ∪ gray` for kappa, specific agreement, and Gwet's AC1.
 * - Suppresses agreement stats when `assessedPairCount < minPairs` (default `10`).
 */
export function computePairAgreementCell(
  ruleCode: string,
  pairs: readonly MadRatingPair[],
  minPairs: number = MIN_AGREEMENT_PAIRS,
): AgreementCell {
  const totalPairCount = pairs.length;
  const unsurePairs = pairs.filter(
    (p) => p.teacher.state === 'unsure' || p.assessor.state === 'unsure',
  );
  const unsurePairCount = unsurePairs.length;
  const unsureRate =
    totalPairCount === 0 ? null : round4(unsurePairCount / totalPairCount);

  const assessedPairs = pairs.filter(
    (p) => p.teacher.state === 'assessed' && p.assessor.state === 'assessed',
  );
  const assessedPairCount = assessedPairs.length;

  if (assessedPairCount < minPairs) {
    return {
      ruleCode,
      totalPairCount,
      unsurePairCount,
      unsureRate,
      assessedPairCount,
      isSuppressed: true,
      exactHarakatAgreement: null,
      truthClassAgreement: null,
      binary: null,
    };
  }

  const scoredPairs = assessedPairs.filter(
    (p) =>
      p.teacher.truthClass !== 'not_scored' &&
      p.assessor.truthClass !== 'not_scored',
  );

  let harakatMatches = 0;
  for (const pair of assessedPairs) {
    if (pair.teacher.perceivedHarakat === pair.assessor.perceivedHarakat) {
      harakatMatches += 1;
    }
  }

  let truthClassAgreement: number | null = null;
  if (scoredPairs.length >= minPairs) {
    let truthMatches = 0;
    for (const pair of scoredPairs) {
      if (pair.teacher.truthClass === pair.assessor.truthClass) {
        truthMatches += 1;
      }
    }
    truthClassAgreement = round4(truthMatches / scoredPairs.length);
  }

  return {
    ruleCode,
    totalPairCount,
    unsurePairCount,
    unsureRate,
    assessedPairCount,
    isSuppressed: false,
    exactHarakatAgreement: round4(harakatMatches / assessedPairCount),
    truthClassAgreement,
    binary:
      scoredPairs.length >= minPairs
        ? computeBinaryAgreement(scoredPairs)
        : null,
  };
}
