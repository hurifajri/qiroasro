import { and, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';

import {
  reviews,
  storageDeletionOutbox,
  submissions,
} from '@/db/phase1-schema';
import type { DbExecutor } from '@/lib/db';
import { deleteAudioObject } from '@/lib/storage';

import { NotFoundError } from './errors';

export type DeleteStorageObjectFn = (objectKey: string) => Promise<void>;

export type OutboxRow = typeof storageDeletionOutbox.$inferSelect;

export type ProcessOutboxSummary = Readonly<{
  attempted: number;
  deletedObjects: number;
  failedObjects: number;
}>;

export type PurgeStorageSummary = ProcessOutboxSummary &
  Readonly<{
    prunedCompletedRows: number;
  }>;

export type PurgeDraftsSummary = Readonly<{
  deletedDraftReviews: number;
  deletedStuckSubmissions: number;
  enqueuedOutboxCount: number;
  deletedObjects: number;
  failedObjects: number;
}>;

/**
 * Attempts object deletion for each pending outbox row, updating attempts,
 * lastError, and deletedAt per row. Safe to retry repeatedly on failure.
 */
export async function processOutboxRows(
  database: DbExecutor,
  rows: readonly OutboxRow[],
  deleteObject: DeleteStorageObjectFn = deleteAudioObject,
  now: Date = new Date(),
): Promise<ProcessOutboxSummary> {
  const outcomes = await Promise.all(
    rows.map(async (row): Promise<'deleted' | 'failed'> => {
      try {
        await deleteObject(row.objectKey);
        await database
          .update(storageDeletionOutbox)
          .set({
            attempts: sql`${storageDeletionOutbox.attempts} + 1`,
            lastError: null,
            deletedAt: now,
          })
          .where(eq(storageDeletionOutbox.id, row.id));
        return 'deleted';
      } catch (error: unknown) {
        const message =
          error instanceof Error
            ? error.message
            : 'Unknown storage delete error';
        await database
          .update(storageDeletionOutbox)
          .set({
            attempts: sql`${storageDeletionOutbox.attempts} + 1`,
            lastError: message.slice(0, 1000),
          })
          .where(eq(storageDeletionOutbox.id, row.id));
        return 'failed';
      }
    }),
  );

  const deletedObjects = outcomes.filter((o) => o === 'deleted').length;
  const failedObjects = outcomes.length - deletedObjects;

  return { attempted: rows.length, deletedObjects, failedObjects };
}

/**
 * FK-safe hard delete: collects audioKey + all review voiceNoteKeys, inserts
 * them into `storage_deletion_outbox`, deletes the submission row (cascading
 * review tables and setting `research_export_items.submission_id` to NULL) in
 * a single transaction, then attempts best-effort object storage deletes.
 */
export async function hardDeleteSubmission(
  database: DbExecutor,
  input: Readonly<{
    submissionId: string;
    reason: string;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<Readonly<{ deleted: true; enqueuedOutboxCount: number }>> {
  const outboxRows = await database.transaction(async (tx) => {
    const [sub] = await tx
      .select({ id: submissions.id, audioKey: submissions.audioKey })
      .from(submissions)
      .where(eq(submissions.id, input.submissionId))
      .limit(1);

    if (!sub) {
      throw new NotFoundError('Submission not found.');
    }

    const voiceRows = await tx
      .select({ voiceNoteKey: reviews.voiceNoteKey })
      .from(reviews)
      .where(eq(reviews.submissionId, sub.id));

    const keys = [
      sub.audioKey,
      ...voiceRows
        .map((row) => row.voiceNoteKey)
        .filter((key): key is string => key !== null),
    ];

    const inserted = await tx
      .insert(storageDeletionOutbox)
      .values(keys.map((objectKey) => ({ objectKey, reason: input.reason })))
      .returning();

    await tx.delete(submissions).where(eq(submissions.id, sub.id));
    return inserted;
  });

  await processOutboxRows(database, outboxRows, input.deleteObject);
  return { deleted: true, enqueuedOutboxCount: outboxRows.length };
}

export async function purgeStorageOutbox(
  database: DbExecutor,
  options?: Readonly<{
    deleteObject?: DeleteStorageObjectFn;
    retentionDays?: number;
    now?: Date;
  }>,
): Promise<PurgeStorageSummary> {
  const now = options?.now ?? new Date();
  const retentionDays = options?.retentionDays ?? 90;
  const pendingRows = await database
    .select()
    .from(storageDeletionOutbox)
    .where(isNull(storageDeletionOutbox.deletedAt));

  const processSummary = await processOutboxRows(
    database,
    pendingRows,
    options?.deleteObject,
    now,
  );

  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  const pruned = await database
    .delete(storageDeletionOutbox)
    .where(
      and(
        isNotNull(storageDeletionOutbox.deletedAt),
        lt(storageDeletionOutbox.deletedAt, cutoff),
      ),
    )
    .returning({ id: storageDeletionOutbox.id });

  return {
    ...processSummary,
    prunedCompletedRows: pruned.length,
  };
}

export async function purgeExpiredDraftsAndUploads(
  database: DbExecutor,
  options?: Readonly<{
    deleteObject?: DeleteStorageObjectFn;
    draftMaxAgeDays?: number;
    uploadMaxAgeMinutes?: number;
    now?: Date;
  }>,
): Promise<PurgeDraftsSummary> {
  const now = options?.now ?? new Date();
  const draftMaxAgeDays = options?.draftMaxAgeDays ?? 7;
  const uploadMaxAgeMinutes = options?.uploadMaxAgeMinutes ?? 60;
  const draftCutoff = new Date(now.getTime() - draftMaxAgeDays * 86_400_000);
  const uploadCutoff = new Date(now.getTime() - uploadMaxAgeMinutes * 60_000);

  const txResult = await database.transaction(async (tx) => {
    const expiredDrafts = await tx
      .select({ id: reviews.id, voiceNoteKey: reviews.voiceNoteKey })
      .from(reviews)
      .where(
        and(eq(reviews.status, 'draft'), lt(reviews.createdAt, draftCutoff)),
      );

    const draftKeys = expiredDrafts
      .map((row) => row.voiceNoteKey)
      .filter((key): key is string => key !== null);

    const stuckUploads = await tx
      .select({ id: submissions.id, audioKey: submissions.audioKey })
      .from(submissions)
      .where(
        and(
          eq(submissions.status, 'uploading'),
          lt(submissions.createdAt, uploadCutoff),
        ),
      );

    const stuckIds = stuckUploads.map((row) => row.id);
    const stuckVoiceRows =
      stuckIds.length > 0
        ? await tx
            .select({ voiceNoteKey: reviews.voiceNoteKey })
            .from(reviews)
            .where(inArray(reviews.submissionId, stuckIds))
        : [];

    const uploadKeys = [
      ...stuckUploads.map((row) => row.audioKey),
      ...stuckVoiceRows
        .map((row) => row.voiceNoteKey)
        .filter((key): key is string => key !== null),
    ];

    const outboxValues = [
      ...draftKeys.map((objectKey) => ({
        objectKey,
        reason: 'expired_draft_review',
      })),
      ...uploadKeys.map((objectKey) => ({
        objectKey,
        reason: 'stuck_uploading_submission',
      })),
    ];

    const insertedOutbox =
      outboxValues.length > 0
        ? await tx
            .insert(storageDeletionOutbox)
            .values(outboxValues)
            .returning()
        : [];

    if (expiredDrafts.length > 0) {
      await tx.delete(reviews).where(
        inArray(
          reviews.id,
          expiredDrafts.map((row) => row.id),
        ),
      );
    }

    if (stuckIds.length > 0) {
      await tx.delete(submissions).where(inArray(submissions.id, stuckIds));
    }

    return {
      deletedDraftReviews: expiredDrafts.length,
      deletedStuckSubmissions: stuckIds.length,
      outboxRows: insertedOutbox,
    };
  });

  const processSummary = await processOutboxRows(
    database,
    txResult.outboxRows,
    options?.deleteObject,
    now,
  );

  return {
    deletedDraftReviews: txResult.deletedDraftReviews,
    deletedStuckSubmissions: txResult.deletedStuckSubmissions,
    enqueuedOutboxCount: txResult.outboxRows.length,
    deletedObjects: processSummary.deletedObjects,
    failedObjects: processSummary.failedObjects,
  };
}
