import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { and, desc, eq, inArray, isNull } from 'drizzle-orm';

import {
  assignments,
  pendingOfflineDeletions,
  pilotVerses,
  researchExportItems,
  researchExportLogs,
  submissions,
} from '@/db/phase1-schema';
import {
  assertConsentEntryAllowed,
  CONSENT_REGISTRY,
  type ConsentRegistry,
  getConsentEntry,
  hasConsentScope,
} from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';
import { getAudioObjectBytes, normalizeMimeType } from '@/lib/storage';

import { requirePilotAdmin } from './auth-guards';
import { getLatestConsentEvent } from './consents';

const execFileAsync = promisify(execFile);

/** Strict §6.C export manifest whitelist — NO student, class, teacher, or submission timestamps. */
export const TIER2_MANIFEST_COLUMNS = [
  'export_file_ref',
  'verse_key',
  'mime_type',
  'duration_ms',
  'exported_at',
] as const;

export type Tier2ManifestEntry = Readonly<{
  export_file_ref: string;
  verse_key: string;
  mime_type: string;
  duration_ms: number | null;
  exported_at: string;
}>;

export type EligibleTier2Submission = Readonly<{
  submissionId: string;
  audioKey: string;
  verseKey: string;
  mimeType: string;
  durationMs: number | null;
}>;

export type FetchStorageBytesFn = (objectKey: string) => Promise<Uint8Array>;

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
};

function mimeTypeToExtension(mimeType: string): string {
  return MIME_TO_EXT[normalizeMimeType(mimeType)] ?? 'bin';
}

/**
 * Queries submissions eligible for Tier-2 offline research export strictly by
 * the uploader's CURRENT latest `student_tier2_ai_research` consent event and
 * `offline_export` registry scope (never `tier2_opted_in_snapshot`).
 */
export async function getEligibleTier2Submissions(
  database: DbExecutor,
  options?: Readonly<{
    nodeEnv?: string;
    registry?: ConsentRegistry;
  }>,
): Promise<readonly EligibleTier2Submission[]> {
  const registry = options?.registry ?? CONSENT_REGISTRY;
  const rows = await database
    .select({
      submissionId: submissions.id,
      studentId: submissions.studentId,
      audioKey: submissions.audioKey,
      verseKey: pilotVerses.verseKey,
      mimeType: submissions.mimeType,
      durationMs: submissions.durationMs,
    })
    .from(submissions)
    .innerJoin(assignments, eq(assignments.id, submissions.assignmentId))
    .innerJoin(pilotVerses, eq(pilotVerses.id, assignments.pilotVerseId))
    .where(eq(submissions.status, 'ready_for_review'));

  const studentEligibility = new Map<string, boolean>();
  const eligible: EligibleTier2Submission[] = [];

  for (const row of rows) {
    let isAllowed = studentEligibility.get(row.studentId);
    if (isAllowed === undefined) {
      const latest = await getLatestConsentEvent(
        database,
        row.studentId,
        'student_tier2_ai_research',
      );
      if (latest?.action !== 'granted') {
        isAllowed = false;
      } else {
        const entry = getConsentEntry(
          'student_tier2_ai_research',
          latest.version,
          registry,
        );
        if (!entry) {
          isAllowed = false;
        } else {
          assertConsentEntryAllowed(entry, options?.nodeEnv);
          isAllowed = hasConsentScope(
            'student_tier2_ai_research',
            latest.version,
            'offline_export',
            registry,
          );
        }
      }
      studentEligibility.set(row.studentId, isAllowed);
    }

    if (isAllowed) {
      eligible.push({
        submissionId: row.submissionId,
        audioKey: row.audioKey,
        verseKey: row.verseKey,
        mimeType: row.mimeType,
        durationMs: row.durationMs,
      });
    }
  }

  return eligible;
}

/** Strips container metadata using system `ffmpeg` (stream copy, no re-encode). */
export async function stripAudioMetadataWithFfmpeg(
  input: Readonly<{ inputPath: string; outputPath: string }>,
): Promise<void> {
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    input.inputPath,
    '-map_metadata',
    '-1',
    '-fflags',
    '+bitexact',
    '-c',
    'copy',
    input.outputPath,
  ]);
}

export async function probeAudioMetadataWithFfprobe(filePath: string): Promise<
  Readonly<{
    formatTags: Readonly<Record<string, string>>;
    streamTags: readonly Readonly<Record<string, string>>[];
  }>
> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    format?: { tags?: Record<string, string> };
    streams?: { tags?: Record<string, string> }[];
  };

  return {
    formatTags: parsed.format?.tags ?? {},
    streamTags: (parsed.streams ?? []).map((stream) => stream.tags ?? {}),
  };
}

export async function runTier2ResearchExport(
  database: DbExecutor,
  input: Readonly<{
    exportedBy: string;
    purpose: string;
    outputDir: string;
    fetchObjectBytes?: FetchStorageBytesFn;
    nodeEnv?: string;
    registry?: ConsentRegistry;
    now?: Date;
  }>,
): Promise<
  Readonly<{
    exportLogId: string;
    items: readonly (typeof researchExportItems.$inferSelect)[];
    manifest: readonly Tier2ManifestEntry[];
    manifestPath: string;
  }>
> {
  const now = input.now ?? new Date();
  const exportedAtIso = now.toISOString();
  const fetchBytes = input.fetchObjectBytes ?? getAudioObjectBytes;
  const eligible = await getEligibleTier2Submissions(database, {
    nodeEnv: input.nodeEnv,
    registry: input.registry,
  });

  const { logRow, itemRows } = await database.transaction(async (tx) => {
    const [insertedLog] = await tx
      .insert(researchExportLogs)
      .values({
        exportedBy: input.exportedBy,
        purpose: input.purpose,
        itemCount: eligible.length,
        exportedAt: now,
      })
      .returning();

    const insertedItems =
      eligible.length > 0
        ? await tx
            .insert(researchExportItems)
            .values(
              eligible.map((row) => ({
                exportId: insertedLog.id,
                submissionId: row.submissionId,
                exportedAt: now,
              })),
            )
            .returning()
        : [];

    return { logRow: insertedLog, itemRows: insertedItems };
  });

  const tempDir = mkdtempSync(path.join(tmpdir(), 'qiroasro-export-'));
  const manifest: Tier2ManifestEntry[] = [];

  try {
    for (let i = 0; i < eligible.length; i += 1) {
      const sub = eligible[i];
      const item = itemRows[i];
      const ext = mimeTypeToExtension(sub.mimeType);
      const rawInputPath = path.join(
        tempDir,
        `${item.exportFileRef}.raw.${ext}`,
      );
      const strippedOutputPath = path.join(
        input.outputDir,
        `${item.exportFileRef}.${ext}`,
      );

      const bytes = await fetchBytes(sub.audioKey);
      writeFileSync(rawInputPath, bytes);
      await stripAudioMetadataWithFfmpeg({
        inputPath: rawInputPath,
        outputPath: strippedOutputPath,
      });

      manifest.push({
        export_file_ref: item.exportFileRef,
        verse_key: sub.verseKey,
        mime_type: sub.mimeType,
        duration_ms: sub.durationMs,
        exported_at: exportedAtIso,
      });
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  const manifestPath = path.join(input.outputDir, 'manifest.json');
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  return {
    exportLogId: logRow.id,
    items: itemRows,
    manifest,
    manifestPath,
  };
}

export async function listPendingOfflineDeletions(
  database: DbExecutor,
): Promise<readonly (typeof pendingOfflineDeletions.$inferSelect)[]> {
  return database.select().from(pendingOfflineDeletions);
}

export async function markOfflineCopyDeleted(
  database: DbExecutor,
  exportItemIds: readonly string[],
  now: Date = new Date(),
): Promise<number> {
  if (exportItemIds.length === 0) return 0;
  const updated = await database
    .update(researchExportItems)
    .set({ offlineCopyDeletedAt: now })
    .where(
      and(
        inArray(researchExportItems.id, [...exportItemIds]),
        isNull(researchExportItems.offlineCopyDeletedAt),
      ),
    )
    .returning({ id: researchExportItems.id });
  return updated.length;
}

export async function markOfflineCopyDeletedByRefs(
  database: DbExecutor,
  exportFileRefs: readonly string[],
  now: Date = new Date(),
): Promise<number> {
  if (exportFileRefs.length === 0) return 0;
  const updated = await database
    .update(researchExportItems)
    .set({ offlineCopyDeletedAt: now })
    .where(
      and(
        inArray(researchExportItems.exportFileRef, [...exportFileRefs]),
        isNull(researchExportItems.offlineCopyDeletedAt),
      ),
    )
    .returning({ id: researchExportItems.id });
  return updated.length;
}

export type Tier2ExportLogSummary = Readonly<{
  id: string;
  exportedAt: string;
  purpose: string;
  itemCount: number;
}>;

export type PendingOfflineDeletionSummary = Readonly<{
  id: string;
  exportId: string;
  exportFileRef: string;
  exportedAt: string;
  dueByIso: string;
  isSubmissionDeleted: boolean;
}>;

export type Tier2ExportAdminData = Readonly<{
  eligibleCount: number;
  exportLogs: readonly Tier2ExportLogSummary[];
  pendingOfflineDeletions: readonly PendingOfflineDeletionSummary[];
}>;

/**
 * Fail-closed admin overview for `/teach/admin/exports`.
 * Never exposes `studentId`, `submissionId`, or `exportedBy` PII to the UI.
 */
export async function getTier2ExportAdminData(
  database: DbExecutor,
  actorUserId: string | null | undefined,
  options?: Readonly<{
    adminEmailsCsv?: string;
    nodeEnv?: string;
    registry?: ConsentRegistry;
  }>,
): Promise<Tier2ExportAdminData> {
  await requirePilotAdmin(database, actorUserId, options?.adminEmailsCsv);

  const [eligible, logs, pending] = await Promise.all([
    getEligibleTier2Submissions(database, {
      nodeEnv: options?.nodeEnv,
      registry: options?.registry,
    }),
    database
      .select({
        id: researchExportLogs.id,
        exportedAt: researchExportLogs.exportedAt,
        purpose: researchExportLogs.purpose,
        itemCount: researchExportLogs.itemCount,
      })
      .from(researchExportLogs)
      .orderBy(desc(researchExportLogs.exportedAt))
      .limit(50),
    listPendingOfflineDeletions(database),
  ]);

  return {
    eligibleCount: eligible.length,
    exportLogs: logs.map((row) => ({
      id: row.id,
      exportedAt: row.exportedAt.toISOString(),
      purpose: row.purpose,
      itemCount: row.itemCount,
    })),
    pendingOfflineDeletions: pending.map((row) => {
      const dueBy = new Date(row.exportedAt.getTime() + 14 * 86_400_000);
      return {
        id: row.id,
        exportId: row.exportId,
        exportFileRef: row.exportFileRef,
        exportedAt: row.exportedAt.toISOString(),
        dueByIso: dueBy.toISOString(),
        isSubmissionDeleted: row.submissionId === null,
      };
    }),
  };
}

export function readExportManifest(
  manifestPath: string,
): readonly Record<string, unknown>[] {
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
    string,
    unknown
  >[];
}
