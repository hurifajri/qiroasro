import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  array,
  integer,
  maxLength,
  maxValue,
  minLength,
  minValue,
  nullable,
  number,
  object,
  optional,
  picklist,
  pipe,
  safeParse,
  string,
  trim,
  uuid,
} from 'valibot';

import { user, type UserRole } from '@/db/auth-schema';
import {
  assignments,
  classAssessors,
  classes,
  type ClassProfileSnapshot,
  pilotVerses,
  pilotVerseTargets,
  reviewItemAssessments,
  reviewManualNotes,
  reviews,
  reviewSessionChecks,
  storageDeletionOutbox,
  submissions,
} from '@/db/phase1-schema';
import { env } from '@/env';
import {
  assertConsentEntryAllowed,
  CONSENT_REGISTRY,
  type ConsentRegistry,
  getConsentEntry,
} from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';
import {
  createPresignedPutUrl,
  deleteAudioObject,
  generateStorageObjectKey,
  headAudioObject,
  isAllowedAudioMimeType,
  normalizeMimeType,
  resolvePresignedPutTtl,
} from '@/lib/storage';
import {
  type AssessmentState,
  type AssessmentVerdict,
  DERIVATION_VERSION,
  evaluateItem,
  evaluateSessionChecks,
  type SessionCheckCode,
  type SessionCheckVerdict,
  type TargetType,
  type TruthClass,
} from '@/lib/tajwid-eval';
import { RULE_CODES } from '@/lib/tajwid-rules';

import { capReviewDurationSec } from '../lib/active-timer';
import {
  type AssignmentCoverageReport,
  computeAssignmentCoverage,
} from '../lib/assignment-coverage';
import {
  assertClassTeacher,
  isPilotAdminEmail,
  isSubmissionSampledForAssessor,
  requireActiveUser,
  requireRole,
} from './auth-guards';
import { type DeleteStorageObjectFn, processOutboxRows } from './cleanup';
import { getLatestConsentEvent } from './consents';
import {
  AuthorizationError,
  ConsentRequiredError,
  NotFoundError,
  ValidationError,
} from './errors';

/** Strictly anti-anchoring target contract: no expected harakat values and no `role` field. */
export type ReviewerAssessTarget = Readonly<{
  id: string;
  targetKey: string;
  type: TargetType;
  ruleCode: string;
  label: string;
  wordIndex: number;
  targetSurfaceText: string;
  textAnchorStart: number;
  textAnchorEnd: number;
  orderIndex: number;
}>;

export type TeachClassSummary = Readonly<{
  id: string;
  name: string;
  inviteCode: string | null;
  assignments: readonly Readonly<{
    id: string;
    title: string;
    verseKey: string;
    surahName: string;
    ayahRange: string;
    createdAt: string;
    coverage: AssignmentCoverageReport;
  }>[];
}>;

export type TeachPilotVerseOption = Readonly<{
  id: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  isFrozen: boolean;
  coverage: AssignmentCoverageReport;
}>;

export type TeachQueueItem = Readonly<{
  submissionId: string;
  assignmentId: string;
  assignmentTitle: string;
  classId: string;
  className: string;
  verseKey: string;
  surahName: string;
  ayahRange: string;
  mimeType: string;
  durationMs: number | null;
  createdAt: string;
  hasDraftReview: boolean;
}>;

export type TeachSubmittedItem = Readonly<{
  reviewId: string;
  submissionId: string;
  assignmentTitle: string;
  className: string;
  verseKey: string;
  submittedAt: string;
  reviewDurationSec: number;
  durationCapped: boolean;
}>;

export type TeachDashboardData = Readonly<{
  userRole: 'teacher' | 'assessor';
  isPilotAdmin: boolean;
  hasTeacherTerms: boolean;
  isDraftBlockedInProduction: boolean;
  teacherTermsCopy: Readonly<{
    version: string;
    status: 'draft' | 'final';
    canonicalText: string;
  }>;
  classes: readonly TeachClassSummary[];
  pilotVerses: readonly TeachPilotVerseOption[];
  queue: readonly TeachQueueItem[];
  submittedReviews: readonly TeachSubmittedItem[];
}>;

export type ReviewAssessmentReadonly = Readonly<{
  targetItemId: string;
  targetType: TargetType;
  perceivedHarakat: number | null;
  state: AssessmentState;
  verdict: AssessmentVerdict;
  truthClass: TruthClass;
  differsFromProfile: boolean | null;
}>;

export type ReviewSessionCheckReadonly = Readonly<{
  checkCode: SessionCheckCode;
  derivedVerdict: SessionCheckVerdict;
}>;

export type ReviewManualNoteReadonly = Readonly<{
  id: string;
  timestampMs: number;
  category: 'makhraj' | 'sifat' | 'mad' | 'other';
  ruleCode: string | null;
  noteText: string;
}>;

export type SubmittedReviewReadonly = Readonly<{
  id: string;
  reviewerRole: 'teacher' | 'assessor';
  status: 'submitted';
  submittedAt: string;
  overallNote: string | null;
  hasVoiceNote: boolean;
  reviewDurationSec: number;
  durationCapped: boolean;
  derivationVersion: string;
  assessments: readonly ReviewAssessmentReadonly[];
  sessionChecks: readonly ReviewSessionCheckReadonly[];
  manualNotes: readonly ReviewManualNoteReadonly[];
}>;

export type ReviewWorkspaceData = Readonly<{
  reviewerRole: 'teacher' | 'assessor';
  hasTeacherTerms: boolean;
  isDraftBlockedInProduction: boolean;
  teacherTermsVersion: string;
  teacherTermsStatus: 'draft' | 'final';
  submission: Readonly<{
    id: string;
    assignmentId: string;
    assignmentTitle: string;
    classId: string;
    className: string;
    mimeType: string;
    durationMs: number | null;
    createdAt: string;
  }>;
  verse: Readonly<{
    verseKey: string;
    surahName: string;
    ayahRange: string;
    arabicTextNormalized: string;
    words: readonly string[];
  }>;
  /** Strictly `role = 'assess'` targets with zero expected values. */
  targets: readonly ReviewerAssessTarget[];
  coverage: AssignmentCoverageReport;
  draftVoiceNotePresent: boolean;
  /** Present only once THIS reviewer has submitted. */
  ownSubmittedReview: SubmittedReviewReadonly | null;
  /** Present ONLY when BOTH teacher and assessor have submitted. */
  peerSubmittedReview: SubmittedReviewReadonly | null;
}>;

const MANUAL_NOTE_CATEGORIES = ['makhraj', 'sifat', 'mad', 'other'] as const;
const MAKHRAJ_SIFAT_CHOICES = ['ok', 'makhraj_error', 'sifat_error'] as const;

export const SubmitReviewInputSchema = object({
  submissionId: pipe(string(), uuid()),
  items: array(
    object({
      targetItemId: pipe(string(), uuid()),
      state: picklist(['assessed', 'unsure', 'not_assessed'] as const),
      perceivedHarakat: nullable(
        pipe(number(), integer(), minValue(1), maxValue(7)),
      ),
      makhrajSifatVerdict: nullable(picklist(MAKHRAJ_SIFAT_CHOICES)),
    }),
  ),
  manualNotes: array(
    object({
      timestampMs: pipe(number(), integer(), minValue(0)),
      category: picklist(MANUAL_NOTE_CATEGORIES),
      ruleCode: nullable(picklist(RULE_CODES)),
      noteText: pipe(string(), trim(), minLength(1), maxLength(2000)),
    }),
  ),
  overallNote: optional(nullable(pipe(string(), maxLength(4000)))),
  reviewDurationSec: pipe(number(), minValue(0)),
});

export type SubmitReviewInput = Readonly<{
  submissionId: string;
  items: readonly Readonly<{
    targetItemId: string;
    state: AssessmentState;
    perceivedHarakat: number | null;
    makhrajSifatVerdict: 'ok' | 'makhraj_error' | 'sifat_error' | null;
  }>[];
  manualNotes: readonly Readonly<{
    timestampMs: number;
    category: 'makhraj' | 'sifat' | 'mad' | 'other';
    ruleCode: (typeof RULE_CODES)[number] | null;
    noteText: string;
  }>[];
  overallNote?: string | null;
  reviewDurationSec: number;
}>;

export function getProfileValueForRule(
  ruleCode: string,
  profile: ClassProfileSnapshot,
): number | null {
  switch (ruleCode) {
    case 'mad_wajib_muttasil': {
      return profile.profileMuttasilHarakat;
    }
    case 'mad_jaiz_munfasil': {
      return profile.profileMunfasilHarakat;
    }
    case 'mad_arid_lissukun': {
      return profile.profileAridHarakat;
    }
    case 'mad_layyin': {
      return profile.profileLayyinHarakat;
    }
    default: {
      return null;
    }
  }
}

async function assertTeacherTermsActive(
  database: DbExecutor,
  userId: string,
  options?: Readonly<{ nodeEnv?: string; registry?: ConsentRegistry }>,
): Promise<void> {
  const registry = options?.registry ?? CONSENT_REGISTRY;
  const latest = await getLatestConsentEvent(
    database,
    userId,
    'teacher_pilot_terms',
  );
  if (latest?.action !== 'granted') {
    throw new ConsentRequiredError(
      'Active teacher_pilot_terms consent is required before reviewing.',
    );
  }
  const entry = getConsentEntry(
    'teacher_pilot_terms',
    latest.version,
    registry,
  );
  if (!entry) {
    throw new ConsentRequiredError(
      `Unknown teacher_pilot_terms version '${latest.version}'.`,
    );
  }
  assertConsentEntryAllowed(entry, options?.nodeEnv);
}

async function authorizeReviewerForSubmission(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    samplePercent?: number;
  }>,
): Promise<
  Readonly<{
    reviewerRole: 'teacher' | 'assessor';
    submission: typeof submissions.$inferSelect;
    assignment: typeof assignments.$inferSelect;
    classRow: Readonly<{ id: string; name: string; teacherId: string }>;
  }>
> {
  const actor = await requireRole(database, input.actorUserId, [
    'teacher',
    'assessor',
  ]);

  const [joined] = await database
    .select({
      submission: submissions,
      assignment: assignments,
      classId: classes.id,
      className: classes.name,
      teacherId: classes.teacherId,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(classes, eq(classes.id, assignments.classId))
    .where(eq(submissions.id, input.submissionId))
    .limit(1);

  if (!joined) {
    throw new NotFoundError('Submission not found.');
  }

  if (actor.role === 'teacher') {
    if (joined.teacherId !== actor.id) {
      throw new AuthorizationError('You do not own this class.');
    }
  } else {
    const [assessorRow] = await database
      .select({ classId: classAssessors.classId })
      .from(classAssessors)
      .where(
        and(
          eq(classAssessors.classId, joined.classId),
          eq(classAssessors.assessorId, actor.id),
        ),
      )
      .limit(1);
    if (!assessorRow) {
      throw new AuthorizationError(
        'You are not assigned to assess this class.',
      );
    }
    if (
      !isSubmissionSampledForAssessor(joined.submission.id, input.samplePercent)
    ) {
      throw new AuthorizationError(
        'This submission is not in your assessor sample.',
      );
    }
  }

  return {
    reviewerRole: actor.role as 'teacher' | 'assessor',
    submission: joined.submission,
    assignment: joined.assignment,
    classRow: {
      id: joined.classId,
      name: joined.className,
      teacherId: joined.teacherId,
    },
  };
}

/** Creates an assignment and atomically freezes the referenced `pilot_verses` row. */
export async function createAssignment(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    classId: string;
    pilotVerseId: string;
    title: string;
  }>,
): Promise<typeof assignments.$inferSelect> {
  await assertClassTeacher(database, input.actorUserId, input.classId);
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) {
    throw new ValidationError('Assignment title cannot be empty.');
  }

  return database.transaction(async (tx) => {
    const [verse] = await tx
      .select({ id: pilotVerses.id, frozenAt: pilotVerses.frozenAt })
      .from(pilotVerses)
      .where(eq(pilotVerses.id, input.pilotVerseId))
      .limit(1);

    if (!verse) {
      throw new NotFoundError('Pilot verse not found.');
    }

    if (verse.frozenAt === null) {
      await tx
        .update(pilotVerses)
        .set({ frozenAt: sql`now()` })
        .where(
          and(
            eq(pilotVerses.id, input.pilotVerseId),
            isNull(pilotVerses.frozenAt),
          ),
        );
    }

    const [created] = await tx
      .insert(assignments)
      .values({
        classId: input.classId,
        pilotVerseId: input.pilotVerseId,
        title: trimmedTitle,
      })
      .returning();

    return created;
  });
}

async function loadVerseCoverageMap(
  database: DbExecutor,
  verseIds: readonly string[],
): Promise<Map<string, AssignmentCoverageReport>> {
  const result = new Map<string, AssignmentCoverageReport>();
  if (verseIds.length === 0) return result;

  const uniqueVerseIds = [...new Set(verseIds)];
  const rows = await database
    .select({
      pilotVerseId: pilotVerseTargets.pilotVerseId,
      type: pilotVerseTargets.type,
      ruleCode: pilotVerseTargets.ruleCode,
    })
    .from(pilotVerseTargets)
    .where(
      and(
        inArray(pilotVerseTargets.pilotVerseId, uniqueVerseIds),
        eq(pilotVerseTargets.role, 'assess'),
      ),
    );

  const grouped = new Map<
    string,
    { role: 'assess'; type: TargetType; ruleCode: string | null }[]
  >();
  for (const row of rows) {
    const bucket = grouped.get(row.pilotVerseId) ?? [];
    bucket.push({ role: 'assess', type: row.type, ruleCode: row.ruleCode });
    grouped.set(row.pilotVerseId, bucket);
  }

  for (const verseId of uniqueVerseIds) {
    result.set(verseId, computeAssignmentCoverage(grouped.get(verseId) ?? []));
  }
  return result;
}

export async function getTeachDashboardData(
  database: DbExecutor,
  userId: string,
  options?: Readonly<{
    nodeEnv?: string;
    registry?: ConsentRegistry;
    samplePercent?: number;
  }>,
): Promise<TeachDashboardData> {
  const actor = await requireRole(database, userId, ['teacher', 'assessor']);
  const registry = options?.registry ?? CONSENT_REGISTRY;
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;

  const termsEntry = getConsentEntry(
    'teacher_pilot_terms',
    undefined,
    registry,
  );
  if (!termsEntry) {
    throw new Error("Missing active registry entry for 'teacher_pilot_terms'.");
  }
  const latestTerms = await getLatestConsentEvent(
    database,
    actor.id,
    'teacher_pilot_terms',
  );
  const isDraftBlockedInProduction =
    nodeEnv === 'production' && termsEntry.status === 'draft';

  const classRows =
    actor.role === 'teacher'
      ? await database
          .select({
            id: classes.id,
            name: classes.name,
            inviteCode: classes.inviteCode,
          })
          .from(classes)
          .where(eq(classes.teacherId, actor.id))
          .orderBy(asc(classes.createdAt))
      : await database
          .select({
            id: classes.id,
            name: classes.name,
          })
          .from(classAssessors)
          .innerJoin(classes, eq(classes.id, classAssessors.classId))
          .where(eq(classAssessors.assessorId, actor.id))
          .orderBy(asc(classes.createdAt));

  const classIds = classRows.map((row) => row.id);
  const rawAssignments =
    classIds.length > 0
      ? await database
          .select({
            id: assignments.id,
            classId: assignments.classId,
            pilotVerseId: assignments.pilotVerseId,
            title: assignments.title,
            verseKey: pilotVerses.verseKey,
            surahName: pilotVerses.surahName,
            ayahRange: pilotVerses.ayahRange,
            createdAt: assignments.createdAt,
          })
          .from(assignments)
          .innerJoin(pilotVerses, eq(pilotVerses.id, assignments.pilotVerseId))
          .where(inArray(assignments.classId, classIds))
          .orderBy(desc(assignments.createdAt))
      : [];

  const verseOptionsRaw =
    actor.role === 'teacher'
      ? await database
          .select({
            id: pilotVerses.id,
            verseKey: pilotVerses.verseKey,
            surahName: pilotVerses.surahName,
            ayahRange: pilotVerses.ayahRange,
            frozenAt: pilotVerses.frozenAt,
          })
          .from(pilotVerses)
          .orderBy(asc(pilotVerses.verseKey))
      : [];

  const coverageMap = await loadVerseCoverageMap(database, [
    ...rawAssignments.map((a) => a.pilotVerseId),
    ...verseOptionsRaw.map((v) => v.id),
  ]);
  const emptyCoverage = computeAssignmentCoverage([]);

  const classSummaries: TeachClassSummary[] = classRows.map((cls) => ({
    id: cls.id,
    name: cls.name,
    inviteCode:
      'inviteCode' in cls && typeof cls.inviteCode === 'string'
        ? cls.inviteCode
        : null,
    assignments: rawAssignments
      .filter((a) => a.classId === cls.id)
      .map((a) => ({
        id: a.id,
        title: a.title,
        verseKey: a.verseKey,
        surahName: a.surahName,
        ayahRange: a.ayahRange,
        createdAt: a.createdAt.toISOString(),
        coverage: coverageMap.get(a.pilotVerseId) ?? emptyCoverage,
      })),
  }));

  const pilotVerseOptions: TeachPilotVerseOption[] = verseOptionsRaw.map(
    (v) => ({
      id: v.id,
      verseKey: v.verseKey,
      surahName: v.surahName,
      ayahRange: v.ayahRange,
      isFrozen: v.frozenAt !== null,
      coverage: coverageMap.get(v.id) ?? emptyCoverage,
    }),
  );

  const candidateSubs =
    classIds.length > 0
      ? await database
          .select({
            submissionId: submissions.id,
            assignmentId: submissions.assignmentId,
            assignmentTitle: assignments.title,
            classId: assignments.classId,
            className: classes.name,
            verseKey: pilotVerses.verseKey,
            surahName: pilotVerses.surahName,
            ayahRange: pilotVerses.ayahRange,
            mimeType: submissions.mimeType,
            durationMs: submissions.durationMs,
            createdAt: submissions.createdAt,
          })
          .from(submissions)
          .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
          .innerJoin(classes, eq(classes.id, assignments.classId))
          .innerJoin(pilotVerses, eq(pilotVerses.id, assignments.pilotVerseId))
          .innerJoin(user, eq(user.id, submissions.studentId))
          .where(
            and(
              inArray(assignments.classId, classIds),
              eq(submissions.status, 'ready_for_review'),
              sql`${user.deletedAt} IS NULL`,
            ),
          )
          .orderBy(asc(submissions.createdAt))
      : [];

  const scopedSubs =
    actor.role === 'assessor'
      ? candidateSubs.filter((row) =>
          isSubmissionSampledForAssessor(
            row.submissionId,
            options?.samplePercent,
          ),
        )
      : candidateSubs;

  const reviewerReviews =
    scopedSubs.length > 0
      ? await database
          .select({
            submissionId: reviews.submissionId,
            status: reviews.status,
          })
          .from(reviews)
          .where(
            and(
              eq(reviews.reviewerId, actor.id),
              inArray(
                reviews.submissionId,
                scopedSubs.map((s) => s.submissionId),
              ),
            ),
          )
      : [];

  const reviewStatusBySub = new Map(
    reviewerReviews.map((r) => [r.submissionId, r.status]),
  );

  const queue: TeachQueueItem[] = scopedSubs
    .filter((row) => reviewStatusBySub.get(row.submissionId) !== 'submitted')
    .map((row) => ({
      submissionId: row.submissionId,
      assignmentId: row.assignmentId,
      assignmentTitle: row.assignmentTitle,
      classId: row.classId,
      className: row.className,
      verseKey: row.verseKey,
      surahName: row.surahName,
      ayahRange: row.ayahRange,
      mimeType: row.mimeType,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
      hasDraftReview: reviewStatusBySub.get(row.submissionId) === 'draft',
    }));

  const [submittedRows, userEmailRows] = await Promise.all([
    database
      .select({
        reviewId: reviews.id,
        submissionId: reviews.submissionId,
        assignmentTitle: assignments.title,
        className: classes.name,
        verseKey: pilotVerses.verseKey,
        submittedAt: reviews.submittedAt,
        reviewDurationSec: reviews.reviewDurationSec,
        durationCapped: reviews.durationCapped,
      })
      .from(reviews)
      .innerJoin(submissions, eq(submissions.id, reviews.submissionId))
      .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
      .innerJoin(classes, eq(classes.id, assignments.classId))
      .innerJoin(pilotVerses, eq(pilotVerses.id, assignments.pilotVerseId))
      .where(
        and(eq(reviews.reviewerId, actor.id), eq(reviews.status, 'submitted')),
      )
      .orderBy(desc(reviews.submittedAt))
      .limit(50),
    database
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, actor.id))
      .limit(1),
  ]);
  const userEmailRow = userEmailRows[0];

  return {
    userRole: actor.role as 'teacher' | 'assessor',
    isPilotAdmin: isPilotAdminEmail(userEmailRow?.email),
    hasTeacherTerms: latestTerms?.action === 'granted',
    isDraftBlockedInProduction,
    teacherTermsCopy: {
      version: termsEntry.version,
      status: termsEntry.status,
      canonicalText: termsEntry.canonicalText,
    },
    classes: classSummaries,
    pilotVerses: pilotVerseOptions,
    queue,
    submittedReviews: submittedRows
      .filter((row) => row.submittedAt !== null)
      .map((row) => ({
        reviewId: row.reviewId,
        submissionId: row.submissionId,
        assignmentTitle: row.assignmentTitle,
        className: row.className,
        verseKey: row.verseKey,
        submittedAt: (row.submittedAt ?? new Date()).toISOString(),
        reviewDurationSec: row.reviewDurationSec,
        durationCapped: row.durationCapped,
      })),
  };
}

async function hydrateSubmittedReview(
  database: DbExecutor,
  reviewRow: typeof reviews.$inferSelect,
  options: Readonly<{ hideProfileDiff: boolean }>,
): Promise<SubmittedReviewReadonly> {
  const [itemRows, checkRows, noteRows] = await Promise.all([
    database
      .select({
        targetItemId: reviewItemAssessments.targetItemId,
        targetType: reviewItemAssessments.targetType,
        perceivedHarakat: reviewItemAssessments.perceivedHarakat,
        state: reviewItemAssessments.state,
        verdict: reviewItemAssessments.verdict,
        truthClass: reviewItemAssessments.truthClass,
        differsFromProfile: reviewItemAssessments.differsFromProfile,
      })
      .from(reviewItemAssessments)
      .where(eq(reviewItemAssessments.reviewId, reviewRow.id)),
    database
      .select({
        checkCode: reviewSessionChecks.checkCode,
        derivedVerdict: reviewSessionChecks.derivedVerdict,
      })
      .from(reviewSessionChecks)
      .where(eq(reviewSessionChecks.reviewId, reviewRow.id)),
    database
      .select({
        id: reviewManualNotes.id,
        timestampMs: reviewManualNotes.timestampMs,
        category: reviewManualNotes.category,
        ruleCode: reviewManualNotes.ruleCode,
        noteText: reviewManualNotes.noteText,
      })
      .from(reviewManualNotes)
      .where(eq(reviewManualNotes.reviewId, reviewRow.id))
      .orderBy(asc(reviewManualNotes.timestampMs)),
  ]);

  return {
    id: reviewRow.id,
    reviewerRole: reviewRow.reviewerRole,
    status: 'submitted',
    submittedAt: (reviewRow.submittedAt ?? reviewRow.createdAt).toISOString(),
    overallNote: reviewRow.overallNote,
    hasVoiceNote: reviewRow.voiceNoteKey !== null,
    reviewDurationSec: reviewRow.reviewDurationSec,
    durationCapped: reviewRow.durationCapped,
    derivationVersion: reviewRow.derivationVersion,
    assessments: itemRows.map((row) => ({
      ...row,
      differsFromProfile: options.hideProfileDiff
        ? null
        : row.differsFromProfile,
    })),
    sessionChecks: checkRows,
    manualNotes: noteRows,
  };
}

/**
 * Loads `/teach/review/[submissionId]`.
 * Guarantees:
 * - Zero class reading profile fields read or returned.
 * - Zero `role = 'reference'` targets read or returned.
 * - Zero expected harakat values read or returned.
 * - Peer reviewer verdicts remain `null` until BOTH reviewers have submitted.
 */
export async function getReviewWorkspaceData(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    nodeEnv?: string;
    registry?: ConsentRegistry;
    samplePercent?: number;
  }>,
): Promise<ReviewWorkspaceData> {
  const authz = await authorizeReviewerForSubmission(database, {
    actorUserId: input.actorUserId,
    submissionId: input.submissionId,
    samplePercent: input.samplePercent,
  });

  if (authz.submission.status !== 'ready_for_review') {
    throw new ValidationError('Submission is not ready for review.');
  }

  const registry = input.registry ?? CONSENT_REGISTRY;
  const nodeEnv = input.nodeEnv ?? process.env.NODE_ENV;
  const termsEntry = getConsentEntry(
    'teacher_pilot_terms',
    undefined,
    registry,
  );
  if (!termsEntry) {
    throw new Error("Missing active registry entry for 'teacher_pilot_terms'.");
  }
  // Explicitly select only anti-anchoring safe fields & filter strictly role = 'assess'
  const [latestTerms, verseRows, rawTargets, ownRows] = await Promise.all([
    getLatestConsentEvent(database, input.actorUserId, 'teacher_pilot_terms'),
    database
      .select({
        verseKey: pilotVerses.verseKey,
        surahName: pilotVerses.surahName,
        ayahRange: pilotVerses.ayahRange,
        arabicTextNormalized: pilotVerses.arabicTextNormalized,
        wordsJson: pilotVerses.wordsJson,
      })
      .from(pilotVerses)
      .where(eq(pilotVerses.id, authz.assignment.pilotVerseId))
      .limit(1),
    database
      .select({
        id: pilotVerseTargets.id,
        targetKey: pilotVerseTargets.targetKey,
        type: pilotVerseTargets.type,
        ruleCode: pilotVerseTargets.ruleCode,
        label: pilotVerseTargets.label,
        wordIndex: pilotVerseTargets.wordIndex,
        targetSurfaceText: pilotVerseTargets.targetSurfaceText,
        textAnchorStart: pilotVerseTargets.textAnchorStart,
        textAnchorEnd: pilotVerseTargets.textAnchorEnd,
        orderIndex: pilotVerseTargets.orderIndex,
      })
      .from(pilotVerseTargets)
      .where(
        and(
          eq(pilotVerseTargets.pilotVerseId, authz.assignment.pilotVerseId),
          eq(pilotVerseTargets.role, 'assess'),
        ),
      )
      .orderBy(asc(pilotVerseTargets.orderIndex)),
    database
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.submissionId, authz.submission.id),
          eq(reviews.reviewerId, input.actorUserId),
        ),
      )
      .limit(1),
  ]);

  const verse = verseRows[0];
  if (!verse) {
    throw new NotFoundError('Pilot verse not found.');
  }
  const ownRow = ownRows[0];

  const targets: ReviewerAssessTarget[] = rawTargets.map((t) => ({
    id: t.id,
    targetKey: t.targetKey,
    type: t.type,
    ruleCode: t.ruleCode ?? '',
    label: t.label,
    wordIndex: t.wordIndex,
    targetSurfaceText: t.targetSurfaceText,
    textAnchorStart: t.textAnchorStart,
    textAnchorEnd: t.textAnchorEnd,
    orderIndex: t.orderIndex,
  }));

  const coverage = computeAssignmentCoverage(
    targets.map((t) => ({
      role: 'assess' as const,
      type: t.type,
      ruleCode: t.ruleCode,
    })),
  );

  let ownSubmittedReview: SubmittedReviewReadonly | null = null;
  let peerSubmittedReview: SubmittedReviewReadonly | null = null;

  if (ownRow?.status === 'submitted') {
    const hideProfileDiff = authz.reviewerRole === 'assessor';
    ownSubmittedReview = await hydrateSubmittedReview(database, ownRow, {
      hideProfileDiff,
    });

    const [peerRow] = await database
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.submissionId, authz.submission.id),
          ne(reviews.reviewerId, input.actorUserId),
          eq(reviews.status, 'submitted'),
        ),
      )
      .limit(1);

    if (peerRow) {
      peerSubmittedReview = await hydrateSubmittedReview(database, peerRow, {
        hideProfileDiff,
      });
    }
  }

  return {
    reviewerRole: authz.reviewerRole,
    hasTeacherTerms: latestTerms?.action === 'granted',
    isDraftBlockedInProduction:
      nodeEnv === 'production' && termsEntry.status === 'draft',
    teacherTermsVersion: termsEntry.version,
    teacherTermsStatus: termsEntry.status,
    submission: {
      id: authz.submission.id,
      assignmentId: authz.assignment.id,
      assignmentTitle: authz.assignment.title,
      classId: authz.classRow.id,
      className: authz.classRow.name,
      mimeType: authz.submission.mimeType,
      durationMs: authz.submission.durationMs,
      createdAt: authz.submission.createdAt.toISOString(),
    },
    verse: {
      verseKey: verse.verseKey,
      surahName: verse.surahName,
      ayahRange: verse.ayahRange,
      arabicTextNormalized: verse.arabicTextNormalized,
      words: verse.wordsJson,
    },
    targets,
    coverage,
    draftVoiceNotePresent:
      ownRow?.status === 'draft' && ownRow.voiceNoteKey !== null,
    ownSubmittedReview,
    peerSubmittedReview,
  };
}

/**
 * Creates a lazy `draft` review row strictly when a voice note is uploaded before Submit.
 * Enqueues any replaced draft voice note key into `storage_deletion_outbox`.
 */
export async function createVoiceNoteDraftUpload(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    mimeType: string;
    nodeEnv?: string;
    registry?: ConsentRegistry;
    samplePercent?: number;
    presignPut?: (
      params: Readonly<{ key: string; contentType: string }>,
    ) => Promise<string>;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<
  Readonly<{
    reviewId: string;
    uploadUrl: string;
    expiresInSec: number;
    mimeType: string;
    voiceNoteKey: string;
  }>
> {
  const authz = await authorizeReviewerForSubmission(database, {
    actorUserId: input.actorUserId,
    submissionId: input.submissionId,
    samplePercent: input.samplePercent,
  });
  await assertTeacherTermsActive(database, input.actorUserId, {
    nodeEnv: input.nodeEnv,
    registry: input.registry,
  });

  if (authz.submission.status !== 'ready_for_review') {
    throw new ValidationError('Submission is not ready for review.');
  }

  const normalizedMime = normalizeMimeType(input.mimeType);
  if (!isAllowedAudioMimeType(normalizedMime)) {
    throw new ValidationError(
      `Unsupported voice note MIME type: ${input.mimeType}`,
    );
  }

  const newKey = generateStorageObjectKey('voice-notes');
  const { reviewId, replacedOutboxRows } = await database.transaction(
    async (tx) => {
      const [existing] = await tx
        .select()
        .from(reviews)
        .where(
          and(
            eq(reviews.submissionId, authz.submission.id),
            eq(reviews.reviewerId, input.actorUserId),
          ),
        )
        .limit(1);

      if (existing?.status === 'submitted') {
        throw new ValidationError('Cannot modify a submitted review.');
      }

      if (existing) {
        const outboxRows = existing.voiceNoteKey
          ? await tx
              .insert(storageDeletionOutbox)
              .values({
                objectKey: existing.voiceNoteKey,
                reason: 'replaced_draft_voice_note',
              })
              .returning()
          : [];

        await tx
          .update(reviews)
          .set({ voiceNoteKey: newKey })
          .where(eq(reviews.id, existing.id));

        return { reviewId: existing.id, replacedOutboxRows: outboxRows };
      }

      const [inserted] = await tx
        .insert(reviews)
        .values({
          submissionId: authz.submission.id,
          reviewerId: input.actorUserId,
          reviewerRole: authz.reviewerRole,
          status: 'draft',
          voiceNoteKey: newKey,
          derivationVersion: DERIVATION_VERSION,
        })
        .returning({ id: reviews.id });

      return { reviewId: inserted.id, replacedOutboxRows: [] };
    },
  );

  if (replacedOutboxRows.length > 0) {
    await processOutboxRows(database, replacedOutboxRows, input.deleteObject);
  }

  const expiresInSec = resolvePresignedPutTtl();
  const presign =
    input.presignPut ??
    ((params) =>
      createPresignedPutUrl({
        key: params.key,
        contentType: params.contentType,
        expiresInSec,
      }));
  const uploadUrl = await presign({
    key: newKey,
    contentType: normalizedMime,
  });

  return {
    reviewId,
    uploadUrl,
    expiresInSec,
    mimeType: normalizedMime,
    voiceNoteKey: newKey,
  };
}

export async function confirmVoiceNoteUpload(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    maxAudioBytes?: number;
    samplePercent?: number;
    headObject?: typeof headAudioObject;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<
  Readonly<{
    confirmed: true;
    sizeBytes: number | null;
    mimeType: string | null;
  }>
> {
  await authorizeReviewerForSubmission(database, {
    actorUserId: input.actorUserId,
    submissionId: input.submissionId,
    samplePercent: input.samplePercent,
  });

  const [draft] = await database
    .select()
    .from(reviews)
    .where(
      and(
        eq(reviews.submissionId, input.submissionId),
        eq(reviews.reviewerId, input.actorUserId),
      ),
    )
    .limit(1);

  if (!draft?.voiceNoteKey) {
    throw new NotFoundError('No draft voice note found.');
  }
  if (draft.status === 'submitted') {
    throw new ValidationError('Review is already submitted.');
  }

  const headFn = input.headObject ?? headAudioObject;
  const deleteFn = input.deleteObject ?? deleteAudioObject;
  const maxBytes = input.maxAudioBytes ?? env.MAX_AUDIO_BYTES;
  const head = await headFn(draft.voiceNoteKey);

  if (!head.exists) {
    throw new ValidationError('Uploaded voice note object was not found.');
  }

  const contentTypeValid =
    head.contentType !== null && isAllowedAudioMimeType(head.contentType);
  const sizeValid =
    head.contentLength !== null && head.contentLength <= maxBytes;

  if (!contentTypeValid || !sizeValid) {
    await deleteFn(draft.voiceNoteKey);
    await database
      .update(reviews)
      .set({ voiceNoteKey: null })
      .where(eq(reviews.id, draft.id));
    throw new ValidationError(
      !sizeValid
        ? `Voice note exceeds ${maxBytes} bytes.`
        : 'Voice note content type is not allowed.',
    );
  }

  return {
    confirmed: true,
    sizeBytes: head.contentLength,
    mimeType: head.contentType ? normalizeMimeType(head.contentType) : null,
  };
}

/**
 * Authorizes presigned GET for a review voice note:
 * - Student uploader: ONLY the class teacher's `submitted` review.
 * - Reviewer: own review (draft or submitted), or peer review ONLY once both submitted.
 */
export async function resolveAuthorizedVoiceNoteKey(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    reviewRole?: 'teacher' | 'assessor';
    samplePercent?: number;
  }>,
): Promise<
  Readonly<{ voiceNoteKey: string; reviewerRole: 'teacher' | 'assessor' }>
> {
  const actor = await requireActiveUser(database, input.actorUserId);

  const [joined] = await database
    .select({
      submissionId: submissions.id,
      studentId: submissions.studentId,
      classId: classes.id,
      teacherId: classes.teacherId,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(classes, eq(classes.id, assignments.classId))
    .where(eq(submissions.id, input.submissionId))
    .limit(1);

  if (!joined) {
    throw new NotFoundError('Submission not found.');
  }

  const reviewRows = await database
    .select()
    .from(reviews)
    .where(eq(reviews.submissionId, joined.submissionId));

  if (actor.role === 'student') {
    if (joined.studentId !== actor.id) {
      throw new AuthorizationError('You cannot access this voice note.');
    }
    const teacherSubmitted = reviewRows.find(
      (r) => r.reviewerRole === 'teacher' && r.status === 'submitted',
    );
    if (!teacherSubmitted?.voiceNoteKey) {
      throw new NotFoundError('No teacher voice note available.');
    }
    return {
      voiceNoteKey: teacherSubmitted.voiceNoteKey,
      reviewerRole: 'teacher',
    };
  }

  // Validate teacher/assessor scope and sampling
  await authorizeReviewerForSubmission(database, {
    actorUserId: actor.id,
    submissionId: joined.submissionId,
    samplePercent: input.samplePercent,
  });

  const own = reviewRows.find((r) => r.reviewerId === actor.id);
  const requestedRole = input.reviewRole;

  if (!requestedRole || requestedRole === actor.role) {
    if (!own?.voiceNoteKey) {
      throw new NotFoundError('No voice note found.');
    }
    return { voiceNoteKey: own.voiceNoteKey, reviewerRole: own.reviewerRole };
  }

  const peer = reviewRows.find(
    (r) => r.reviewerId !== actor.id && r.reviewerRole === requestedRole,
  );
  if (own?.status !== 'submitted' || peer?.status !== 'submitted') {
    throw new AuthorizationError(
      'Peer voice note is unavailable until both reviewers submit.',
    );
  }
  if (!peer.voiceNoteKey) {
    throw new NotFoundError('Peer has no voice note.');
  }
  return { voiceNoteKey: peer.voiceNoteKey, reviewerRole: peer.reviewerRole };
}

/**
 * Atomically submits a review:
 * - Validates payload via Valibot.
 * - Requires active `teacher_pilot_terms` (fail-closed in production on draft).
 * - Copies `target_type` strictly from `pilot_verse_targets.type` (never client).
 * - Rejects any unknown or `role = 'reference'` target IDs.
 * - Defaults untouched `role = 'assess'` targets to `state = 'not_assessed'`.
 * - Loads class reading profile strictly server-side here at Submit.
 * - Caps `reviewDurationSec` at 1800 (`durationCapped = true`).
 */
export async function submitReview(
  database: DbExecutor,
  actorUserId: string,
  rawInput: unknown,
  options?: Readonly<{
    nodeEnv?: string;
    registry?: ConsentRegistry;
    samplePercent?: number;
  }>,
): Promise<
  Readonly<{
    reviewId: string;
    submittedAt: Date;
    reviewDurationSec: number;
    durationCapped: boolean;
    itemCount: number;
    sessionChecks: Readonly<Record<SessionCheckCode, SessionCheckVerdict>>;
  }>
> {
  const parsed = safeParse(SubmitReviewInputSchema, rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.issues[0]?.message ?? 'Invalid review submission payload.',
    );
  }
  const input = parsed.output;

  const authz = await authorizeReviewerForSubmission(database, {
    actorUserId,
    submissionId: input.submissionId,
    samplePercent: options?.samplePercent,
  });
  await assertTeacherTermsActive(database, actorUserId, {
    nodeEnv: options?.nodeEnv,
    registry: options?.registry,
  });

  if (authz.submission.status !== 'ready_for_review') {
    throw new ValidationError('Submission is not ready for review.');
  }

  const { reviewDurationSec, durationCapped } = capReviewDurationSec(
    input.reviewDurationSec,
  );
  const trimmedOverall =
    input.overallNote && input.overallNote.trim().length > 0
      ? input.overallNote.trim()
      : null;

  return database.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(reviews)
      .where(
        and(
          eq(reviews.submissionId, authz.submission.id),
          eq(reviews.reviewerId, actorUserId),
        ),
      )
      .limit(1);

    if (existing?.status === 'submitted') {
      throw new ValidationError('Review has already been submitted.');
    }

    // Profile loaded strictly server-side at Submit only
    const [classProfileRow] = await tx
      .select({
        profileMuttasilHarakat: classes.profileMuttasilHarakat,
        profileMunfasilHarakat: classes.profileMunfasilHarakat,
        profileAridHarakat: classes.profileAridHarakat,
        profileLayyinHarakat: classes.profileLayyinHarakat,
      })
      .from(classes)
      .where(eq(classes.id, authz.classRow.id))
      .limit(1);

    if (!classProfileRow) {
      throw new NotFoundError('Class not found.');
    }

    const assessTargets = await tx
      .select({
        id: pilotVerseTargets.id,
        type: pilotVerseTargets.type,
        ruleCode: pilotVerseTargets.ruleCode,
      })
      .from(pilotVerseTargets)
      .where(
        and(
          eq(pilotVerseTargets.pilotVerseId, authz.assignment.pilotVerseId),
          eq(pilotVerseTargets.role, 'assess'),
        ),
      )
      .orderBy(asc(pilotVerseTargets.orderIndex));

    const validTargetIds = new Set(assessTargets.map((t) => t.id));
    const inputByTargetId = new Map<string, (typeof input.items)[number]>();

    for (const item of input.items) {
      if (!validTargetIds.has(item.targetItemId)) {
        throw new ValidationError(
          `Target '${item.targetItemId}' is not an assess target for this assignment.`,
        );
      }
      if (inputByTargetId.has(item.targetItemId)) {
        throw new ValidationError(
          `Duplicate assessment entry for target '${item.targetItemId}'.`,
        );
      }
      inputByTargetId.set(item.targetItemId, item);
    }

    const derivedItems = assessTargets.map((target) => {
      const ruleCode = target.ruleCode ?? '';
      const entry = inputByTargetId.get(target.id);
      const state: AssessmentState = entry?.state ?? 'not_assessed';
      const perceivedHarakat =
        target.type === 'mad' && state === 'assessed'
          ? (entry?.perceivedHarakat ?? null)
          : null;
      const profileValue =
        target.type === 'mad'
          ? getProfileValueForRule(ruleCode, classProfileRow)
          : null;

      if (
        target.type === 'mad' &&
        state === 'assessed' &&
        perceivedHarakat === null
      ) {
        throw new ValidationError(
          `Assessed mad target '${target.id}' requires perceivedHarakat in 1..7.`,
        );
      }

      const derived = evaluateItem({
        target_type: target.type,
        rule_code: ruleCode,
        state,
        perceived_harakat: perceivedHarakat,
        profile_value: profileValue,
        reviewer_verdict:
          target.type === 'makhraj_sifat' && state === 'assessed'
            ? (entry?.makhrajSifatVerdict ?? 'ok')
            : null,
      });

      return {
        targetItemId: target.id,
        targetType: target.type,
        ruleCode,
        state,
        perceivedHarakat,
        verdict: derived.verdict,
        truthClass: derived.truth_class,
        differsFromProfile: derived.differs_from_profile,
      };
    });

    const sessionChecks = evaluateSessionChecks(
      derivedItems.map((item) => ({
        rule_code: item.ruleCode,
        state: item.state,
        perceived_harakat: item.perceivedHarakat,
      })),
    );

    const submittedAt = new Date();
    let reviewId: string;

    if (existing) {
      await tx
        .update(reviews)
        .set({
          status: 'submitted',
          overallNote: trimmedOverall,
          reviewDurationSec,
          durationCapped,
          profileSnapshotJson: classProfileRow,
          derivationVersion: DERIVATION_VERSION,
          submittedAt,
        })
        .where(eq(reviews.id, existing.id));
      reviewId = existing.id;
    } else {
      const [inserted] = await tx
        .insert(reviews)
        .values({
          submissionId: authz.submission.id,
          reviewerId: actorUserId,
          reviewerRole: authz.reviewerRole,
          status: 'submitted',
          overallNote: trimmedOverall,
          reviewDurationSec,
          durationCapped,
          profileSnapshotJson: classProfileRow,
          derivationVersion: DERIVATION_VERSION,
          submittedAt,
        })
        .returning({ id: reviews.id });
      reviewId = inserted.id;
    }

    if (derivedItems.length > 0) {
      await tx.insert(reviewItemAssessments).values(
        derivedItems.map((item) => ({
          reviewId,
          targetItemId: item.targetItemId,
          targetType: item.targetType,
          perceivedHarakat: item.perceivedHarakat,
          state: item.state,
          verdict: item.verdict,
          truthClass: item.truthClass,
          differsFromProfile: item.differsFromProfile,
        })),
      );
    }

    const sessionEntries = Object.entries(sessionChecks) as [
      SessionCheckCode,
      SessionCheckVerdict,
    ][];
    await tx.insert(reviewSessionChecks).values(
      sessionEntries.map(([checkCode, derivedVerdict]) => ({
        reviewId,
        checkCode,
        derivedVerdict,
      })),
    );

    if (input.manualNotes.length > 0) {
      await tx.insert(reviewManualNotes).values(
        input.manualNotes.map((note) => ({
          reviewId,
          timestampMs: note.timestampMs,
          category: note.category,
          ruleCode: note.ruleCode,
          noteText: note.noteText,
        })),
      );
    }

    return {
      reviewId,
      submittedAt,
      reviewDurationSec,
      durationCapped,
      itemCount: derivedItems.length,
      sessionChecks,
    };
  });
}

export function isReviewerRole(role: UserRole): role is 'teacher' | 'assessor' {
  return role === 'teacher' || role === 'assessor';
}
