import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { config } from 'dotenv';
import { eq } from 'drizzle-orm';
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
  const args = process.argv.slice(2);
  const operatorEmail = parseFlag(args, '--operator-email');
  const purpose = parseFlag(args, '--purpose');
  const outDirRaw = parseFlag(args, '--out');

  if (!operatorEmail || !purpose || !outDirRaw) {
    throw new Error(
      'Usage: pnpm export:tier2 --operator-email <email> --purpose <text> --out <dir>',
    );
  }

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const [
    { user },
    { requirePilotAdmin },
    { runTier2ResearchExport },
    { dbSchema },
  ] = await Promise.all([
    import('@/db/auth-schema'),
    import('@/features/pilot/services/auth-guards'),
    import('@/features/pilot/services/tier2-export'),
    import('@/lib/db'),
  ]);

  const outDir = path.resolve(outDirRaw);
  mkdirSync(outDir, { recursive: true });

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client, { schema: dbSchema });
    const [operatorRow] = await database
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, operatorEmail.trim()))
      .limit(1);

    if (!operatorRow) {
      throw new Error('Operator user not found for the provided email.');
    }

    await requirePilotAdmin(database, operatorRow.id);
    const result = await runTier2ResearchExport(database, {
      exportedBy: operatorRow.id,
      purpose: purpose.trim(),
      outputDir: outDir,
    });

    console.info(
      JSON.stringify(
        {
          exportLogId: result.exportLogId,
          itemCount: result.items.length,
          manifestPath: result.manifestPath,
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
  console.error('[export:tier2] Failed:', error);
  process.exitCode = 1;
});
