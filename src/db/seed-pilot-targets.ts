import path from 'node:path';

import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import {
  loadAndValidatePilotTargets,
  seedPilotTargets,
} from '@/lib/pilot-targets';

config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env.production' });
config({ path: '.env' });

function parseFlagValue(
  args: readonly string[],
  flag: string,
): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const validateOnly = args.includes('--validate-only');
  const cwd = process.cwd();

  const targetsPath = path.resolve(
    cwd,
    parseFlagValue(args, '--targets') ?? 'pilot_targets.json',
  );
  const sha256Path = path.resolve(
    cwd,
    parseFlagValue(args, '--sha256') ?? 'pilot_targets.sha256',
  );
  const ruleCodesPath = path.resolve(
    cwd,
    parseFlagValue(args, '--rule-codes') ?? 'rule_codes.json',
  );

  const payload = loadAndValidatePilotTargets({
    targetsPath,
    sha256Path,
    ruleCodesPath,
  });

  const targetCount = payload.verses.reduce(
    (sum, verse) => sum + verse.targets.length,
    0,
  );
  console.info(
    `[pilot:validate] Verified ${payload.verses.length} verses (${targetCount} targets) and SHA-256 pin OK.`,
  );

  if (validateOnly) return;

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client);
    const result = await seedPilotTargets(database, payload);
    console.info(
      `[pilot:seed] Upserted ${result.verses} verses (${result.targets} targets).`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[pilot:seed] Failed:', error);
  process.exitCode = 1;
});
