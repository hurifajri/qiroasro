import { config } from 'dotenv';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { email, object, picklist, pipe, safeParse, string } from 'valibot';

import { user, USER_ROLES } from '@/db/auth-schema';

config({ path: '.env.local' });
config({ path: '.env.development' });
config({ path: '.env.production' });
config({ path: '.env' });

const ArgsSchema = object({
  email: pipe(string(), email()),
  role: picklist(USER_ROLES),
});

function parseFlag(args: readonly string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const parsed = safeParse(ArgsSchema, {
    email: parseFlag(args, '--email'),
    role: parseFlag(args, '--role'),
  });

  if (!parsed.success) {
    throw new Error(
      'Usage: pnpm admin:set-role --email <email> --role <student|teacher|assessor>',
    );
  }

  const databaseUrl =
    process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL_DIRECT or DATABASE_URL is not set');
  }

  const client = postgres(databaseUrl, { max: 1 });
  try {
    const database = drizzle(client);
    const [existing] = await database
      .select({ id: user.id, role: user.role, deletedAt: user.deletedAt })
      .from(user)
      .where(eq(user.email, parsed.output.email))
      .limit(1);

    if (!existing) {
      throw new Error('User not found for the provided email address.');
    }
    if (existing.deletedAt !== null) {
      throw new Error('Cannot assign a role to a deleted/tombstoned user.');
    }

    await database
      .update(user)
      .set({ role: parsed.output.role })
      .where(eq(user.id, existing.id));

    console.info(
      `[admin:set-role] Updated user ${existing.id} role: ${existing.role} -> ${parsed.output.role}`,
    );
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[admin:set-role] Failed:', error);
  process.exitCode = 1;
});
