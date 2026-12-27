import path from 'node:path';

import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { getExtraLabVersesPayload } from '@/features/mad-lab/lib/ghunnah-catalog';
import {
  loadRuleCodesFromFile,
  seedPilotTargets,
  validatePilotTargetsPayload,
} from '@/lib/pilot-targets';

config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env.production' });
config({ path: '.env' });

async function main(): Promise<void> {
  const cwd = process.cwd();
  const ruleCodes = loadRuleCodesFromFile(path.resolve(cwd, 'rule_codes.json'));
  const extraPayload = getExtraLabVersesPayload(
    path.resolve(cwd, 'lab_ghunnah_catalog.json'),
  );
  const validated = validatePilotTargetsPayload(extraPayload, ruleCodes);

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client);
    const result = await seedPilotTargets(database, validated);
    console.info(
      `[lab:seed] Upserted ${result.verses} extra lab verses (${result.targets} targets).`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[lab:seed] Failed:', error);
  process.exitCode = 1;
});
