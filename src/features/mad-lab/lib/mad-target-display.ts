import type {
  LabFocusFilter,
  MadLabAssessTarget,
  MadLabVerseData,
  MadTargetAnalysis,
} from '../types';

export type MadInfoNoteKey =
  'mad_arid_lissukun' | 'mad_layyin' | 'abstain' | 'generic';

export type MadBorderlineHintKey =
  | 'mad_thabii_borderline'
  | 'mad_4_5_borderline'
  | 'mad_lazim_borderline'
  | 'ghunnah_full_borderline'
  | 'ghunnah_idzhar_borderline';

export const GHUNNAH_HARAKAT_ANCHOR_1H = 1.15;
export const GHUNNAH_HARAKAT_SLOPE = 4.7;

const GHUNNAH_RULE_SET: ReadonlySet<string> = new Set([
  'ghunnah_musyaddadah',
  'idgham_bighunnah',
  'idgham_mimi',
  'iqlab',
  'ikhfa_haqiqi',
  'ikhfa_syafawi',
  'idzhar_halqi',
  'idzhar_syafawi',
]);

export function isGhunnahTarget(
  target: Readonly<{ category?: 'mad' | 'ghunnah'; rule_code?: string | null }>,
): boolean {
  if (target.category === 'ghunnah') return true;
  if (target.category === 'mad') return false;
  return Boolean(target.rule_code && GHUNNAH_RULE_SET.has(target.rule_code));
}

export function isIdzharRule(ruleCode: string | null): boolean {
  return ruleCode === 'idzhar_halqi' || ruleCode === 'idzhar_syafawi';
}

export function filterAnalysisTargetsByFocus<
  T extends Readonly<{
    category?: 'mad' | 'ghunnah';
    rule_code?: string | null;
  }>,
>(targets: readonly T[], focus: LabFocusFilter): T[] {
  if (focus === 'both') return [...targets];
  return targets.filter((item) =>
    focus === 'ghunnah' ? isGhunnahTarget(item) : !isGhunnahTarget(item),
  );
}

export function mergeVerseTargetsByFocus(
  verse: Pick<MadLabVerseData, 'targets' | 'ghunnahTargets'>,
  focus: LabFocusFilter,
): MadLabAssessTarget[] {
  if (focus === 'mad') return [...verse.targets];
  if (focus === 'ghunnah') return [...verse.ghunnahTargets];
  return [...verse.targets, ...verse.ghunnahTargets].sort((a, b) => {
    if (a.wordIndex !== b.wordIndex) return a.wordIndex - b.wordIndex;
    return a.textAnchorStart - b.textAnchorStart;
  });
}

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
  target: Readonly<{
    estimated_harakat?: number | null;
    ratio: number | null;
    category?: 'mad' | 'ghunnah';
    rule_code?: string | null;
  }>,
): number | null {
  if (
    typeof target.estimated_harakat === 'number' &&
    Number.isFinite(target.estimated_harakat)
  ) {
    return target.estimated_harakat;
  }
  if (target.ratio !== null && Number.isFinite(target.ratio)) {
    if (isGhunnahTarget(target)) {
      return Math.max(
        0.5,
        1 + (target.ratio - GHUNNAH_HARAKAT_ANCHOR_1H) / GHUNNAH_HARAKAT_SLOPE,
      );
    }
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
  target: Pick<MadTargetAnalysis, 'rule_code' | 'zone' | 'ratio' | 'category'>,
): MadBorderlineHintKey | null {
  if (target.zone !== 'green' || target.ratio === null) {
    return null;
  }
  if (isGhunnahTarget(target)) {
    if (isIdzharRule(target.rule_code)) {
      return target.ratio >= 2.8 && target.ratio < 3.5
        ? 'ghunnah_idzhar_borderline'
        : null;
    }
    return target.ratio < 4.4 || target.ratio >= 9.0
      ? 'ghunnah_full_borderline'
      : null;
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
