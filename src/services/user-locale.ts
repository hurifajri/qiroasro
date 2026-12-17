'use server';

import { eq } from 'drizzle-orm';
import { picklist, safeParse } from 'valibot';

import { userProfiles } from '@/db/user-schema';
import { type Locale, LOCALES } from '@/i18n/config';
import { db } from '@/lib/db';
import { getSession } from '@/lib/session';

const LocaleSchema = picklist(LOCALES);

export async function updateUserLocale(
  locale: Locale,
): Promise<{ success: boolean }> {
  const session = await getSession();
  const userId = session?.user?.id;
  if (!userId) return { success: false };

  const parsed = safeParse(LocaleSchema, locale);
  if (!parsed.success) return { success: false };

  try {
    await db
      .update(userProfiles)
      .set({ locale: parsed.output })
      .where(eq(userProfiles.id, userId));
    return { success: true };
  } catch (error) {
    console.error('[updateUserLocale] Error:', error);
    return { success: false };
  }
}
