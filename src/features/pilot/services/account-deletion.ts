import { randomUUID } from 'node:crypto';

import { and, eq, inArray, isNotNull, lte, or } from 'drizzle-orm';

import { account, session, user, verification } from '@/db/auth-schema';
import {
  classes,
  classMembers,
  consents,
  madLabSessions,
  reviews,
  storageDeletionOutbox,
  submissions,
} from '@/db/phase1-schema';
import { userFollows, userProfiles } from '@/db/user-schema';
import { env } from '@/env';
import type { DbExecutor } from '@/lib/db';

import { type DeleteStorageObjectFn, processOutboxRows } from './cleanup';
import { NotFoundError } from './errors';

export type DeleteAccountSummary = Readonly<{
  tombstonedEmail: string;
  deletedSubmissions: number;
  enqueuedOutboxCount: number;
}>;

export type PurgeExpiredConsentsSummary = Readonly<{
  hardDeletedUsers: number;
  scrubbedRetainedReviewerConsents: number;
}>;

/**
 * Deletes PII for a user account and tombstones the `user` row while retaining
 * append-only `consents` rows for `CONSENT_EVIDENCE_RETENTION_DAYS`.
 * Also deletes `user_profiles` and `user_follows` because tombstoning does not
 * trigger `ON DELETE CASCADE` on `user.id`.
 */
export async function deleteUserAccount(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    deleteObject?: DeleteStorageObjectFn;
    now?: Date;
  }>,
): Promise<DeleteAccountSummary> {
  const now = input.now ?? new Date();
  const tombstoneId = randomUUID();
  const tombstoneEmail = `deleted-${tombstoneId}@invalid.local`;
  const tombstoneName = `Deleted User ${tombstoneId.slice(0, 8)}`;

  const txResult = await database.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: user.id,
        email: user.email,
        role: user.role,
        deletedAt: user.deletedAt,
      })
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1);

    if (existing?.deletedAt !== null) {
      throw new NotFoundError('Active user account not found.');
    }

    let deletedSubmissions = 0;
    let outboxRows: (typeof storageDeletionOutbox.$inferSelect)[] = [];

    if (existing.role === 'student') {
      const studentSubs = await tx
        .select({ id: submissions.id, audioKey: submissions.audioKey })
        .from(submissions)
        .where(eq(submissions.studentId, existing.id));

      if (studentSubs.length > 0) {
        const subIds = studentSubs.map((row) => row.id);
        const voiceRows = await tx
          .select({ voiceNoteKey: reviews.voiceNoteKey })
          .from(reviews)
          .where(inArray(reviews.submissionId, subIds));

        const keys = [
          ...studentSubs.map((row) => row.audioKey),
          ...voiceRows
            .map((row) => row.voiceNoteKey)
            .filter((key): key is string => key !== null),
        ];

        outboxRows =
          keys.length > 0
            ? await tx
                .insert(storageDeletionOutbox)
                .values(
                  keys.map((objectKey) => ({
                    objectKey,
                    reason: 'account_deletion',
                  })),
                )
                .returning()
            : [];

        await tx
          .delete(submissions)
          .where(eq(submissions.studentId, existing.id));
        deletedSubmissions = studentSubs.length;
      }

      await tx
        .delete(classMembers)
        .where(eq(classMembers.studentId, existing.id));
    }

    const labRows = await tx
      .select({ audioKey: madLabSessions.audioKey })
      .from(madLabSessions)
      .where(eq(madLabSessions.userId, existing.id));
    const labKeys = labRows
      .map((row) => row.audioKey)
      .filter((key): key is string => key !== null);
    if (labKeys.length > 0) {
      const insertedLabOutbox = await tx
        .insert(storageDeletionOutbox)
        .values(
          labKeys.map((objectKey) => ({
            objectKey,
            reason: 'account_deletion',
          })),
        )
        .returning();
      outboxRows = [...outboxRows, ...insertedLabOutbox];
    }
    await tx
      .delete(madLabSessions)
      .where(eq(madLabSessions.userId, existing.id));

    await tx.delete(session).where(eq(session.userId, existing.id));
    await tx.delete(account).where(eq(account.userId, existing.id));
    await tx
      .delete(verification)
      .where(
        or(
          eq(verification.identifier, existing.email),
          eq(verification.identifier, existing.id),
        ),
      );
    await tx
      .delete(userFollows)
      .where(
        or(
          eq(userFollows.followerId, existing.id),
          eq(userFollows.followingId, existing.id),
        ),
      );
    await tx.delete(userProfiles).where(eq(userProfiles.id, existing.id));

    await tx
      .update(user)
      .set({
        name: tombstoneName,
        email: tombstoneEmail,
        emailVerified: false,
        image: null,
        deletedAt: now,
      })
      .where(eq(user.id, existing.id));

    return { deletedSubmissions, outboxRows };
  });

  if (txResult.outboxRows.length > 0) {
    await processOutboxRows(
      database,
      txResult.outboxRows,
      input.deleteObject,
      now,
    );
  }

  return {
    tombstonedEmail: tombstoneEmail,
    deletedSubmissions: txResult.deletedSubmissions,
    enqueuedOutboxCount: txResult.outboxRows.length,
  };
}

/**
 * Purges tombstoned users and their `consents` rows once
 * `CONSENT_EVIDENCE_RETENTION_DAYS` (default 730) has elapsed.
 * For teachers/assessors still referenced by retained classes/reviews
 * (`ON DELETE RESTRICT`), removes expired `consents` rows while preserving the
 * anonymized tombstone row for FK integrity.
 */
export async function purgeExpiredTombstonedUsers(
  database: DbExecutor,
  options?: Readonly<{
    retentionDays?: number;
    now?: Date;
  }>,
): Promise<PurgeExpiredConsentsSummary> {
  const now = options?.now ?? new Date();
  const retentionDays =
    options?.retentionDays ?? env.CONSENT_EVIDENCE_RETENTION_DAYS;
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);

  const expiredUsers = await database
    .select({ id: user.id })
    .from(user)
    .where(and(isNotNull(user.deletedAt), lte(user.deletedAt, cutoff)));

  if (expiredUsers.length === 0) {
    return { hardDeletedUsers: 0, scrubbedRetainedReviewerConsents: 0 };
  }

  const expiredIds = expiredUsers.map((row) => row.id);
  const [ownedClasses, authoredReviews] = await Promise.all([
    database
      .select({ teacherId: classes.teacherId })
      .from(classes)
      .where(inArray(classes.teacherId, expiredIds)),
    database
      .select({ reviewerId: reviews.reviewerId })
      .from(reviews)
      .where(inArray(reviews.reviewerId, expiredIds)),
  ]);

  const retainedIdSet = new Set<string>([
    ...ownedClasses.map((row) => row.teacherId),
    ...authoredReviews.map((row) => row.reviewerId),
  ]);

  const retainedReviewerIds = expiredIds.filter((id) => retainedIdSet.has(id));
  const deletableUserIds = expiredIds.filter((id) => !retainedIdSet.has(id));

  let scrubbedRetainedReviewerConsents = 0;
  if (retainedReviewerIds.length > 0) {
    const deletedConsents = await database
      .delete(consents)
      .where(inArray(consents.userId, retainedReviewerIds))
      .returning({ id: consents.id });
    scrubbedRetainedReviewerConsents = deletedConsents.length;
  }

  let hardDeletedUsers = 0;
  if (deletableUserIds.length > 0) {
    const deletedUsers = await database
      .delete(user)
      .where(inArray(user.id, deletableUserIds))
      .returning({ id: user.id });
    hardDeletedUsers = deletedUsers.length;
  }

  return { hardDeletedUsers, scrubbedRetainedReviewerConsents };
}
