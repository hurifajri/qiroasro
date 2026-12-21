import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env.production' });
config({ path: '.env' });

function parseFlag(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function splitList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const shouldList = args.includes('--list');
  const ids = splitList(parseFlag(args, '--ids'));
  const refs = splitList(parseFlag(args, '--refs'));

  if (!shouldList && ids.length === 0 && refs.length === 0) {
    throw new Error(
      'Usage: pnpm export:mark-deleted --list | --ids <uuid,...> | --refs <export_file_ref,...>',
    );
  }

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const [
    {
      listPendingOfflineDeletions,
      markOfflineCopyDeleted,
      markOfflineCopyDeletedByRefs,
    },
    { dbSchema },
  ] = await Promise.all([
    import('@/features/pilot/services/tier2-export'),
    import('@/lib/db'),
  ]);

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client, { schema: dbSchema });

    if (shouldList) {
      const pending = await listPendingOfflineDeletions(database);
      console.info(
        JSON.stringify(
          pending.map((row) => ({
            id: row.id,
            exportId: row.exportId,
            exportFileRef: row.exportFileRef,
            exportedAt: row.exportedAt.toISOString(),
            isSubmissionDeleted: row.submissionId === null,
          })),
          null,
          2,
        ),
      );
      return;
    }

    const updatedById = await markOfflineCopyDeleted(database, ids);
    const updatedByRef = await markOfflineCopyDeletedByRefs(database, refs);
    console.info(
      JSON.stringify(
        {
          updatedById,
          updatedByRef,
          totalUpdated: updatedById + updatedByRef,
        },
        null,
        2,
      ),
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[export:mark-deleted] Failed:', error);
  process.exitCode = 1;
});
