import { randomInt } from 'node:crypto';

import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq } from 'drizzle-orm';

import { user } from '@/db/auth-schema';
import { userGamification } from '@/db/gamification-schema';
import { userProfiles } from '@/db/user-schema';
import { env } from '@/env';
import { type Locale, routing } from '@/i18n/routing';
import { DEFAULT_AVATAR_COLOR_CODE } from '@/lib/avatar';
import { db, type DbClient, type DbExecutor, dbSchema } from '@/lib/db';

// =====================================================================
// USERNAME GENERATION HELPERS
// =====================================================================

/** Converts a display name into a lowercase slug (e.g. "Ahmad Rizal" → "ahmadrizal") */
function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 20) || 'user'
  );
}

/** Returns a random 4-digit numeric suffix (1000–9999) */
function randomSuffix(): string {
  return randomInt(1000, 10000).toString();
}

/**
 * Generates a unique username by trying up to 5 slug + random suffix
 * combinations. Falls back to the first 30 chars of userId if all attempts
 * result in collisions (extremely unlikely in practice).
 */
async function generateUniqueUsername(
  database: DbExecutor,
  userId: string,
  displayName: string,
): Promise<string> {
  const slug = slugifyName(displayName);

  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = `${slug}_${randomSuffix()}`;

    const existing = await database
      .select({ id: userProfiles.id })
      .from(userProfiles)
      .where(eq(userProfiles.username, candidate))
      .limit(1);

    if (!existing[0]) return candidate;
  }

  return userId.slice(0, 30);
}

// =====================================================================
// AUTH CONFIGURATION
// =====================================================================

export const AUTH_USER_ADDITIONAL_FIELDS = {
  role: {
    type: 'string',
    required: false,
    defaultValue: 'student',
    input: false,
  },
  deletedAt: {
    type: 'date',
    required: false,
    defaultValue: null,
    input: false,
  },
} as const;

export type CreateAuthOptions = Readonly<{
  /** Enables email/password routes strictly for isolated integration tests. */
  enableEmailAndPasswordForTest?: boolean;
  /** Optional base URL override for tests. */
  baseURL?: string;
}>;

export function createAuth(
  database: DbExecutor = db,
  options?: CreateAuthOptions,
) {
  return betterAuth({
    baseURL: options?.baseURL ?? env.NEXT_PUBLIC_APP_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database as DbClient, {
      provider: 'pg',
      schema: dbSchema,
    }),
    user: {
      additionalFields: AUTH_USER_ADDITIONAL_FIELDS,
    },
    ...(options?.enableEmailAndPasswordForTest
      ? {
          emailAndPassword: {
            enabled: true,
            autoSignIn: false,
          },
        }
      : {}),
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh session if older than 1 day
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60, // cache session cookie for 5 minutes
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
    },
    databaseHooks: {
      session: {
        create: {
          before: async (sessionData) => {
            const [row] = await database
              .select({ deletedAt: user.deletedAt })
              .from(user)
              .where(eq(user.id, sessionData.userId))
              .limit(1);

            if (row?.deletedAt !== null) {
              return false;
            }
          },
        },
      },
      user: {
        create: {
          after: async (createdUser, ctx) => {
            const cookieLocale = ctx?.getCookie('NEXT_LOCALE');
            const locale: Locale =
              routing.locales.find((item) => item === cookieLocale) ??
              routing.defaultLocale;
            const username = await generateUniqueUsername(
              database,
              createdUser.id,
              createdUser.name,
            );

            await database.insert(userProfiles).values({
              id: createdUser.id,
              username,
              displayName: createdUser.name,
              email: createdUser.email,
              avatarColorCode: DEFAULT_AVATAR_COLOR_CODE,
              locale,
            });

            await database
              .insert(userGamification)
              .values({ userId: createdUser.id })
              .onConflictDoNothing();
          },
        },
      },
    },
  });
}

export const auth = createAuth(db);
