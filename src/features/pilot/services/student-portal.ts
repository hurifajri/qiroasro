import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  assignments,
  classes,
  classMembers,
  pilotVerses,
  pilotVerseTargets,
  reviews,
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

import { requireActiveUser } from './auth-guards';
import { getUserConsentMap } from './consents';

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
  teacherReview: Readonly<{
    id: string;
    submittedAt: string;
    overallNote: string | null;
    hasVoiceNote: boolean;
  }> | null;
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

/**
 * Loads all `/classes` portal data for the authenticated active user.
 * Enforces:
 * - No `role = 'reference'` targets returned.
 * - No `draft` reviews or `assessor` reviews returned.
 * - No class profile columns leaked to the student UI.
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

  const submissionIds = rawSubmissions.map((row) => row.id);
  const teacherReviews =
    submissionIds.length > 0
      ? await database
          .select({
            id: reviews.id,
            submissionId: reviews.submissionId,
            submittedAt: reviews.submittedAt,
            overallNote: reviews.overallNote,
            voiceNoteKey: reviews.voiceNoteKey,
          })
          .from(reviews)
          .where(
            and(
              inArray(reviews.submissionId, submissionIds),
              eq(reviews.reviewerRole, 'teacher'),
              eq(reviews.status, 'submitted'),
            ),
          )
      : [];

  const teacherReviewBySubId = new Map(
    teacherReviews.map((row) => [row.submissionId, row]),
  );

  const formattedSubmissions: StudentSubmissionItem[] = rawSubmissions.map(
    (row) => {
      const review = teacherReviewBySubId.get(row.id);
      return {
        id: row.id,
        assignmentId: row.assignmentId,
        assignmentTitle: row.assignmentTitle,
        className: row.className,
        status: row.status,
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        durationMs: row.durationMs,
        createdAt: row.createdAt.toISOString(),
        teacherReview: review?.submittedAt
          ? {
              id: review.id,
              submittedAt: review.submittedAt.toISOString(),
              overallNote: review.overallNote,
              hasVoiceNote: review.voiceNoteKey !== null,
            }
          : null,
      };
    },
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
