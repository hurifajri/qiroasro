import { config } from 'dotenv';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { type DbClient, dbSchema, type DbTransaction } from '@/lib/db';

config({ path: '.env.local' });

class RollbackSentinelError extends Error {
  constructor() {
    super('ROLLBACK_SENTINEL');
    this.name = 'RollbackSentinelError';
  }
}

const ROLLBACK_SENTINEL = new RollbackSentinelError();

export type TestDbEnv = Readonly<{
  DATABASE_URL?: string;
  DATABASE_URL_DIRECT?: string;
  TEST_DATABASE_URL?: string;
  TEST_DATABASE_URL_DIRECT?: string;
}>;

function parseDbIdentity(rawUrl: string): Readonly<{
  host: string;
  dbName: string;
}> {
  const parsed = new URL(rawUrl);
  const dbName = parsed.pathname.replace(/^\/+/, '');
  return { host: parsed.hostname.toLowerCase(), dbName };
}

/**
 * Safety guard required before any integration test connects to PostgreSQL.
 * Aborts if test URL is missing, matches DATABASE_URL / DATABASE_URL_DIRECT
 * (by value or host+dbName), or targets a DB whose name does not end in `_test`.
 */
export function assertSafeTestDatabaseUrl(
  envInput: TestDbEnv = {
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_DIRECT: process.env.DATABASE_URL_DIRECT,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
    TEST_DATABASE_URL_DIRECT: process.env.TEST_DATABASE_URL_DIRECT,
  },
): string {
  const testUrl =
    envInput.TEST_DATABASE_URL_DIRECT ?? envInput.TEST_DATABASE_URL;
  if (!testUrl) {
    throw new Error(
      'TEST_DATABASE_URL_DIRECT (or TEST_DATABASE_URL) must be set for integration tests.',
    );
  }

  const testIdentity = parseDbIdentity(testUrl);
  if (!testIdentity.dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run integration tests: database name '${testIdentity.dbName}' does not end in '_test'.`,
    );
  }

  const primaryUrls = [
    envInput.DATABASE_URL,
    envInput.DATABASE_URL_DIRECT,
  ].filter((value): value is string => Boolean(value));

  for (const primaryUrl of primaryUrls) {
    if (testUrl === primaryUrl) {
      throw new Error(
        'Refusing to run integration tests: TEST_DATABASE_URL matches DATABASE_URL.',
      );
    }
    const primaryIdentity = parseDbIdentity(primaryUrl);
    if (
      primaryIdentity.host === testIdentity.host &&
      primaryIdentity.dbName === testIdentity.dbName
    ) {
      throw new Error(
        `Refusing to run integration tests: test target matches primary DB '${testIdentity.dbName}'.`,
      );
    }
  }

  return testUrl;
}

export type TestDatabaseHandle = Readonly<{
  client: postgres.Sql;
  db: DbClient;
  close: () => Promise<void>;
}>;

export function createTestDbConnection(): TestDatabaseHandle {
  const url = assertSafeTestDatabaseUrl();
  const client = postgres(url, {
    max: 1,
    onnotice: () => {
      /* suppress postgres NOTICE logs during tests */
    },
  });
  const db = drizzle(client, { schema: dbSchema });

  return {
    client,
    db,
    close: async () => {
      await client.end();
    },
  };
}

/**
 * Executes `fn` inside a database transaction and unconditionally rolls back
 * at the end so tests leave zero leftover rows in `qiroasro_test`.
 */
export async function withTestTransaction(
  database: DbClient,
  fn: (tx: DbTransaction) => Promise<void>,
): Promise<void> {
  try {
    await database.transaction(async (tx) => {
      await fn(tx);
      throw ROLLBACK_SENTINEL;
    });
  } catch (error: unknown) {
    if (error !== ROLLBACK_SENTINEL) {
      throw error;
    }
  }
}

/**
 * Executes a statement expected to fail a DB constraint/trigger inside a
 * nested SAVEPOINT so the outer rollback transaction remains usable.
 */
export async function expectDbConstraintError(
  tx: DbTransaction,
  fn: (sp: DbTransaction) => Promise<unknown>,
  pattern?: RegExp,
): Promise<void> {
  let caught: unknown;
  try {
    await tx.transaction(async (sp) => {
      await fn(sp);
    });
  } catch (error: unknown) {
    caught = error;
  }

  if (!caught) {
    throw new Error(
      'Expected database constraint or trigger error, but query succeeded.',
    );
  }

  if (pattern) {
    const message =
      caught instanceof Error ? caught.message : JSON.stringify(caught);
    const causeMsg =
      caught instanceof Error && caught.cause instanceof Error
        ? caught.cause.message
        : '';
    if (!pattern.test(`${message}\n${causeMsg}`)) {
      throw new Error(
        `DB error did not match ${pattern}: ${message} ${causeMsg}`,
      );
    }
  }
}
