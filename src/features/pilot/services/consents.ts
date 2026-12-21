import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  consents,
  reviews,
  storageDeletionOutbox,
  submissions,
} from '@/db/phase1-schema';
import {
  assertConsentEntryAllowed,
  CONSENT_REGISTRY,
  CONSENT_TYPES,
  type ConsentAction,
  type ConsentRegistry,
  type ConsentType,
  getConsentEntry,
} from '@/lib/consent-registry';
import type { DbExecutor } from '@/lib/db';

import { type DeleteStorageObjectFn, processOutboxRows } from './cleanup';
import { ConsentRequiredError, ValidationError } from './errors';

export type ConsentEventRow = typeof consents.$inferSelect;

export type ActiveTier1ConsentSummary = Readonly<{
  adultVersion: string;
  tier1Version: string;
  tier2OptedInSnapshot: boolean;
}>;

export async function getLatestConsentEvent(
  database: DbExecutor,
  userId: string,
  consentType: ConsentType,
): Promise<ConsentEventRow | null> {
  const [row] = await database
    .select()
    .from(consents)
    .where(
      and(eq(consents.userId, userId), eq(consents.consentType, consentType)),
    )
    .orderBy(desc(consents.createdAt), desc(consents.id))
    .limit(1);

  return row ?? null;
}

export async function getUserConsentMap(
  database: DbExecutor,
  userId: string,
): Promise<Readonly<Record<ConsentType, ConsentEventRow | null>>> {
  const entries = await Promise.all(
    CONSENT_TYPES.map(async (consentType) => {
      const latest = await getLatestConsentEvent(database, userId, consentType);
      return [consentType, latest] as const;
    }),
  );

  return Object.fromEntries(entries) as Record<
    ConsentType,
    ConsentEventRow | null
  >;
}

export async function recordConsent(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    consentType: ConsentType;
    version?: string;
    action: ConsentAction;
    locale: string;
    nodeEnv?: string;
    registry?: ConsentRegistry;
  }>,
): Promise<ConsentEventRow> {
  const registry = input.registry ?? CONSENT_REGISTRY;
  const entry = getConsentEntry(input.consentType, input.version, registry);
  if (!entry) {
    throw new ValidationError(
      `Unknown consent version '${input.version ?? 'default'}' for '${input.consentType}'.`,
    );
  }

  if (input.action === 'granted') {
    assertConsentEntryAllowed(entry, input.nodeEnv);
  }

  const prev = await getLatestConsentEvent(
    database,
    input.userId,
    input.consentType,
  );
  const nowMs = Date.now();
  const nextMs = prev ? Math.max(nowMs, prev.createdAt.getTime() + 1) : nowMs;

  const [inserted] = await database
    .insert(consents)
    .values({
      userId: input.userId,
      consentType: input.consentType,
      version: entry.version,
      action: input.action,
      textHash: entry.textHash,
      locale: input.locale,
      createdAt: new Date(nextMs),
    })
    .returning();

  return inserted;
}

export async function assertActiveTier1Consent(
  database: DbExecutor,
  userId: string,
  options?: Readonly<{ nodeEnv?: string; registry?: ConsentRegistry }>,
): Promise<ActiveTier1ConsentSummary> {
  const registry = options?.registry ?? CONSENT_REGISTRY;
  const [adultEvent, tier1Event, tier2Event] = await Promise.all([
    getLatestConsentEvent(database, userId, 'adult_confirmation'),
    getLatestConsentEvent(database, userId, 'student_tier1_review'),
    getLatestConsentEvent(database, userId, 'student_tier2_ai_research'),
  ]);

  if (adultEvent?.action !== 'granted') {
    throw new ConsentRequiredError(
      'Active adult_confirmation consent is required.',
    );
  }
  if (tier1Event?.action !== 'granted') {
    throw new ConsentRequiredError(
      'Active student_tier1_review consent is required.',
    );
  }

  const adultEntry = getConsentEntry(
    'adult_confirmation',
    adultEvent.version,
    registry,
  );
  const tier1Entry = getConsentEntry(
    'student_tier1_review',
    tier1Event.version,
    registry,
  );

  if (!adultEntry) {
    throw new ConsentRequiredError(
      `Unknown adult_confirmation version '${adultEvent.version}'.`,
    );
  }
  if (!tier1Entry) {
    throw new ConsentRequiredError(
      `Unknown student_tier1_review version '${tier1Event.version}'.`,
    );
  }

  assertConsentEntryAllowed(adultEntry, options?.nodeEnv);
  assertConsentEntryAllowed(tier1Entry, options?.nodeEnv);

  return {
    adultVersion: adultEvent.version,
    tier1Version: tier1Event.version,
    tier2OptedInSnapshot: tier2Event?.action === 'granted',
  };
}

/**
 * Revokes Tier 1 consent, removes all user submissions (cascading reviews while
 * preserving research_export_items.export_file_ref), and queues object deletion.
 */
export async function revokeTier1Consent(
  database: DbExecutor,
  input: Readonly<{
    userId: string;
    version?: string;
    locale: string;
    deleteObject?: DeleteStorageObjectFn;
    registry?: ConsentRegistry;
  }>,
): Promise<
  Readonly<{ deletedSubmissions: number; enqueuedOutboxCount: number }>
> {
  const { deletedSubmissions, outboxRows } = await database.transaction(
    async (tx) => {
      await recordConsent(tx, {
        userId: input.userId,
        consentType: 'student_tier1_review',
        version: input.version,
        action: 'revoked',
        locale: input.locale,
        registry: input.registry,
      });

      const userSubs = await tx
        .select({ id: submissions.id, audioKey: submissions.audioKey })
        .from(submissions)
        .where(eq(submissions.studentId, input.userId));

      if (userSubs.length === 0) {
        return { deletedSubmissions: 0, outboxRows: [] };
      }

      const subIds = userSubs.map((row) => row.id);
      const voiceNoteRows = await tx
        .select({ voiceNoteKey: reviews.voiceNoteKey })
        .from(reviews)
        .where(inArray(reviews.submissionId, subIds));

      const keysToDelete = [
        ...userSubs.map((row) => row.audioKey),
        ...voiceNoteRows
          .map((row) => row.voiceNoteKey)
          .filter((key): key is string => key !== null),
      ];

      const insertedOutbox =
        keysToDelete.length > 0
          ? await tx
              .insert(storageDeletionOutbox)
              .values(
                keysToDelete.map((objectKey) => ({
                  objectKey,
                  reason: 'tier1_revocation',
                })),
              )
              .returning()
          : [];

      await tx
        .delete(submissions)
        .where(eq(submissions.studentId, input.userId));

      return {
        deletedSubmissions: userSubs.length,
        outboxRows: insertedOutbox,
      };
    },
  );

  if (outboxRows.length > 0) {
    await processOutboxRows(database, outboxRows, input.deleteObject);
  }

  return {
    deletedSubmissions,
    enqueuedOutboxCount: outboxRows.length,
  };
}
