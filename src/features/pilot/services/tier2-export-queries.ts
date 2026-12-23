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

import { requirePilotAdmin } from './auth-guards';
import { getLatestConsentEvent } from './consents';

export type EligibleTier2Submission = Readonly<{
  submissionId: string;
  audioKey: string;
  verseKey: string;
  mimeType: string;
  durationMs: number | null;
}>;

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
