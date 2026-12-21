import { createHash } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import { user, type UserRole } from '@/db/auth-schema';
import { classAssessors, classes, classMembers } from '@/db/phase1-schema';
import { env } from '@/env';
import type { DbExecutor } from '@/lib/db';

import { AuthenticationError, AuthorizationError } from './errors';

export type ActiveUser = Readonly<{
  id: string;
  role: UserRole;
}>;

/** Always queries live DB `user` row (never relies on Better Auth cookie cache). */
export async function requireActiveUser(
  database: DbExecutor,
  userId: string | null | undefined,
): Promise<ActiveUser> {
  if (!userId) {
    throw new AuthenticationError();
  }

  const [row] = await database
    .select({
      id: user.id,
      role: user.role,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (row?.deletedAt !== null) {
    throw new AuthenticationError('Account is inactive or deleted.');
  }

  return { id: row.id, role: row.role };
}

export async function requireRole(
  database: DbExecutor,
  userId: string | null | undefined,
  allowedRoles: readonly UserRole[],
): Promise<ActiveUser> {
  const activeUser = await requireActiveUser(database, userId);
  if (!allowedRoles.includes(activeUser.role)) {
    throw new AuthorizationError(
      `Role '${activeUser.role}' is not permitted for this action.`,
    );
  }
  return activeUser;
}

export async function assertClassTeacher(
  database: DbExecutor,
  userId: string | null | undefined,
  classId: string,
): Promise<ActiveUser> {
  const teacher = await requireRole(database, userId, ['teacher']);
  const [cls] = await database
    .select({ id: classes.id, teacherId: classes.teacherId })
    .from(classes)
    .where(eq(classes.id, classId))
    .limit(1);

  if (cls?.teacherId !== teacher.id) {
    throw new AuthorizationError('You do not own this class.');
  }

  return teacher;
}

export async function assertClassAssessor(
  database: DbExecutor,
  userId: string | null | undefined,
  classId: string,
): Promise<ActiveUser> {
  const assessor = await requireRole(database, userId, ['assessor']);
  const [assignment] = await database
    .select({ classId: classAssessors.classId })
    .from(classAssessors)
    .where(
      and(
        eq(classAssessors.classId, classId),
        eq(classAssessors.assessorId, assessor.id),
      ),
    )
    .limit(1);

  if (!assignment) {
    throw new AuthorizationError('You are not assigned to assess this class.');
  }

  return assessor;
}

export async function assertClassMember(
  database: DbExecutor,
  userId: string | null | undefined,
  classId: string,
): Promise<ActiveUser> {
  const student = await requireRole(database, userId, ['student']);
  const [membership] = await database
    .select({ classId: classMembers.classId })
    .from(classMembers)
    .where(
      and(
        eq(classMembers.classId, classId),
        eq(classMembers.studentId, student.id),
      ),
    )
    .limit(1);

  if (!membership) {
    throw new AuthorizationError('You are not enrolled in this class.');
  }

  return student;
}

export function isPilotAdminEmail(
  email: string | null | undefined,
  adminEmailsCsv: string | undefined = env.PILOT_ADMIN_EMAILS,
): boolean {
  if (!email || !adminEmailsCsv) return false;
  const normalizedTarget = email.trim().toLowerCase();
  if (!normalizedTarget) return false;

  const allowlist = adminEmailsCsv
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  return allowlist.includes(normalizedTarget);
}

/** Fail-closed admin guard backed by live DB `user` row and `PILOT_ADMIN_EMAILS` allowlist. */
export async function requirePilotAdmin(
  database: DbExecutor,
  userId: string | null | undefined,
  adminEmailsCsv: string | undefined = env.PILOT_ADMIN_EMAILS,
): Promise<ActiveUser & Readonly<{ email: string }>> {
  if (!userId) {
    throw new AuthenticationError();
  }

  const [row] = await database
    .select({
      id: user.id,
      role: user.role,
      email: user.email,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1);

  if (row?.deletedAt !== null) {
    throw new AuthenticationError('Account is inactive or deleted.');
  }

  if (!isPilotAdminEmail(row.email, adminEmailsCsv)) {
    throw new AuthorizationError(
      'Admin access required for Tier-2 export operations.',
    );
  }

  return { id: row.id, role: row.role, email: row.email };
}

/**
 * Deterministic assessor sampling rule (§7):
 * `parseInt(sha256(submissionId).slice(0, 8), 16) % 100 < ASSESSOR_SAMPLE_PERCENT`.
 */
export function isSubmissionSampledForAssessor(
  submissionId: string,
  samplePercent: number = env.ASSESSOR_SAMPLE_PERCENT,
): boolean {
  if (
    !Number.isInteger(samplePercent) ||
    samplePercent < 0 ||
    samplePercent > 100
  ) {
    throw new RangeError(
      `ASSESSOR_SAMPLE_PERCENT must be an integer in 0..100, got ${samplePercent}`,
    );
  }
  const digestHex = createHash('sha256').update(submissionId).digest('hex');
  const bucket = Number.parseInt(digestHex.slice(0, 8), 16) % 100;
  return bucket < samplePercent;
}
