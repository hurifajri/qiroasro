import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  assignments,
  classes,
  classMembers,
  pilotVerses,
  pilotVerseTargets,
  reviewItemAssessments,
  reviewManualNotes,
  reviews,
  reviewSessionChecks,
  submissions,
} from '@/db/phase1-schema';
import { env } from '@/env';
import {
  CONSENT_REGISTRY,
  type ConsentRegistry,
  type ConsentType,
  getConsentEntry,
} from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';
import type {
  AssessmentState,
  AssessmentVerdict,
  SessionCheckCode,
  SessionCheckVerdict,
  TargetType,
} from '@/lib/tajwid-eval';
import { getTajwidReferenceUrl } from '@/lib/tajwid-links';
import { isValidRuleCode } from '@/lib/tajwid-rules';

import {
  classifyStudentItemFeedback,
  getSessionCheckReferenceUrl,
  type StudentFeedbackStatus,
} from '../lib/student-feedback';
import { requireActiveUser } from './auth-guards';
import { getUserConsentMap } from './consents';
import { getProfileValueForRule } from './reviews';

export type ConsentCopyItem = Readonly<{
  consentType: ConsentType;
  version: string;
  status: 'draft' | 'final';
  canonicalText: string;
}>;

export type StudentClassSummary = Readonly<{
  id: string;
  name: string;
  joinedAt: string;
}>;

export type StudentAssignmentItem = Readonly<{
  id: string;
  classId: string;
  className: string;
  title: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  arabicTextNormalized: string;
  /** Strictly `role = 'assess'` count; `role = 'reference'` targets are NEVER exposed. */
  assessTargetCount: number;
}>;

export type StudentFeedbackItem = Readonly<{
  targetItemId: string;
  label: string;
  targetSurfaceText: string;
  wordIndex: number;
  targetType: TargetType;
  ruleCode: string;
  state: AssessmentState;
  perceivedHarakat: number | null;
  verdict: AssessmentVerdict;
  differsFromProfile: boolean | null;
  classStandardHarakat: number | null;
  feedbackStatus: StudentFeedbackStatus;
  referenceUrl: string | null;
}>;

export type StudentSessionCheckItem = Readonly<{
  checkCode: SessionCheckCode;
  derivedVerdict: SessionCheckVerdict;
  referenceUrl: string;
}>;

export type StudentManualNoteItem = Readonly<{
  id: string;
  timestampMs: number;
  category: 'makhraj' | 'sifat' | 'mad' | 'other';
  ruleCode: string | null;
  noteText: string;
  referenceUrl: string | null;
}>;

export type StudentTeacherReview = Readonly<{
  id: string;
  submittedAt: string;
  overallNote: string | null;
  hasVoiceNote: boolean;
  items: readonly StudentFeedbackItem[];
  sessionChecks: readonly StudentSessionCheckItem[];
  manualNotes: readonly StudentManualNoteItem[];
}>;

export type StudentSubmissionItem = Readonly<{
  id: string;
  assignmentId: string;
  assignmentTitle: string;
  className: string;
  status: 'uploading' | 'ready_for_review' | 'failed';
  mimeType: string;
  sizeBytes: number | null;
  durationMs: number | null;
  createdAt: string;
  /** ONLY the class teacher's submitted review; drafts & assessor reviews are NEVER exposed. */
  teacherReview: StudentTeacherReview | null;
}>;

export type StudentPortalData = Readonly<{
  userRole: 'student' | 'teacher' | 'assessor';
  hasAdultConfirmation: boolean;
  hasTier1Consent: boolean;
  hasTier2Consent: boolean;
  isDraftBlockedInProduction: boolean;
  maxAudioBytes: number;
  consentCopy: Readonly<{
    adult_confirmation: ConsentCopyItem;
    student_tier1_review: ConsentCopyItem;
    student_tier2_ai_research: ConsentCopyItem;
  }>;
  classes: readonly StudentClassSummary[];
  assignments: readonly StudentAssignmentItem[];
  submissions: readonly StudentSubmissionItem[];
}>;

function buildConsentCopyItem(
  consentType:
    'adult_confirmation' | 'student_tier1_review' | 'student_tier2_ai_research',
  registry: ConsentRegistry,
): ConsentCopyItem {
  const entry = getConsentEntry(consentType, undefined, registry);
  if (!entry) {
    throw new Error(`Missing active registry entry for '${consentType}'.`);
  }
  return {
    consentType,
    version: entry.version,
    status: entry.status,
    canonicalText: entry.canonicalText,
  };
}

function safeTajwidUrl(ruleCode: string | null): string | null {
  if (!ruleCode || !isValidRuleCode(ruleCode)) return null;
  return getTajwidReferenceUrl(ruleCode);
}

async function hydrateTeacherReviews(
  database: DbExecutor,
  submissionIds: readonly string[],
): Promise<Map<string, StudentTeacherReview>> {
  const result = new Map<string, StudentTeacherReview>();
  if (submissionIds.length === 0) return result;

  const teacherReviews = await database
    .select({
      id: reviews.id,
      submissionId: reviews.submissionId,
      submittedAt: reviews.submittedAt,
      overallNote: reviews.overallNote,
      voiceNoteKey: reviews.voiceNoteKey,
      profileSnapshotJson: reviews.profileSnapshotJson,
    })
    .from(reviews)
    .where(
      and(
        inArray(reviews.submissionId, [...submissionIds]),
        eq(reviews.reviewerRole, 'teacher'),
        eq(reviews.status, 'submitted'),
      ),
    );

  const submittedRows = teacherReviews.filter((r) => r.submittedAt !== null);
  const reviewIds = submittedRows.map((r) => r.id);
  if (reviewIds.length === 0) return result;

  const [itemRows, checkRows, noteRows] = await Promise.all([
    database
      .select({
        reviewId: reviewItemAssessments.reviewId,
        targetItemId: reviewItemAssessments.targetItemId,
        label: pilotVerseTargets.label,
        targetSurfaceText: pilotVerseTargets.targetSurfaceText,
        wordIndex: pilotVerseTargets.wordIndex,
        targetType: reviewItemAssessments.targetType,
        ruleCode: pilotVerseTargets.ruleCode,
        state: reviewItemAssessments.state,
        perceivedHarakat: reviewItemAssessments.perceivedHarakat,
        verdict: reviewItemAssessments.verdict,
        differsFromProfile: reviewItemAssessments.differsFromProfile,
        orderIndex: pilotVerseTargets.orderIndex,
      })
      .from(reviewItemAssessments)
      .innerJoin(
        pilotVerseTargets,
        eq(pilotVerseTargets.id, reviewItemAssessments.targetItemId),
      )
      .where(
        and(
          inArray(reviewItemAssessments.reviewId, reviewIds),
          eq(pilotVerseTargets.role, 'assess'),
        ),
      )
      .orderBy(asc(pilotVerseTargets.orderIndex)),
    database
      .select({
        reviewId: reviewSessionChecks.reviewId,
        checkCode: reviewSessionChecks.checkCode,
        derivedVerdict: reviewSessionChecks.derivedVerdict,
      })
      .from(reviewSessionChecks)
      .where(inArray(reviewSessionChecks.reviewId, reviewIds)),
    database
      .select({
        id: reviewManualNotes.id,
        reviewId: reviewManualNotes.reviewId,
        timestampMs: reviewManualNotes.timestampMs,
        category: reviewManualNotes.category,
        ruleCode: reviewManualNotes.ruleCode,
        noteText: reviewManualNotes.noteText,
      })
      .from(reviewManualNotes)
      .where(inArray(reviewManualNotes.reviewId, reviewIds))
      .orderBy(asc(reviewManualNotes.timestampMs)),
  ]);

  for (const rev of submittedRows) {
    const items: StudentFeedbackItem[] = itemRows
      .filter((row) => row.reviewId === rev.id)
      .map((row) => {
        const ruleCode = row.ruleCode ?? '';
        const classStandardHarakat =
          row.targetType === 'mad' && rev.profileSnapshotJson
            ? getProfileValueForRule(ruleCode, rev.profileSnapshotJson)
            : null;
        return {
          targetItemId: row.targetItemId,
          label: row.label,
          targetSurfaceText: row.targetSurfaceText,
          wordIndex: row.wordIndex,
          targetType: row.targetType,
          ruleCode,
          state: row.state,
          perceivedHarakat: row.perceivedHarakat,
          verdict: row.verdict,
          differsFromProfile: row.differsFromProfile,
          classStandardHarakat,
          feedbackStatus: classifyStudentItemFeedback({
            state: row.state,
            verdict: row.verdict,
            differsFromProfile: row.differsFromProfile,
          }),
          referenceUrl: safeTajwidUrl(ruleCode),
        };
      });

    const sessionChecks: StudentSessionCheckItem[] = checkRows
      .filter((row) => row.reviewId === rev.id)
      .map((row) => ({
        checkCode: row.checkCode,
        derivedVerdict: row.derivedVerdict,
        referenceUrl: getSessionCheckReferenceUrl(row.checkCode),
      }));

    const manualNotes: StudentManualNoteItem[] = noteRows
      .filter((row) => row.reviewId === rev.id)
      .map((row) => ({
        id: row.id,
        timestampMs: row.timestampMs,
        category: row.category,
        ruleCode: row.ruleCode,
        noteText: row.noteText,
        referenceUrl: safeTajwidUrl(row.ruleCode),
      }));

    result.set(rev.submissionId, {
      id: rev.id,
      submittedAt: (rev.submittedAt ?? new Date()).toISOString(),
      overallNote: rev.overallNote,
      hasVoiceNote: rev.voiceNoteKey !== null,
      items,
      sessionChecks,
      manualNotes,
    });
  }

  return result;
}

/**
 * Loads all `/classes` portal data for the authenticated active user.
 * Enforces:
 * - No `role = 'reference'` targets returned.
 * - No `draft` reviews or `assessor` reviews returned.
 * - Transparent teacher feedback statuses distinguish `OK`, `Valid, differs from class standard`, `Needs Improvement`, `Not Assessed`, and `Unsure`.
 */
export async function getStudentPortalData(
  database: DbExecutor,
  userId: string,
  options?: Readonly<{ nodeEnv?: string; registry?: ConsentRegistry }>,
): Promise<StudentPortalData> {
  const activeUser = await requireActiveUser(database, userId);
  const registry = options?.registry ?? CONSENT_REGISTRY;
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;

  const consentMap = await getUserConsentMap(database, activeUser.id);
  const adultCopy = buildConsentCopyItem('adult_confirmation', registry);
  const tier1Copy = buildConsentCopyItem('student_tier1_review', registry);
  const tier2Copy = buildConsentCopyItem('student_tier2_ai_research', registry);

  const isDraftBlockedInProduction =
    nodeEnv === 'production' &&
    (adultCopy.status === 'draft' || tier1Copy.status === 'draft');

  const enrolledClasses = await database
    .select({
      id: classes.id,
      name: classes.name,
      joinedAt: classMembers.joinedAt,
    })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(eq(classMembers.studentId, activeUser.id))
    .orderBy(asc(classMembers.joinedAt));

  const classIds = enrolledClasses.map((row) => row.id);
  const classNameById = new Map(
    enrolledClasses.map((row) => [row.id, row.name]),
  );

  let assignmentRows: StudentAssignmentItem[] = [];
  if (classIds.length > 0) {
    const rawAssignments = await database
      .select({
        id: assignments.id,
        classId: assignments.classId,
        pilotVerseId: assignments.pilotVerseId,
        title: assignments.title,
        verseKey: pilotVerses.verseKey,
        surahName: pilotVerses.surahName,
        ayahRange: pilotVerses.ayahRange,
        arabicTextNormalized: pilotVerses.arabicTextNormalized,
      })
      .from(assignments)
      .innerJoin(pilotVerses, eq(pilotVerses.id, assignments.pilotVerseId))
      .where(inArray(assignments.classId, classIds))
      .orderBy(desc(assignments.createdAt));

    const verseIds = [
      ...new Set(rawAssignments.map((row) => row.pilotVerseId)),
    ];
    const assessCounts =
      verseIds.length > 0
        ? await database
            .select({
              pilotVerseId: pilotVerseTargets.pilotVerseId,
              count: sql<number>`count(*)::int`,
            })
            .from(pilotVerseTargets)
            .where(
              and(
                inArray(pilotVerseTargets.pilotVerseId, verseIds),
                eq(pilotVerseTargets.role, 'assess'),
              ),
            )
            .groupBy(pilotVerseTargets.pilotVerseId)
        : [];
    const countByVerseId = new Map(
      assessCounts.map((row) => [row.pilotVerseId, row.count]),
    );

    assignmentRows = rawAssignments.map((row) => ({
      id: row.id,
      classId: row.classId,
      className: classNameById.get(row.classId) ?? '',
      title: row.title,
      verseKey: row.verseKey,
      surahName: row.surahName,
      ayahRange: row.ayahRange,
      arabicTextNormalized: row.arabicTextNormalized,
      assessTargetCount: countByVerseId.get(row.pilotVerseId) ?? 0,
    }));
  }

  const rawSubmissions = await database
    .select({
      id: submissions.id,
      assignmentId: submissions.assignmentId,
      assignmentTitle: assignments.title,
      className: classes.name,
      status: submissions.status,
      mimeType: submissions.mimeType,
      sizeBytes: submissions.sizeBytes,
      durationMs: submissions.durationMs,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(classes, eq(classes.id, assignments.classId))
    .where(eq(submissions.studentId, activeUser.id))
    .orderBy(desc(submissions.createdAt));

  const teacherReviewBySubId = await hydrateTeacherReviews(
    database,
    rawSubmissions.map((row) => row.id),
  );

  const formattedSubmissions: StudentSubmissionItem[] = rawSubmissions.map(
    (row) => ({
      id: row.id,
      assignmentId: row.assignmentId,
      assignmentTitle: row.assignmentTitle,
      className: row.className,
      status: row.status,
      mimeType: row.mimeType,
      sizeBytes: row.sizeBytes,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      teacherReview: teacherReviewBySubId.get(row.id) ?? null,
    }),
  );

  return {
    userRole: activeUser.role,
    hasAdultConfirmation: consentMap.adult_confirmation?.action === 'granted',
    hasTier1Consent: consentMap.student_tier1_review?.action === 'granted',
    hasTier2Consent: consentMap.student_tier2_ai_research?.action === 'granted',
    isDraftBlockedInProduction,
    maxAudioBytes: env.MAX_AUDIO_BYTES,
    consentCopy: {
      adult_confirmation: adultCopy,
      student_tier1_review: tier1Copy,
      student_tier2_ai_research: tier2Copy,
    },
    classes: enrolledClasses.map((row) => ({
      id: row.id,
      name: row.name,
      joinedAt: row.joinedAt.toISOString(),
    })),
    assignments: assignmentRows,
    submissions: formattedSubmissions,
  };
}
