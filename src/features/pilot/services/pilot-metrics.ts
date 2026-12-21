import { and, eq } from 'drizzle-orm';

import {
  pilotVerseTargets,
  reviewItemAssessments,
  reviews,
  submissions,
} from '@/db/phase1-schema';
import type { DbExecutor } from '@/lib/db';

import {
  type AgreementCell,
  computeMedian,
  computePairAgreementCell,
  type MadRatingPair,
  MIN_AGREEMENT_PAIRS,
} from '../lib/agreement-metrics';

export type WeeklyBucketMetric = Readonly<{
  weekStartIso: string;
  submissionCount: number;
  activeStudentCount: number;
}>;

export type PilotMetricsReport = Readonly<{
  generatedAt: string;
  windowStartIso: string | null;
  minAgreementPairs: number;
  totals: Readonly<{
    readySubmissionCount: number;
    submittedReviewCount: number;
    teacherSubmittedCount: number;
    assessorSubmittedCount: number;
    uniqueActiveStudentCount: number;
    returningStudentCount: number;
    returnRate: number | null;
    medianReviewDurationSec: number | null;
    notAssessedItemCount: number;
    totalAssessItemCount: number;
    notAssessedShare: number | null;
  }>;
  weekly: readonly WeeklyBucketMetric[];
  agreementOverall: AgreementCell;
  agreementByRule: readonly AgreementCell[];
}>;

function isoWeekStart(date: Date): string {
  const utc = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = utc.getUTCDay();
  const diffToMonday = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diffToMonday);
  return utc.toISOString().slice(0, 10);
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function buildWeeklyAndReturnStats(
  filteredSubs: readonly Readonly<{
    id: string;
    studentId: string;
    createdAt: Date;
  }>[],
) {
  const weekBuckets = new Map<
    string,
    { submissionCount: number; students: Set<string> }
  >();
  const weeksByStudent = new Map<string, Set<string>>();

  for (const sub of filteredSubs) {
    const week = isoWeekStart(sub.createdAt);
    const bucket = weekBuckets.get(week) ?? {
      submissionCount: 0,
      students: new Set<string>(),
    };
    bucket.submissionCount += 1;
    bucket.students.add(sub.studentId);
    weekBuckets.set(week, bucket);

    const studentWeeks = weeksByStudent.get(sub.studentId) ?? new Set<string>();
    studentWeeks.add(week);
    weeksByStudent.set(sub.studentId, studentWeeks);
  }

  const weekly: WeeklyBucketMetric[] = [...weekBuckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStartIso, bucket]) => ({
      weekStartIso,
      submissionCount: bucket.submissionCount,
      activeStudentCount: bucket.students.size,
    }));

  const uniqueActiveStudentCount = weeksByStudent.size;
  let returningStudentCount = 0;
  for (const studentWeeks of weeksByStudent.values()) {
    if (studentWeeks.size >= 2) {
      returningStudentCount += 1;
    }
  }
  const returnRate =
    uniqueActiveStudentCount === 0
      ? null
      : round4(returningStudentCount / uniqueActiveStudentCount);

  return {
    weekly,
    uniqueActiveStudentCount,
    returningStudentCount,
    returnRate,
  };
}

/**
 * Computes strictly aggregate pilot metrics with zero student/teacher/assessor identifiers.
 * Filters strictly to `role = 'assess'` targets and suppresses agreement cells with `< 10` pairs.
 */
export async function computePilotMetrics(
  database: DbExecutor,
  options?: Readonly<{ minPairs?: number; since?: Date }>,
): Promise<PilotMetricsReport> {
  const minPairs = options?.minPairs ?? MIN_AGREEMENT_PAIRS;
  const sinceMs = options?.since?.getTime() ?? null;

  const readySubs = await database
    .select({
      id: submissions.id,
      studentId: submissions.studentId,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .where(eq(submissions.status, 'ready_for_review'));

  const filteredSubs =
    sinceMs === null
      ? readySubs
      : readySubs.filter((s) => s.createdAt.getTime() >= sinceMs);

  const subIds = new Set(filteredSubs.map((s) => s.id));
  const {
    weekly,
    uniqueActiveStudentCount,
    returningStudentCount,
    returnRate,
  } = buildWeeklyAndReturnStats(filteredSubs);

  const submittedReviews = await database
    .select({
      id: reviews.id,
      submissionId: reviews.submissionId,
      reviewerRole: reviews.reviewerRole,
      reviewDurationSec: reviews.reviewDurationSec,
    })
    .from(reviews)
    .where(eq(reviews.status, 'submitted'));

  const scopedReviews =
    sinceMs === null
      ? submittedReviews
      : submittedReviews.filter((r) => subIds.has(r.submissionId));

  const reviewById = new Map(scopedReviews.map((r) => [r.id, r]));
  const teacherSubmittedCount = scopedReviews.filter(
    (r) => r.reviewerRole === 'teacher',
  ).length;
  const assessorSubmittedCount = scopedReviews.filter(
    (r) => r.reviewerRole === 'assessor',
  ).length;

  const assessRows = await database
    .select({
      reviewId: reviewItemAssessments.reviewId,
      targetItemId: reviewItemAssessments.targetItemId,
      targetType: reviewItemAssessments.targetType,
      ruleCode: pilotVerseTargets.ruleCode,
      state: reviewItemAssessments.state,
      perceivedHarakat: reviewItemAssessments.perceivedHarakat,
      truthClass: reviewItemAssessments.truthClass,
    })
    .from(reviewItemAssessments)
    .innerJoin(
      pilotVerseTargets,
      eq(pilotVerseTargets.id, reviewItemAssessments.targetItemId),
    )
    .where(and(eq(pilotVerseTargets.role, 'assess')));

  const scopedAssessRows = assessRows.filter((row) =>
    reviewById.has(row.reviewId),
  );

  const notAssessedItemCount = scopedAssessRows.filter(
    (row) => row.state === 'not_assessed',
  ).length;
  const totalAssessItemCount = scopedAssessRows.length;
  const notAssessedShare =
    totalAssessItemCount === 0
      ? null
      : round4(notAssessedItemCount / totalAssessItemCount);

  // Pair Teacher vs Assessor ratings on identical (submissionId, targetItemId) for mad targets
  const teacherMadBySubTarget = new Map<
    string,
    {
      ruleCode: string;
      state: (typeof scopedAssessRows)[number]['state'];
      perceivedHarakat: number | null;
      truthClass: (typeof scopedAssessRows)[number]['truthClass'];
    }
  >();
  const assessorMadBySubTarget = new Map<
    string,
    {
      ruleCode: string;
      state: (typeof scopedAssessRows)[number]['state'];
      perceivedHarakat: number | null;
      truthClass: (typeof scopedAssessRows)[number]['truthClass'];
    }
  >();

  for (const row of scopedAssessRows) {
    if (row.targetType !== 'mad') continue;
    const rev = reviewById.get(row.reviewId);
    if (!rev) continue;
    const key = `${rev.submissionId}::${row.targetItemId}`;
    const obs = {
      ruleCode: row.ruleCode ?? 'unknown',
      state: row.state,
      perceivedHarakat: row.perceivedHarakat,
      truthClass: row.truthClass,
    };
    if (rev.reviewerRole === 'teacher') {
      teacherMadBySubTarget.set(key, obs);
    } else {
      assessorMadBySubTarget.set(key, obs);
    }
  }

  const allPairs: MadRatingPair[] = [];
  const pairsByRule = new Map<string, MadRatingPair[]>();

  for (const [key, teacherObs] of teacherMadBySubTarget.entries()) {
    const assessorObs = assessorMadBySubTarget.get(key);
    if (!assessorObs) continue;
    const pair: MadRatingPair = {
      ruleCode: teacherObs.ruleCode,
      teacher: {
        state: teacherObs.state,
        perceivedHarakat: teacherObs.perceivedHarakat,
        truthClass: teacherObs.truthClass,
      },
      assessor: {
        state: assessorObs.state,
        perceivedHarakat: assessorObs.perceivedHarakat,
        truthClass: assessorObs.truthClass,
      },
    };
    allPairs.push(pair);
    const bucket = pairsByRule.get(pair.ruleCode) ?? [];
    bucket.push(pair);
    pairsByRule.set(pair.ruleCode, bucket);
  }

  const agreementOverall = computePairAgreementCell(
    'all_mad',
    allPairs,
    minPairs,
  );
  const agreementByRule = [...pairsByRule.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ruleCode, pairs]) =>
      computePairAgreementCell(ruleCode, pairs, minPairs),
    );

  return {
    generatedAt: new Date().toISOString(),
    windowStartIso: options?.since ? options.since.toISOString() : null,
    minAgreementPairs: minPairs,
    totals: {
      readySubmissionCount: filteredSubs.length,
      submittedReviewCount: scopedReviews.length,
      teacherSubmittedCount,
      assessorSubmittedCount,
      uniqueActiveStudentCount,
      returningStudentCount,
      returnRate,
      medianReviewDurationSec: computeMedian(
        scopedReviews.map((r) => r.reviewDurationSec),
      ),
      notAssessedItemCount,
      totalAssessItemCount,
      notAssessedShare,
    },
    weekly,
    agreementOverall,
    agreementByRule,
  };
}
