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

function parseOptionalInt(raw: string | undefined): number | null {
  if (!raw || raw === 'null') return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid integer value: ${raw}`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const [{ applyAdminReviewCorrection }, { dbSchema }] = await Promise.all([
    import('@/features/pilot/services/admin-correction'),
    import('@/lib/db'),
  ]);
  const args = process.argv.slice(2);
  const reviewId = parseFlag(args, '--review-id');
  const targetItemId = parseFlag(args, '--target-item-id');
  const operator = parseFlag(args, '--operator');
  const reason = parseFlag(args, '--reason');
  const state = parseFlag(args, '--state');
  const harakatRaw = parseFlag(args, '--harakat');
  const verdictRaw = parseFlag(args, '--verdict');

  if (!reviewId || !targetItemId || !operator || !reason || !state) {
    throw new Error(
      'Usage: pnpm admin:correct-review --review-id <uuid> --target-item-id <uuid> --operator <name> --reason <text> --state <assessed|unsure|not_assessed> [--harakat <1..7>] [--verdict <ok|makhraj_error|sifat_error>]',
    );
  }

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client, { schema: dbSchema });
    const result = await applyAdminReviewCorrection(database, {
      reviewId,
      targetItemId,
      operator,
      reason,
      state,
      perceivedHarakat: parseOptionalInt(harakatRaw),
      makhrajSifatVerdict:
        verdictRaw && verdictRaw !== 'null' ? verdictRaw : null,
    });
    console.info(
      '[admin:correct-review] Complete:',
      JSON.stringify(result, null, 2),
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[admin:correct-review] Failed:', error);
  process.exitCode = 1;
});
