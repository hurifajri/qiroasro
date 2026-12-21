import { randomBytes } from 'node:crypto';

import { and, asc, eq, inArray } from 'drizzle-orm';
import { safeParse } from 'valibot';

import {
  assignments,
  classAssessors,
  classes,
  classMembers,
  reviews,
  submissions,
} from '@/db/phase1-schema';
import type { DbExecutor } from '@/lib/db';

import {
  type ClassReadingProfile,
  ClassReadingProfileSchema,
} from '../schemas/class-profile';
import {
  assertClassAssessor,
  assertClassTeacher,
  isSubmissionSampledForAssessor,
  requireRole,
} from './auth-guards';
import { NotFoundError, ValidationError } from './errors';

const EMPTY_PROFILE: ClassReadingProfile = {
  profileMuttasilHarakat: null,
  profileMunfasilHarakat: null,
  profileAridHarakat: null,
  profileLayyinHarakat: null,
};

function parseClassReadingProfile(input: unknown): ClassReadingProfile {
  const parsed = safeParse(ClassReadingProfileSchema, input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.issues[0]?.message ?? 'Invalid class reading profile.',
    );
  }
  return parsed.output;
}

function generateInviteCode(): string {
  return randomBytes(6).toString('hex').toUpperCase();
}

export async function createClass(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    name: string;
    inviteCode?: string;
    profile?: ClassReadingProfile;
  }>,
): Promise<typeof classes.$inferSelect> {
  const teacher = await requireRole(database, input.actorUserId, ['teacher']);
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new ValidationError('Class name cannot be empty.');
  }

  const profile = parseClassReadingProfile(input.profile ?? EMPTY_PROFILE);
  const [created] = await database
    .insert(classes)
    .values({
      teacherId: teacher.id,
      name: trimmedName,
      inviteCode: input.inviteCode ?? generateInviteCode(),
      profileMuttasilHarakat: profile.profileMuttasilHarakat,
      profileMunfasilHarakat: profile.profileMunfasilHarakat,
      profileAridHarakat: profile.profileAridHarakat,
      profileLayyinHarakat: profile.profileLayyinHarakat,
    })
    .returning();

  return created;
}

export async function updateClassReadingProfile(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    classId: string;
    profile: ClassReadingProfile;
  }>,
): Promise<ClassReadingProfile> {
  await assertClassTeacher(database, input.actorUserId, input.classId);
  const validated = parseClassReadingProfile(input.profile);

  await database
    .update(classes)
    .set({
      profileMuttasilHarakat: validated.profileMuttasilHarakat,
      profileMunfasilHarakat: validated.profileMunfasilHarakat,
      profileAridHarakat: validated.profileAridHarakat,
      profileLayyinHarakat: validated.profileLayyinHarakat,
    })
    .where(eq(classes.id, input.classId));

  return validated;
}

/** Teacher-owner-only screen query. Assessors, other teachers, and students are rejected. */
export async function getClassReadingProfile(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    classId: string;
  }>,
): Promise<ClassReadingProfile> {
  await assertClassTeacher(database, input.actorUserId, input.classId);

  const [row] = await database
    .select({
      profileMuttasilHarakat: classes.profileMuttasilHarakat,
      profileMunfasilHarakat: classes.profileMunfasilHarakat,
      profileAridHarakat: classes.profileAridHarakat,
      profileLayyinHarakat: classes.profileLayyinHarakat,
    })
    .from(classes)
    .where(eq(classes.id, input.classId))
    .limit(1);

  if (!row) {
    throw new NotFoundError('Class not found.');
  }

  return parseClassReadingProfile(row);
}

export async function getClassForTeacher(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    classId: string;
  }>,
): Promise<Readonly<{ id: string; name: string; inviteCode: string }>> {
  await assertClassTeacher(database, input.actorUserId, input.classId);

  const [row] = await database
    .select({
      id: classes.id,
      name: classes.name,
      inviteCode: classes.inviteCode,
    })
    .from(classes)
    .where(eq(classes.id, input.classId))
    .limit(1);

  if (!row) {
    throw new NotFoundError('Class not found.');
  }

  return row;
}

export async function joinClassByInviteCode(
  database: DbExecutor,
  input: Readonly<{ actorUserId: string; inviteCode: string }>,
): Promise<Readonly<{ classId: string; name: string }>> {
  const student = await requireRole(database, input.actorUserId, ['student']);
  const code = input.inviteCode.trim().toUpperCase();
  if (!code) {
    throw new ValidationError('Invite code is required.');
  }

  const [cls] = await database
    .select({ id: classes.id, name: classes.name })
    .from(classes)
    .where(eq(classes.inviteCode, code))
    .limit(1);

  if (!cls) {
    throw new NotFoundError('Invalid invite code.');
  }

  await database
    .insert(classMembers)
    .values({ classId: cls.id, studentId: student.id })
    .onConflictDoNothing();

  return { classId: cls.id, name: cls.name };
}

export type AssessorQueueItem = Readonly<{
  submissionId: string;
  assignmentId: string;
  classId: string;
  pilotVerseId: string;
  mimeType: string;
  durationMs: number | null;
  createdAt: Date;
}>;

/**
 * Lists deterministic assessor sample queue without ANY class reading profile fields
 * (Anti-Anchoring rule §5).
 */
export async function listAssessorSubmissionQueue(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    classId?: string;
    samplePercent?: number;
  }>,
): Promise<readonly AssessorQueueItem[]> {
  const assessor = await requireRole(database, input.actorUserId, ['assessor']);

  let targetClassIds: string[];
  if (input.classId) {
    await assertClassAssessor(database, assessor.id, input.classId);
    targetClassIds = [input.classId];
  } else {
    const memberships = await database
      .select({ classId: classAssessors.classId })
      .from(classAssessors)
      .where(eq(classAssessors.assessorId, assessor.id));
    targetClassIds = memberships.map((row) => row.classId);
  }

  if (targetClassIds.length === 0) {
    return [];
  }

  const candidateRows = await database
    .select({
      submissionId: submissions.id,
      assignmentId: submissions.assignmentId,
      classId: assignments.classId,
      pilotVerseId: assignments.pilotVerseId,
      mimeType: submissions.mimeType,
      durationMs: submissions.durationMs,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .where(
      and(
        inArray(assignments.classId, targetClassIds),
        eq(submissions.status, 'ready_for_review'),
      ),
    )
    .orderBy(asc(submissions.createdAt));

  const sampled = candidateRows.filter((row) =>
    isSubmissionSampledForAssessor(row.submissionId, input.samplePercent),
  );
  if (sampled.length === 0) {
    return [];
  }

  const submittedReviews = await database
    .select({ submissionId: reviews.submissionId })
    .from(reviews)
    .where(
      and(
        eq(reviews.reviewerId, assessor.id),
        eq(reviews.status, 'submitted'),
        inArray(
          reviews.submissionId,
          sampled.map((row) => row.submissionId),
        ),
      ),
    );
  const completedIds = new Set(submittedReviews.map((r) => r.submissionId));

  return sampled.filter((row) => !completedIds.has(row.submissionId));
}
