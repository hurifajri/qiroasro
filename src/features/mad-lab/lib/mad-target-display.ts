import type { MadTargetAnalysis } from '../types';

export type MadInfoNoteKey =
  'mad_arid_lissukun' | 'mad_layyin' | 'abstain' | 'generic';

export type MadBorderlineHintKey =
  'mad_thabii_borderline' | 'mad_4_5_borderline' | 'mad_lazim_borderline';

export function isWaqafFlexibleRule(ruleCode: string | null): boolean {
  return ruleCode === 'mad_arid_lissukun' || ruleCode === 'mad_layyin';
}

export function formatExpectedHarakat(
  target: Pick<
    MadTargetAnalysis,
    'rule_code' | 'expected_min_harakat' | 'expected_max_harakat'
  >,
): string {
  if (isWaqafFlexibleRule(target.rule_code)) {
    return '2 / 4 / 6';
  }
  const minH = target.expected_min_harakat;
  const maxH = target.expected_max_harakat;
  if (minH === null && maxH === null) {
    return '—';
  }
  if (minH !== null && maxH !== null) {
    return minH === maxH ? String(minH) : `${minH}–${maxH}`;
  }
  return String(minH ?? maxH);
}

export function formatAiHarakat(harakat: number | null): string | null {
  if (harakat === null || !Number.isFinite(harakat)) {
    return null;
  }
  return String(Math.max(1, Math.round(harakat)));
}

export const CALIBRATED_HARAKAT_SLOPE = 1.55;

export function resolveCalibratedHarakat(
  target: Pick<MadTargetAnalysis, 'estimated_harakat' | 'ratio'>,
): number | null {
  if (
    typeof target.estimated_harakat === 'number' &&
    Number.isFinite(target.estimated_harakat)
  ) {
    return target.estimated_harakat;
  }
  if (target.ratio !== null && Number.isFinite(target.ratio)) {
    return Math.max(0.5, 1 + (target.ratio - 1) / CALIBRATED_HARAKAT_SLOPE);
  }
  return null;
}

export function formatAiRatio(ratio: number | null): string | null {
  if (ratio === null || !Number.isFinite(ratio)) {
    return null;
  }
  return ratio.toFixed(2);
}

export function resolveBorderlineHintKey(
  target: Pick<MadTargetAnalysis, 'rule_code' | 'zone' | 'ratio'>,
): MadBorderlineHintKey | null {
  if (target.zone !== 'green' || target.ratio === null) {
    return null;
  }
  if (
    target.rule_code === 'mad_thabii' &&
    target.ratio >= 2.9 &&
    target.ratio <= 3.5
  ) {
    return 'mad_thabii_borderline';
  }
  if (
    (target.rule_code === 'mad_wajib_muttasil' ||
      target.rule_code === 'mad_jaiz_munfasil') &&
    target.ratio >= 3.25 &&
    target.ratio < 5.0
  ) {
    return 'mad_4_5_borderline';
  }
  if (
    target.rule_code === 'mad_lazim' &&
    target.ratio >= 5.5 &&
    target.ratio < 7.5
  ) {
    return 'mad_lazim_borderline';
  }
  return null;
}

export function resolveInfoNoteKey(
  target: Pick<MadTargetAnalysis, 'rule_code' | 'zone'>,
): MadInfoNoteKey | null {
  if (target.zone === 'abstain') {
    return 'abstain';
  }
  if (target.zone !== 'info') {
    return null;
  }
  if (target.rule_code === 'mad_arid_lissukun') {
    return 'mad_arid_lissukun';
  }
  if (target.rule_code === 'mad_layyin') {
    return 'mad_layyin';
  }
  return 'generic';
}
