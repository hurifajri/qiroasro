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

async function main(): Promise<void> {
  const [{ computePilotMetrics }, { dbSchema }] = await Promise.all([
    import('@/features/pilot/services/pilot-metrics'),
    import('@/lib/db'),
  ]);
  const args = process.argv.slice(2);
  const sinceRaw = parseFlag(args, '--since');
  let since: Date | undefined;
  if (sinceRaw) {
    const parsedDate = new Date(sinceRaw);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new Error(`Invalid --since date: ${sinceRaw}`);
    }
    since = parsedDate;
  }

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client, { schema: dbSchema });
    const report = await computePilotMetrics(database, { since });
    console.info(JSON.stringify(report, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[metrics:pilot] Failed:', error);
  process.exitCode = 1;
});
