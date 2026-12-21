import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { MadRuleCode } from './tajwid-rules';

export const DERIVATION_VERSION = '2';

export type TargetType = 'mad' | 'makhraj_sifat';
export type AssessmentState = 'assessed' | 'unsure' | 'not_assessed';
export type MakhrajSifatVerdict =
  'ok' | 'makhraj_error' | 'sifat_error' | 'unsure' | 'not_assessed';
export type AssessmentVerdict =
  'ok' | 'short' | 'long' | 'invalid_length' | MakhrajSifatVerdict;
export type TruthClass =
  'coarse_violation' | 'clearly_ok' | 'gray' | 'not_scored';
export type SessionCheckCode =
  | 'muttasil_consistency'
  | 'munfasil_consistency'
  | 'arid_consistency'
  | 'layyin_consistency'
  | 'hierarchy_munfasil_le_muttasil'
  | 'hierarchy_layyin_le_arid';
export type SessionCheckVerdict =
  'ok' | 'violated' | 'indeterminate' | 'not_applicable';

type MadRuleSpec = Readonly<{
  ok: ReadonlySet<number>;
  short: ReadonlySet<number>;
  long: ReadonlySet<number>;
  invalidLength: ReadonlySet<number>;
  coarseViolation: ReadonlySet<number>;
  clearlyOk: ReadonlySet<number>;
  gray: ReadonlySet<number>;
  scored: boolean;
}>;

export const MAD_RULES_TABLE: Readonly<Record<MadRuleCode, MadRuleSpec>> = {
  mad_thabii: {
    ok: new Set([2]),
    short: new Set([1]),
    long: new Set([3, 4, 5, 6, 7]),
    invalidLength: new Set(),
    coarseViolation: new Set([1, 4, 5, 6, 7]),
    clearlyOk: new Set([2]),
    gray: new Set([3]),
    scored: true,
  },
  mad_wajib_muttasil: {
    ok: new Set([4, 5]),
    short: new Set([1, 2, 3]),
    long: new Set([6, 7]),
    invalidLength: new Set(),
    coarseViolation: new Set([1, 2]),
    clearlyOk: new Set([4, 5]),
    gray: new Set([3, 6, 7]),
    scored: true,
  },
  mad_jaiz_munfasil: {
    ok: new Set([4, 5]),
    short: new Set([1, 2, 3]),
    long: new Set([6, 7]),
    invalidLength: new Set(),
    coarseViolation: new Set([1, 2]),
    clearlyOk: new Set([4, 5]),
    gray: new Set([3, 6, 7]),
    scored: true,
  },
  mad_lazim: {
    ok: new Set([6]),
    short: new Set([1, 2, 3, 4, 5]),
    long: new Set([7]),
    invalidLength: new Set(),
    coarseViolation: new Set([1, 2, 3]),
    clearlyOk: new Set([6]),
    gray: new Set([4, 5, 7]),
    scored: true,
  },
  mad_arid_lissukun: {
    ok: new Set([2, 4, 6]),
    short: new Set(),
    long: new Set(),
    invalidLength: new Set([1, 3, 5, 7]),
    coarseViolation: new Set(),
    clearlyOk: new Set(),
    gray: new Set(),
    scored: false,
  },
  mad_layyin: {
    ok: new Set([2, 4, 6]),
    short: new Set(),
    long: new Set(),
    invalidLength: new Set([1, 3, 5, 7]),
    coarseViolation: new Set(),
    clearlyOk: new Set(),
    gray: new Set(),
    scored: false,
  },
};

const MAD_RULE_ORDER: readonly MadRuleCode[] = [
  'mad_thabii',
  'mad_wajib_muttasil',
  'mad_jaiz_munfasil',
  'mad_lazim',
  'mad_arid_lissukun',
  'mad_layyin',
];

export const SCORED_MAD_RULES: ReadonlySet<MadRuleCode> = new Set(
  MAD_RULE_ORDER.filter((rule) => MAD_RULES_TABLE[rule].scored),
);

const VALID_STATES: ReadonlySet<string> = new Set([
  'assessed',
  'unsure',
  'not_assessed',
]);

const VALID_MAKHRAJ_SIFAT_VERDICTS: ReadonlySet<string> = new Set([
  'ok',
  'makhraj_error',
  'sifat_error',
  'unsure',
  'not_assessed',
]);

export type ItemEvalInput = Readonly<{
  target_type: TargetType;
  rule_code: string;
  state: AssessmentState;
  perceived_harakat?: number | null;
  profile_value?: number | null;
  reviewer_verdict?: string | null;
}>;

export type ItemDerivation = Readonly<{
  verdict: AssessmentVerdict;
  truth_class: TruthClass;
  differs_from_profile: boolean | null;
}>;

export type SessionItemInput = Readonly<{
  rule_code: string;
  state: AssessmentState;
  perceived_harakat?: number | null;
}>;

export type SessionChecksResult = Readonly<
  Record<SessionCheckCode, SessionCheckVerdict>
>;

export type ItemVector = Readonly<{
  id: string;
  input: {
    target_type: TargetType;
    rule_code: string;
    state: AssessmentState;
    perceived_harakat: number | null;
    profile_value: number | null;
    reviewer_verdict?: string;
  };
  expected: ItemDerivation;
}>;

export type SessionVector = Readonly<{
  id: string;
  items: readonly {
    rule_code: string;
    state: AssessmentState;
    perceived_harakat: number | null;
  }[];
  expected: SessionChecksResult;
}>;

export type EvalVectorsFile = Readonly<{
  version: string;
  source: string;
  notes: string;
  item_vectors: readonly ItemVector[];
  session_vectors: readonly SessionVector[];
}>;

function isMadRuleKey(ruleCode: string): ruleCode is MadRuleCode {
  return Object.hasOwn(MAD_RULES_TABLE, ruleCode);
}

function assertHarakatInRange(
  value: number | null | undefined,
  context: string,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 7
  ) {
    throw new RangeError(
      `${context} requires integer perceived_harakat in 1..7, got ${String(value)}`,
    );
  }
  return value;
}

function evaluateMakhrajSifat(input: ItemEvalInput): ItemDerivation {
  const perceived = input.perceived_harakat ?? null;
  if (perceived !== null) {
    throw new RangeError(
      'makhraj_sifat targets must have perceived_harakat=null',
    );
  }

  if (input.state === 'unsure') {
    return {
      verdict: 'unsure',
      truth_class: 'not_scored',
      differs_from_profile: null,
    };
  }
  if (input.state === 'not_assessed') {
    return {
      verdict: 'not_assessed',
      truth_class: 'not_scored',
      differs_from_profile: null,
    };
  }

  const verdict = input.reviewer_verdict ?? 'ok';
  if (!VALID_MAKHRAJ_SIFAT_VERDICTS.has(verdict)) {
    throw new RangeError(`Invalid makhraj_sifat verdict: ${verdict}`);
  }

  return {
    verdict: verdict as MakhrajSifatVerdict,
    truth_class: 'not_scored',
    differs_from_profile: null,
  };
}

function deriveMadVerdict(
  spec: MadRuleSpec,
  harakat: number,
): AssessmentVerdict {
  if (spec.ok.has(harakat)) return 'ok';
  if (spec.short.has(harakat)) return 'short';
  if (spec.long.has(harakat)) return 'long';
  if (spec.invalidLength.has(harakat)) return 'invalid_length';
  throw new Error(`Unhandled perceived_harakat=${harakat}`);
}

function deriveMadTruthClass(spec: MadRuleSpec, harakat: number): TruthClass {
  if (!spec.scored) return 'not_scored';
  if (spec.coarseViolation.has(harakat)) return 'coarse_violation';
  if (spec.clearlyOk.has(harakat)) return 'clearly_ok';
  if (spec.gray.has(harakat)) return 'gray';
  throw new Error(`Unhandled truth_class for perceived_harakat=${harakat}`);
}

/** Derives verdict, truth_class, and differs_from_profile for a single target from the §7 table. */
export function evaluateItem(input: ItemEvalInput): ItemDerivation {
  if (!VALID_STATES.has(input.state)) {
    throw new RangeError(`Invalid state: ${input.state}`);
  }

  if (input.target_type === 'makhraj_sifat') {
    return evaluateMakhrajSifat(input);
  }

  if (!isMadRuleKey(input.rule_code)) {
    throw new RangeError(`Unknown mad rule_code: ${input.rule_code}`);
  }

  const perceived = input.perceived_harakat ?? null;
  if (input.state === 'unsure' || input.state === 'not_assessed') {
    if (perceived !== null) {
      throw new RangeError(
        `state='${input.state}' must have perceived_harakat=null`,
      );
    }
    return {
      verdict: input.state,
      truth_class: 'not_scored',
      differs_from_profile: null,
    };
  }

  const harakat = assertHarakatInRange(
    perceived,
    "state='assessed' mad target",
  );
  const spec = MAD_RULES_TABLE[input.rule_code];
  const verdict = deriveMadVerdict(spec, harakat);
  const truthClass = deriveMadTruthClass(spec, harakat);
  const profileValue = input.profile_value ?? null;

  return {
    verdict,
    truth_class: truthClass,
    differs_from_profile:
      profileValue === null ? null : harakat !== profileValue,
  };
}

function checkConsistency(values: readonly number[]): SessionCheckVerdict {
  if (values.length < 2) return 'not_applicable';
  return new Set(values).size === 1 ? 'ok' : 'violated';
}

function checkHierarchy(
  refRule: MadRuleCode,
  refValues: readonly number[],
  depValues: readonly number[],
): SessionCheckVerdict {
  if (refValues.length === 0 || depValues.length === 0) {
    return 'not_applicable';
  }
  if (new Set(refValues).size > 1) return 'indeterminate';

  const spec = MAD_RULES_TABLE[refRule];
  if (refValues.some((v) => !spec.ok.has(v))) return 'indeterminate';

  const refValue = refValues[0];
  return depValues.some((v) => v > refValue) ? 'violated' : 'ok';
}

/** Computes consistency and hierarchy session checks over assessed mad instances. */
export function evaluateSessionChecks(
  items: readonly SessionItemInput[],
): SessionChecksResult {
  const byRule: Record<
    | 'mad_wajib_muttasil'
    | 'mad_jaiz_munfasil'
    | 'mad_arid_lissukun'
    | 'mad_layyin',
    number[]
  > = {
    mad_wajib_muttasil: [],
    mad_jaiz_munfasil: [],
    mad_arid_lissukun: [],
    mad_layyin: [],
  };

  for (const item of items) {
    if (item.state !== 'assessed') continue;
    if (Object.hasOwn(byRule, item.rule_code)) {
      const key = item.rule_code as keyof typeof byRule;
      const harakat = assertHarakatInRange(
        item.perceived_harakat,
        `Invalid assessed perceived_harakat for ${key}`,
      );
      byRule[key].push(harakat);
    }
  }

  return {
    muttasil_consistency: checkConsistency(byRule.mad_wajib_muttasil),
    munfasil_consistency: checkConsistency(byRule.mad_jaiz_munfasil),
    arid_consistency: checkConsistency(byRule.mad_arid_lissukun),
    layyin_consistency: checkConsistency(byRule.mad_layyin),
    hierarchy_munfasil_le_muttasil: checkHierarchy(
      'mad_wajib_muttasil',
      byRule.mad_wajib_muttasil,
      byRule.mad_jaiz_munfasil,
    ),
    hierarchy_layyin_le_arid: checkHierarchy(
      'mad_arid_lissukun',
      byRule.mad_arid_lissukun,
      byRule.mad_layyin,
    ),
  };
}

function buildMadCellVectors(): ItemVector[] {
  const vectors: ItemVector[] = [];
  for (const ruleCode of MAD_RULE_ORDER) {
    for (let harakat = 1; harakat <= 7; harakat++) {
      const input = {
        target_type: 'mad' as const,
        rule_code: ruleCode,
        state: 'assessed' as const,
        perceived_harakat: harakat,
        profile_value: null,
      };
      vectors.push({
        id: `mad__${ruleCode}__${harakat}`,
        input,
        expected: evaluateItem(input),
      });
    }
  }
  return vectors;
}

function buildProfileAndStateVectors(): ItemVector[] {
  const vectors: ItemVector[] = [];
  const profileCases: readonly (readonly [
    string,
    MadRuleCode,
    number,
    number | null,
  ])[] = [
    ['profile__muttasil_4_vs_profile_5', 'mad_wajib_muttasil', 4, 5],
    ['profile__muttasil_4_vs_profile_4', 'mad_wajib_muttasil', 4, 4],
    ['profile__muttasil_3_vs_profile_4', 'mad_wajib_muttasil', 3, 4],
    ['profile__munfasil_5_vs_profile_4', 'mad_jaiz_munfasil', 5, 4],
    ['profile__arid_2_vs_profile_4', 'mad_arid_lissukun', 2, 4],
    ['profile__arid_4_vs_profile_4', 'mad_arid_lissukun', 4, 4],
    ['profile__layyin_6_vs_profile_2', 'mad_layyin', 6, 2],
    ['profile__thabii_2_vs_profile_null', 'mad_thabii', 2, null],
  ];

  for (const [id, ruleCode, harakat, profileValue] of profileCases) {
    const input = {
      target_type: 'mad' as const,
      rule_code: ruleCode,
      state: 'assessed' as const,
      perceived_harakat: harakat,
      profile_value: profileValue,
    };
    vectors.push({ id, input, expected: evaluateItem(input) });
  }

  for (const state of ['unsure', 'not_assessed'] as const) {
    const input = {
      target_type: 'mad' as const,
      rule_code: 'mad_thabii',
      state,
      perceived_harakat: null,
      profile_value: 2,
    };
    vectors.push({
      id: `mad_state__${state}`,
      input,
      expected: evaluateItem(input),
    });
  }

  const msCases: readonly (readonly [
    string,
    string,
    AssessmentState,
    string | null,
  ])[] = [
    ['ms__ok', 'makhraj_aqsha-halq', 'assessed', 'ok'],
    [
      'ms__makhraj_error',
      'makhraj_aqsha-lisan-fauq',
      'assessed',
      'makhraj_error',
    ],
    ['ms__sifat_error', 'sifat_qalqalah', 'assessed', 'sifat_error'],
    ['ms__unsure', 'sifat_hams', 'unsure', null],
    ['ms__not_assessed', 'makhraj_jauf', 'not_assessed', null],
  ];

  for (const [id, ruleCode, state, reviewerVerdict] of msCases) {
    const input: {
      target_type: TargetType;
      rule_code: string;
      state: AssessmentState;
      perceived_harakat: number | null;
      profile_value: number | null;
      reviewer_verdict?: string;
    } = {
      target_type: 'makhraj_sifat',
      rule_code: ruleCode,
      state,
      perceived_harakat: null,
      profile_value: null,
    };
    if (reviewerVerdict !== null) {
      input.reviewer_verdict = reviewerVerdict;
    }
    vectors.push({ id, input, expected: evaluateItem(input) });
  }

  return vectors;
}

function buildSessionVectors(): SessionVector[] {
  const cases: readonly (readonly [
    string,
    readonly {
      rule_code: string;
      state: AssessmentState;
      perceived_harakat: number | null;
    }[],
  ])[] = [
    ['session__empty', []],
    [
      'session__single_instance_not_applicable_consistency_ok_hierarchy',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 4,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 2 },
      ],
    ],
    [
      'session__all_consistent_and_valid_hierarchy',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 5,
        },
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 5,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 6,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 6,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 4 },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 4 },
      ],
    ],
    [
      'session__hierarchy_violated',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 5,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 2,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 4 },
      ],
    ],
    [
      'session__reference_inconsistent_indeterminate',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 5,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 6,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 2 },
      ],
    ],
    [
      'session__reference_non_ok_indeterminate',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 3,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'assessed',
          perceived_harakat: 2,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 3,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 2 },
      ],
    ],
    [
      'session__ignores_unsure_and_not_assessed',
      [
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_wajib_muttasil',
          state: 'unsure',
          perceived_harakat: null,
        },
        {
          rule_code: 'mad_jaiz_munfasil',
          state: 'not_assessed',
          perceived_harakat: null,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 4,
        },
        {
          rule_code: 'mad_arid_lissukun',
          state: 'assessed',
          perceived_harakat: 4,
        },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 4 },
        { rule_code: 'mad_layyin', state: 'assessed', perceived_harakat: 6 },
      ],
    ],
  ];

  return cases.map(([id, items]) => ({
    id,
    items,
    expected: evaluateSessionChecks(items),
  }));
}

/** Builds deterministic v2 cross-repo vectors matching Phase 0's `tajwid_eval.py`. */
export function buildEvalVectors(): EvalVectorsFile {
  return {
    version: DERIVATION_VERSION,
    source:
      'qiroasro/docs/phase_1_agent_handoff_final_locked.md#single-source-verdict',
    notes:
      '7 means 7+; unsure and not_assessed are excluded from scoring and session checks.',
    item_vectors: [...buildMadCellVectors(), ...buildProfileAndStateVectors()],
    session_vectors: buildSessionVectors(),
  };
}

export function serializeEvalVectors(payload: EvalVectorsFile): string {
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function sha256Hex(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

export function generateEvalVectorsFiles(
  options: Readonly<{ vectorsPath: string; sha256Path: string }>,
): string {
  const payload = buildEvalVectors();
  const encoded = serializeEvalVectors(payload);
  writeFileSync(options.vectorsPath, encoded, 'utf8');
  const digest = sha256Hex(Buffer.from(encoded, 'utf8'));
  const filename = path.basename(options.vectorsPath);
  writeFileSync(options.sha256Path, `${digest}  ${filename}\n`, 'utf8');
  return digest;
}

function readExpectedSha256(sha256Path: string): string {
  const raw = readFileSync(sha256Path, 'utf8').trim();
  const firstToken = raw.split(/\s+/)[0] ?? '';
  if (!firstToken) {
    throw new Error(`Empty SHA-256 pin file: ${sha256Path}`);
  }
  return firstToken.toLowerCase();
}

function assertDeepEqualRecord(
  actual: Readonly<Record<string, unknown>>,
  expected: Readonly<Record<string, unknown>>,
  label: string,
): void {
  const actualKeys = Object.keys(actual).sort((a, b) => a.localeCompare(b));
  const expectedKeys = Object.keys(expected).sort((a, b) => a.localeCompare(b));
  if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
    throw new Error(
      `${label} keys mismatch: expected ${JSON.stringify(expectedKeys)}, got ${JSON.stringify(actualKeys)}`,
    );
  }
  for (const key of expectedKeys) {
    if (actual[key] !== expected[key]) {
      throw new Error(
        `${label}.${key} mismatch: expected ${String(expected[key])}, got ${String(actual[key])}`,
      );
    }
  }
}

export function verifyEvalVectorsFiles(
  options: Readonly<{ vectorsPath: string; sha256Path: string }>,
): number {
  const rawBytes = readFileSync(options.vectorsPath);
  const actualHash = sha256Hex(rawBytes);
  const expectedHash = readExpectedSha256(options.sha256Path);
  if (actualHash !== expectedHash) {
    throw new Error(
      `SHA-256 pin mismatch for ${path.basename(options.vectorsPath)}: expected ${expectedHash}, got ${actualHash}`,
    );
  }

  const parsed = JSON.parse(rawBytes.toString('utf8')) as EvalVectorsFile;
  if (String(parsed.version) !== DERIVATION_VERSION) {
    throw new Error(
      `Expected vectors version '${DERIVATION_VERSION}', got '${String(parsed.version)}'`,
    );
  }

  let count = 0;
  for (const vector of parsed.item_vectors) {
    const actual = evaluateItem(vector.input);
    assertDeepEqualRecord(actual, vector.expected, `item_vector[${vector.id}]`);
    count += 1;
  }

  for (const vector of parsed.session_vectors) {
    const actual = evaluateSessionChecks(vector.items);
    assertDeepEqualRecord(
      actual,
      vector.expected,
      `session_vector[${vector.id}]`,
    );
    count += 1;
  }

  return count;
}
