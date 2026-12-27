import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  madLabFeedback,
  madLabSessions,
  pilotVerses,
  pilotVerseTargets,
  storageDeletionOutbox,
} from '@/db/phase1-schema';
import { env } from '@/env';
import { requireRole } from '@/features/pilot/services/auth-guards';
import {
  type DeleteStorageObjectFn,
  processOutboxRows,
} from '@/features/pilot/services/cleanup';
import {
  AuthorizationError,
  NotFoundError,
  ValidationError,
} from '@/features/pilot/services/errors';
import type { DbExecutor } from '@/lib/db';
import {
  createPresignedGetUrl,
  deleteAudioObject,
  generateStorageObjectKey,
  putAudioObjectBytes,
} from '@/lib/storage';
import { RULE_CODES, type RuleCode } from '@/lib/tajwid-rules';

import { getGhunnahTargetsForVerse } from '../lib/ghunnah-catalog';
import type {
  MadLabAnalysisPayload,
  MadLabFeedbackRecord,
  MadLabMode,
  MadLabSessionDetail,
  MadLabSessionSummary,
  MadLabVerseData,
  MadLabWorkspaceData,
} from '../types';

const RULE_CODE_SET: ReadonlySet<string> = new Set(RULE_CODES);

function resolveMadApiUrl(): string {
  if (env.MAD_API_URL) {
    let url = env.MAD_API_URL;
    while (url.endsWith('/')) {
      url = url.slice(0, -1);
    }
    return url;
  }
  if (process.env.NODE_ENV !== 'production') {
    return 'http://127.0.0.1:8000';
  }
  throw new Error('MAD_API_URL is not configured in production.');
}

function assertValidWavHeader(wavBytes: Uint8Array): void {
  if (wavBytes.byteLength <= 44) {
    throw new ValidationError('Audio WAV payload is empty or truncated.');
  }
  if (wavBytes.byteLength > env.MAX_AUDIO_BYTES) {
    throw new ValidationError(
      `Audio exceeds maximum size (${env.MAX_AUDIO_BYTES} bytes).`,
    );
  }
  const riff = String.fromCharCode(
    wavBytes[0] ?? 0,
    wavBytes[1] ?? 0,
    wavBytes[2] ?? 0,
    wavBytes[3] ?? 0,
  );
  const wave = String.fromCharCode(
    wavBytes[8] ?? 0,
    wavBytes[9] ?? 0,
    wavBytes[10] ?? 0,
    wavBytes[11] ?? 0,
  );
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new ValidationError('Only PCM RIFF/WAVE audio files are accepted.');
  }
}

function countZones(analysis: MadLabAnalysisPayload): Readonly<{
  scoredCount: number;
  greenCount: number;
  yellowCount: number;
  redCount: number;
}> {
  let scoredCount = 0;
  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  for (const target of analysis.targets) {
    if (!target.scored) continue;
    scoredCount += 1;
    if (target.zone === 'green') greenCount += 1;
    if (target.zone === 'yellow') yellowCount += 1;
    if (target.zone === 'red') redCount += 1;
  }
  return { scoredCount, greenCount, yellowCount, redCount };
}

function mapFeedbackRow(
  row: typeof madLabFeedback.$inferSelect,
): MadLabFeedbackRecord {
  return {
    id: row.id,
    sessionId: row.sessionId,
    reviewerId: row.reviewerId,
    targetKey: row.targetKey,
    ruleCode: row.ruleCode,
    aiVerdict: row.aiVerdict,
    aiZone: row.aiZone,
    aiRatio: row.aiRatio,
    agreesWithAi: row.agreesWithAi,
    teacherPerceivedHarakat: row.teacherPerceivedHarakat,
    note: row.note,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function requireMadLabAccess(
  database: DbExecutor,
  userId: string | null | undefined,
): Promise<Readonly<{ id: string; role: 'teacher' | 'assessor' }>> {
  const active = await requireRole(database, userId, ['teacher', 'assessor']);
  return {
    id: active.id,
    role: active.role === 'teacher' ? 'teacher' : 'assessor',
  };
}

export async function getMadLabWorkspaceData(
  database: DbExecutor,
  userId: string | null | undefined,
): Promise<MadLabWorkspaceData> {
  const actor = await requireMadLabAccess(database, userId);

  const verseRows = await database
    .select({
      id: pilotVerses.id,
      verseKey: pilotVerses.verseKey,
      surahName: pilotVerses.surahName,
      ayahRange: pilotVerses.ayahRange,
      arabicTextNormalized: pilotVerses.arabicTextNormalized,
      words: pilotVerses.wordsJson,
    })
    .from(pilotVerses)
    .orderBy(pilotVerses.verseKey);

  const verseIds = verseRows.map((v) => v.id);
  const targetRows =
    verseIds.length > 0
      ? await database
          .select({
            pilotVerseId: pilotVerseTargets.pilotVerseId,
            targetKey: pilotVerseTargets.targetKey,
            label: pilotVerseTargets.label,
            ruleCode: pilotVerseTargets.ruleCode,
            wordIndex: pilotVerseTargets.wordIndex,
            targetSurfaceText: pilotVerseTargets.targetSurfaceText,
            textAnchorStart: pilotVerseTargets.textAnchorStart,
            textAnchorEnd: pilotVerseTargets.textAnchorEnd,
            expectedMinHarakat: pilotVerseTargets.expectedMinHarakat,
            expectedMaxHarakat: pilotVerseTargets.expectedMaxHarakat,
            orderIndex: pilotVerseTargets.orderIndex,
          })
          .from(pilotVerseTargets)
          .where(
            and(
              inArray(pilotVerseTargets.pilotVerseId, verseIds),
              eq(pilotVerseTargets.role, 'assess'),
            ),
          )
          .orderBy(pilotVerseTargets.orderIndex)
      : [];

  const targetsByVerse = new Map<
    string,
    MadLabVerseData['targets'][number][]
  >();
  for (const row of targetRows) {
    const existing = targetsByVerse.get(row.pilotVerseId) ?? [];
    existing.push({
      targetKey: row.targetKey,
      category: 'mad',
      ghunnahLevel: null,
      label: row.label,
      ruleCode: row.ruleCode,
      wordIndex: row.wordIndex,
      targetSurfaceText: row.targetSurfaceText,
      textAnchorStart: row.textAnchorStart,
      textAnchorEnd: row.textAnchorEnd,
      expectedMinHarakat: row.expectedMinHarakat,
      expectedMaxHarakat: row.expectedMaxHarakat,
      orderIndex: row.orderIndex,
    });
    targetsByVerse.set(row.pilotVerseId, existing);
  }

  const verses: MadLabVerseData[] = verseRows.map((row) => ({
    ...row,
    targets: targetsByVerse.get(row.id) ?? [],
    ghunnahTargets: getGhunnahTargetsForVerse(row.verseKey),
  }));

  const sessionRows = await database
    .select({
      id: madLabSessions.id,
      pilotVerseId: madLabSessions.pilotVerseId,
      mode: madLabSessions.mode,
      modelLabel: madLabSessions.modelLabel,
      baselineMethod: madLabSessions.baselineMethod,
      baselineMs: madLabSessions.baselineMs,
      audioDurationMs: madLabSessions.audioDurationMs,
      processingMs: madLabSessions.processingMs,
      analysisJson: madLabSessions.analysisJson,
      createdAt: madLabSessions.createdAt,
      verseKey: pilotVerses.verseKey,
      surahName: pilotVerses.surahName,
      ayahRange: pilotVerses.ayahRange,
    })
    .from(madLabSessions)
    .innerJoin(pilotVerses, eq(madLabSessions.pilotVerseId, pilotVerses.id))
    .where(eq(madLabSessions.userId, actor.id))
    .orderBy(desc(madLabSessions.createdAt))
    .limit(10);

  const sessionIds = sessionRows.map((s) => s.id);
  const feedbackRows =
    sessionIds.length > 0
      ? await database
          .select({ sessionId: madLabFeedback.sessionId })
          .from(madLabFeedback)
          .where(inArray(madLabFeedback.sessionId, sessionIds))
      : [];

  const feedbackCounts = new Map<string, number>();
  for (const fb of feedbackRows) {
    feedbackCounts.set(
      fb.sessionId,
      (feedbackCounts.get(fb.sessionId) ?? 0) + 1,
    );
  }

  const recentSessions: MadLabSessionSummary[] = sessionRows.map((row) => {
    const counts = countZones(row.analysisJson);
    return {
      id: row.id,
      pilotVerseId: row.pilotVerseId,
      verseKey: row.verseKey,
      surahName: row.surahName,
      ayahRange: row.ayahRange,
      mode: row.mode as MadLabMode,
      modelLabel: row.modelLabel,
      baselineMethod: row.baselineMethod,
      baselineMs: row.baselineMs,
      audioDurationMs: row.audioDurationMs,
      processingMs: row.processingMs,
      ...counts,
      feedbackCount: feedbackCounts.get(row.id) ?? 0,
      createdAt: row.createdAt.toISOString(),
    };
  });

  return {
    userRole: actor.role,
    verses,
    recentSessions,
  };
}

async function callPythonMadAnalyzer(
  input: Readonly<{
    verseKey: string;
    baselineMethod: 'auto_clip' | 'auto_local';
    wavBytes: Uint8Array;
  }>,
): Promise<MadLabAnalysisPayload> {
  const apiUrl = resolveMadApiUrl();
  const endpoint = new URL(`${apiUrl}/v1/analyze-mad`);
  endpoint.searchParams.set('verse_id', input.verseKey);
  endpoint.searchParams.set('baseline_method', input.baselineMethod);
  endpoint.searchParams.set('analysis_scope', 'both');

  const headers: Record<string, string> = {
    'Content-Type': 'audio/wav',
  };
  if (env.MAD_API_TOKEN) {
    headers.Authorization = `Bearer ${env.MAD_API_TOKEN}`;
  }

  const body = new ArrayBuffer(input.wavBytes.byteLength);
  new Uint8Array(body).set(input.wavBytes);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(90_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Mad analyzer API error (${response.status}): ${errText.slice(0, 240)}`,
    );
  }

  return (await response.json()) as MadLabAnalysisPayload;
}

export async function analyzeAndPersistMadSession(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    pilotVerseId: string;
    wavBytes: Uint8Array;
    baselineMethod?: 'auto_clip' | 'auto_local';
    mode?: 'guided_pace' | 'free_ai';
  }>,
): Promise<MadLabSessionDetail> {
  const actor = await requireMadLabAccess(database, input.userId);
  assertValidWavHeader(input.wavBytes);
  const baselineMethod = input.baselineMethod ?? 'auto_clip';
  const mode = input.mode ?? 'free_ai';

  const [verse] = await database
    .select({
      id: pilotVerses.id,
      verseKey: pilotVerses.verseKey,
      surahName: pilotVerses.surahName,
      ayahRange: pilotVerses.ayahRange,
    })
    .from(pilotVerses)
    .where(eq(pilotVerses.id, input.pilotVerseId))
    .limit(1);

  if (!verse) {
    throw new NotFoundError('Pilot verse not found.');
  }

  const audioKey = generateStorageObjectKey('mad-lab');
  let uploaded = false;

  const uploadPromise = putAudioObjectBytes({
    key: audioKey,
    contentType: 'audio/wav',
    body: input.wavBytes,
  }).then(() => {
    uploaded = true;
  });

  let analysis: MadLabAnalysisPayload;
  try {
    const [, apiResult] = await Promise.all([
      uploadPromise,
      callPythonMadAnalyzer({
        verseKey: verse.verseKey,
        baselineMethod,
        wavBytes: input.wavBytes,
      }),
    ]);
    analysis = apiResult;
  } catch (error: unknown) {
    if (uploaded) {
      await deleteAudioObject(audioKey).catch(() => undefined);
    }
    throw error;
  }

  const [inserted] = await database
    .insert(madLabSessions)
    .values({
      userId: actor.id,
      pilotVerseId: verse.id,
      mode,
      audioKey,
      mimeType: 'audio/wav',
      sizeBytes: input.wavBytes.byteLength,
      audioDurationMs: Math.round(analysis.audio_duration_ms),
      modelLabel: analysis.model_label,
      baselineMethod: analysis.baseline_method,
      baselineMs:
        analysis.baseline_ms === null ? null : Math.round(analysis.baseline_ms),
      processingMs: Math.round(analysis.processing_ms),
      analysisJson: analysis,
    })
    .returning();

  if (!inserted) {
    await deleteAudioObject(audioKey).catch(() => undefined);
    throw new Error('Failed to persist Mad Lab session.');
  }

  const audioUrl = await createPresignedGetUrl({ key: audioKey }).catch(
    () => null,
  );

  return {
    id: inserted.id,
    pilotVerseId: verse.id,
    verseKey: verse.verseKey,
    surahName: verse.surahName,
    ayahRange: verse.ayahRange,
    mode: inserted.mode as MadLabMode,
    modelLabel: inserted.modelLabel,
    baselineMethod: inserted.baselineMethod,
    baselineMs: inserted.baselineMs,
    audioDurationMs: inserted.audioDurationMs,
    processingMs: inserted.processingMs,
    analysis: inserted.analysisJson,
    audioUrl,
    feedback: [],
    createdAt: inserted.createdAt.toISOString(),
  };
}

export async function getMadLabSessionDetail(
  database: DbExecutor,
  input: Readonly<{ userId: string; sessionId: string }>,
): Promise<MadLabSessionDetail> {
  const actor = await requireMadLabAccess(database, input.userId);

  const [row] = await database
    .select({
      session: madLabSessions,
      verseKey: pilotVerses.verseKey,
      surahName: pilotVerses.surahName,
      ayahRange: pilotVerses.ayahRange,
    })
    .from(madLabSessions)
    .innerJoin(pilotVerses, eq(madLabSessions.pilotVerseId, pilotVerses.id))
    .where(eq(madLabSessions.id, input.sessionId))
    .limit(1);

  if (!row) {
    throw new NotFoundError('Mad Lab session not found.');
  }
  if (row.session.userId !== actor.id && actor.role !== 'teacher') {
    throw new AuthorizationError('You do not have access to this session.');
  }

  const feedbackRows = await database
    .select()
    .from(madLabFeedback)
    .where(eq(madLabFeedback.sessionId, row.session.id));

  const audioUrl = row.session.audioKey
    ? await createPresignedGetUrl({ key: row.session.audioKey }).catch(
        () => null,
      )
    : null;

  return {
    id: row.session.id,
    pilotVerseId: row.session.pilotVerseId,
    verseKey: row.verseKey,
    surahName: row.surahName,
    ayahRange: row.ayahRange,
    mode: row.session.mode as MadLabMode,
    modelLabel: row.session.modelLabel,
    baselineMethod: row.session.baselineMethod,
    baselineMs: row.session.baselineMs,
    audioDurationMs: row.session.audioDurationMs,
    processingMs: row.session.processingMs,
    analysis: row.session.analysisJson,
    audioUrl,
    feedback: feedbackRows.map(mapFeedbackRow),
    createdAt: row.session.createdAt.toISOString(),
  };
}

export async function upsertMadLabFeedback(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    sessionId: string;
    targetKey: string;
    agreesWithAi: boolean;
    teacherPerceivedHarakat: number | null;
    note: string | null;
  }>,
): Promise<MadLabFeedbackRecord> {
  const actor = await requireMadLabAccess(database, input.userId);

  const [sessionRow] = await database
    .select({
      id: madLabSessions.id,
      userId: madLabSessions.userId,
      analysisJson: madLabSessions.analysisJson,
    })
    .from(madLabSessions)
    .where(eq(madLabSessions.id, input.sessionId))
    .limit(1);

  if (!sessionRow) {
    throw new NotFoundError('Mad Lab session not found.');
  }
  if (sessionRow.userId !== actor.id && actor.role !== 'teacher') {
    throw new AuthorizationError(
      'You cannot submit feedback for this session.',
    );
  }

  const target = sessionRow.analysisJson.targets.find(
    (item) => item.target_key === input.targetKey,
  );
  if (!target) {
    throw new ValidationError(
      `Unknown targetKey for session: ${input.targetKey}`,
    );
  }

  let ruleCode: RuleCode | null = null;
  if (target.rule_code && RULE_CODE_SET.has(target.rule_code)) {
    ruleCode = target.rule_code as RuleCode;
  } else if (target.category === 'ghunnah') {
    ruleCode = 'sifat_ghunnah';
  }

  const trimmedNote = input.note ? input.note.trim() : null;
  const [saved] = await database
    .insert(madLabFeedback)
    .values({
      sessionId: sessionRow.id,
      reviewerId: actor.id,
      targetKey: target.target_key,
      ruleCode,
      aiVerdict: target.verdict,
      aiZone: target.zone,
      aiRatio: target.ratio,
      agreesWithAi: input.agreesWithAi,
      teacherPerceivedHarakat: input.teacherPerceivedHarakat,
      note: trimmedNote && trimmedNote.length > 0 ? trimmedNote : null,
    })
    .onConflictDoUpdate({
      target: [
        madLabFeedback.sessionId,
        madLabFeedback.reviewerId,
        madLabFeedback.targetKey,
      ],
      set: {
        agreesWithAi: input.agreesWithAi,
        teacherPerceivedHarakat: input.teacherPerceivedHarakat,
        note: trimmedNote && trimmedNote.length > 0 ? trimmedNote : null,
        updatedAt: new Date(),
      },
    })
    .returning();

  if (!saved) {
    throw new Error('Failed to save Mad Lab feedback.');
  }

  return mapFeedbackRow(saved);
}

export type DeleteMadLabSessionResult = Readonly<{
  deleted: true;
  enqueuedOutboxCount: number;
  deletedObjects: number;
  failedObjects: number;
}>;

/**
 * Deletes a Mad Lab session owned by the caller (cascading its feedback rows)
 * and enqueues its R2/S3 audio key in `storage_deletion_outbox` within the same
 * transaction before attempting immediate object deletion.
 */
export async function deleteMadLabSession(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    sessionId: string;
    deleteObject?: DeleteStorageObjectFn;
  }>,
): Promise<DeleteMadLabSessionResult> {
  const actor = await requireMadLabAccess(database, input.userId);

  const outboxRows = await database.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: madLabSessions.id,
        userId: madLabSessions.userId,
        audioKey: madLabSessions.audioKey,
      })
      .from(madLabSessions)
      .where(eq(madLabSessions.id, input.sessionId))
      .limit(1);

    if (!existing) {
      throw new NotFoundError('Mad Lab session not found.');
    }
    if (existing.userId !== actor.id) {
      throw new AuthorizationError(
        "You cannot delete another user's Mad Lab session.",
      );
    }

    const inserted =
      existing.audioKey !== null && existing.audioKey.trim().length > 0
        ? await tx
            .insert(storageDeletionOutbox)
            .values({
              objectKey: existing.audioKey,
              reason: 'mad_lab_session_delete',
            })
            .returning()
        : [];

    await tx.delete(madLabSessions).where(eq(madLabSessions.id, existing.id));
    return inserted;
  });

  const summary =
    outboxRows.length > 0
      ? await processOutboxRows(database, outboxRows, input.deleteObject)
      : { attempted: 0, deletedObjects: 0, failedObjects: 0 };

  return {
    deleted: true,
    enqueuedOutboxCount: outboxRows.length,
    deletedObjects: summary.deletedObjects,
    failedObjects: summary.failedObjects,
  };
}
