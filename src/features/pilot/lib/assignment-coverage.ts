import type {
  MAD_RULES_TABLE,
  SessionCheckCode,
  TargetType,
} from '@/lib/tajwid-eval';

export type CoverageTargetInput = Readonly<{
  role: 'assess' | 'reference';
  type: TargetType;
  ruleCode: string | null;
}>;

export type AssignmentCoverageCheck = Readonly<{
  checkCode: SessionCheckCode;
  isTestable: boolean;
  /** Assess-only instance count for the rule(s) driving this check. */
  assessInstanceCount: number;
  /** Human-readable technical breakdown without revealing expected values. */
  detail: 'needs_two_instances' | 'needs_both_rules' | 'testable';
}>;

export type AssignmentCoverageReport = Readonly<{
  assessTotalCount: number;
  assessMadCount: number;
  assessMakhrajSifatCount: number;
  countsByRule: Readonly<Record<string, number>>;
  checks: readonly AssignmentCoverageCheck[];
  testableCheckCount: number;
}>;

function countAssessTargets(
  assessTargets: readonly CoverageTargetInput[],
): Readonly<{
  assessMadCount: number;
  assessMakhrajSifatCount: number;
  counts: Record<string, number>;
}> {
  const counts: Record<string, number> = {};
  let assessMadCount = 0;
  let assessMakhrajSifatCount = 0;

  for (const target of assessTargets) {
    if (target.type === 'mad') {
      assessMadCount += 1;
    } else {
      assessMakhrajSifatCount += 1;
    }
    if (target.ruleCode) {
      counts[target.ruleCode] = (counts[target.ruleCode] ?? 0) + 1;
    }
  }

  return { assessMadCount, assessMakhrajSifatCount, counts };
}

/**
 * Computes assignment session-check coverage strictly from `role = 'assess'` targets.
 * `role = 'reference'` targets are always excluded (never leaked to checklists or coverage).
 */
export function computeAssignmentCoverage(
  targets: readonly CoverageTargetInput[],
): AssignmentCoverageReport {
  const assessTargets = targets.filter((t) => t.role === 'assess');
  const { assessMadCount, assessMakhrajSifatCount, counts } =
    countAssessTargets(assessTargets);

  const countOf = (ruleCode: keyof typeof MAD_RULES_TABLE): number =>
    counts[ruleCode] ?? 0;

  const muttasil = countOf('mad_wajib_muttasil');
  const munfasil = countOf('mad_jaiz_munfasil');
  const arid = countOf('mad_arid_lissukun');
  const layyin = countOf('mad_layyin');

  const checks: AssignmentCoverageCheck[] = [
    {
      checkCode: 'muttasil_consistency',
      isTestable: muttasil >= 2,
      assessInstanceCount: muttasil,
      detail: muttasil >= 2 ? 'testable' : 'needs_two_instances',
    },
    {
      checkCode: 'munfasil_consistency',
      isTestable: munfasil >= 2,
      assessInstanceCount: munfasil,
      detail: munfasil >= 2 ? 'testable' : 'needs_two_instances',
    },
    {
      checkCode: 'arid_consistency',
      isTestable: arid >= 2,
      assessInstanceCount: arid,
      detail: arid >= 2 ? 'testable' : 'needs_two_instances',
    },
    {
      checkCode: 'layyin_consistency',
      isTestable: layyin >= 2,
      assessInstanceCount: layyin,
      detail: layyin >= 2 ? 'testable' : 'needs_two_instances',
    },
    {
      checkCode: 'hierarchy_munfasil_le_muttasil',
      isTestable: muttasil >= 1 && munfasil >= 1,
      assessInstanceCount: muttasil + munfasil,
      detail: muttasil >= 1 && munfasil >= 1 ? 'testable' : 'needs_both_rules',
    },
    {
      checkCode: 'hierarchy_layyin_le_arid',
      isTestable: arid >= 1 && layyin >= 1,
      assessInstanceCount: arid + layyin,
      detail: arid >= 1 && layyin >= 1 ? 'testable' : 'needs_both_rules',
    },
  ];

  return {
    assessTotalCount: assessTargets.length,
    assessMadCount,
    assessMakhrajSifatCount,
    countsByRule: counts,
    checks,
    testableCheckCount: checks.filter((c) => c.isTestable).length,
  };
}
