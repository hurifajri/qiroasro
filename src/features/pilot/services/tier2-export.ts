import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { researchExportItems, researchExportLogs } from '@/db/phase1-schema';
import type { ConsentRegistry } from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';
import { getAudioObjectBytes, normalizeMimeType } from '@/lib/storage';

import { getEligibleTier2Submissions } from './tier2-export-queries';

export {
  type EligibleTier2Submission,
  getEligibleTier2Submissions,
  getTier2ExportAdminData,
  listPendingOfflineDeletions,
  markOfflineCopyDeleted,
  markOfflineCopyDeletedByRefs,
  type PendingOfflineDeletionSummary,
  type Tier2ExportAdminData,
  type Tier2ExportLogSummary,
} from './tier2-export-queries';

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
  let manifest: Tier2ManifestEntry[];

  try {
    manifest = await Promise.all(
      eligible.map(async (sub, i): Promise<Tier2ManifestEntry> => {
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

        return {
          export_file_ref: item.exportFileRef,
          verse_key: sub.verseKey,
          mime_type: sub.mimeType,
          duration_ms: sub.durationMs,
          exported_at: exportedAtIso,
        };
      }),
    );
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

export function readExportManifest(
  manifestPath: string,
): readonly Record<string, unknown>[] {
  return JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<
    string,
    unknown
  >[];
}
