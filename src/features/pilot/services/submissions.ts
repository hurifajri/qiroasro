import { eq } from 'drizzle-orm';

import { assignments, classes, submissions } from '@/db/phase1-schema';
import { env } from '@/env';
import type { ConsentRegistry } from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';
import {
  createPresignedPutUrl,
  deleteAudioObject,
  generateStorageObjectKey,
  headAudioObject,
  type HeadAudioObjectResult,
  isAllowedAudioMimeType,
  normalizeMimeType,
} from '@/lib/storage';

import {
  assertClassAssessor,
  assertClassMember,
  assertClassTeacher,
  requireActiveUser,
} from './auth-guards';
import { type DeleteStorageObjectFn, hardDeleteSubmission } from './cleanup';
import { assertActiveTier1Consent } from './consents';
import { AuthorizationError, NotFoundError, ValidationError } from './errors';

export type PresignPutFn = (
  params: Readonly<{ key: string; contentType: string }>,
) => Promise<string>;
export type HeadStorageObjectFn = (
  key: string,
) => Promise<HeadAudioObjectResult>;

export type ConfirmUploadResult =
  | Readonly<{ ok: true; submission: typeof submissions.$inferSelect }>
  | Readonly<{ ok: false; error: string }>;

export async function createSubmission(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    assignmentId: string;
    mimeType: string;
    durationMs?: number | null;
    nodeEnv?: string;
    registry?: ConsentRegistry;
    presignPut?: PresignPutFn;
  }>,
): Promise<
  Readonly<{ submission: typeof submissions.$inferSelect; uploadUrl: string }>
> {
  const [assignment] = await database
    .select({ id: assignments.id, classId: assignments.classId })
    .from(assignments)
    .where(eq(assignments.id, input.assignmentId))
    .limit(1);

  if (!assignment) {
    throw new NotFoundError('Assignment not found.');
  }

  await assertClassMember(database, input.actorUserId, assignment.classId);

  const consentSummary = await assertActiveTier1Consent(
    database,
    input.actorUserId,
    { nodeEnv: input.nodeEnv, registry: input.registry },
  );

  if (!isAllowedAudioMimeType(input.mimeType)) {
    throw new ValidationError(`Unsupported audio MIME type: ${input.mimeType}`);
  }
  const normalizedMime = normalizeMimeType(input.mimeType);
  const audioKey = generateStorageObjectKey('submissions');

  const presign = input.presignPut ?? createPresignedPutUrl;
  const uploadUrl = await presign({
    key: audioKey,
    contentType: normalizedMime,
  });

  const [created] = await database
    .insert(submissions)
    .values({
      assignmentId: assignment.id,
      studentId: input.actorUserId,
      audioKey,
      mimeType: normalizedMime,
      durationMs: input.durationMs ?? null,
      consentVersion: consentSummary.tier1Version,
      tier2OptedInSnapshot: consentSummary.tier2OptedInSnapshot,
      status: 'uploading',
    })
    .returning();

  return { submission: created, uploadUrl };
}

async function failUploadAndCleanup(
  database: DbExecutor,
  submissionId: string,
  audioKey: string,
  error: string,
  deleteObject: DeleteStorageObjectFn,
): Promise<ConfirmUploadResult> {
  try {
    await deleteObject(audioKey);
  } catch {
    // Best-effort cleanup for invalid uploaded object; status is still marked failed.
  }

  await database
    .update(submissions)
    .set({ status: 'failed' })
    .where(eq(submissions.id, submissionId));

  return { ok: false, error };
}

export async function confirmUpload(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    maxAudioBytes?: number;
    headObject?: HeadStorageObjectFn;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<ConfirmUploadResult> {
  const actor = await requireActiveUser(database, input.actorUserId);
  const [sub] = await database
    .select()
    .from(submissions)
    .where(eq(submissions.id, input.submissionId))
    .limit(1);

  if (!sub) {
    throw new NotFoundError('Submission not found.');
  }
  if (sub.studentId !== actor.id) {
    throw new AuthorizationError('You do not own this submission.');
  }
  if (sub.status !== 'uploading') {
    throw new ValidationError(
      `Submission cannot be confirmed in status '${sub.status}'.`,
    );
  }

  const headFn = input.headObject ?? headAudioObject;
  const deleteFn = input.deleteObject ?? deleteAudioObject;
  const maxBytes = input.maxAudioBytes ?? env.MAX_AUDIO_BYTES;
  const metadata = await headFn(sub.audioKey);

  if (!metadata.exists) {
    return failUploadAndCleanup(
      database,
      sub.id,
      sub.audioKey,
      'Uploaded object was not found in storage.',
      deleteFn,
    );
  }

  if (
    metadata.contentLength === null ||
    metadata.contentLength <= 0 ||
    metadata.contentLength > maxBytes
  ) {
    return failUploadAndCleanup(
      database,
      sub.id,
      sub.audioKey,
      `Audio size violates allowed limit (1..${maxBytes} bytes).`,
      deleteFn,
    );
  }

  const actualMime = metadata.contentType
    ? normalizeMimeType(metadata.contentType)
    : '';
  if (!isAllowedAudioMimeType(actualMime) || actualMime !== sub.mimeType) {
    return failUploadAndCleanup(
      database,
      sub.id,
      sub.audioKey,
      `Uploaded Content-Type '${metadata.contentType ?? 'missing'}' does not match '${sub.mimeType}'.`,
      deleteFn,
    );
  }

  const [updated] = await database
    .update(submissions)
    .set({
      sizeBytes: metadata.contentLength,
      uploadConfirmedAt: new Date(),
      status: 'ready_for_review',
    })
    .where(eq(submissions.id, sub.id))
    .returning();

  return { ok: true, submission: updated };
}

export async function getSubmissionForActor(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
  }>,
): Promise<
  Readonly<{
    id: string;
    assignmentId: string;
    classId: string;
    status: typeof submissions.$inferSelect.status;
    mimeType: string;
    audioKey: string;
    durationMs: number | null;
  }>
> {
  const actor = await requireActiveUser(database, input.actorUserId);
  const [row] = await database
    .select({
      id: submissions.id,
      assignmentId: submissions.assignmentId,
      studentId: submissions.studentId,
      classId: assignments.classId,
      teacherId: classes.teacherId,
      status: submissions.status,
      mimeType: submissions.mimeType,
      audioKey: submissions.audioKey,
      durationMs: submissions.durationMs,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(classes, eq(classes.id, assignments.classId))
    .where(eq(submissions.id, input.submissionId))
    .limit(1);

  if (!row) {
    throw new NotFoundError('Submission not found.');
  }

  if (actor.role === 'student') {
    if (row.studentId !== actor.id) {
      throw new AuthorizationError(
        'You cannot access another student submission.',
      );
    }
  } else if (actor.role === 'teacher') {
    await assertClassTeacher(database, actor.id, row.classId);
  } else {
    await assertClassAssessor(database, actor.id, row.classId);
    if (row.status !== 'ready_for_review') {
      throw new AuthorizationError('Submission is not ready for assessment.');
    }
  }

  return {
    id: row.id,
    assignmentId: row.assignmentId,
    classId: row.classId,
    status: row.status,
    mimeType: row.mimeType,
    audioKey: row.audioKey,
    durationMs: row.durationMs,
  };
}

export async function deleteOwnSubmission(
  database: DbExecutor,
  input: Readonly<{
    actorUserId: string;
    submissionId: string;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<Readonly<{ deleted: true; enqueuedOutboxCount: number }>> {
  const actor = await requireActiveUser(database, input.actorUserId);
  const [sub] = await database
    .select({ id: submissions.id, studentId: submissions.studentId })
    .from(submissions)
    .where(eq(submissions.id, input.submissionId))
    .limit(1);

  if (!sub) {
    throw new NotFoundError('Submission not found.');
  }
  if (sub.studentId !== actor.id) {
    throw new AuthorizationError(
      'You cannot delete another student submission.',
    );
  }

  return hardDeleteSubmission(database, {
    submissionId: sub.id,
    reason: 'student_delete',
    deleteObject: input.deleteObject,
  });
}
