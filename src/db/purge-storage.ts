import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { purgeStorageOutbox } from '@/features/pilot/services/cleanup';
import { dbSchema } from '@/lib/db';

config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env.production' });
config({ path: '.env' });

async function main(): Promise<void> {
  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client, { schema: dbSchema });
    const summary = await purgeStorageOutbox(database);
    console.info('[storage:purge] Complete:', summary);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[storage:purge] Failed:', error);
  process.exitCode = 1;
});
