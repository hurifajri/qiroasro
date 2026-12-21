import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { pipe, safeParse, string, uuid } from 'valibot';

import { ClassProfileEditor } from '@/features/pilot/components/class-profile-editor';
import {
  getClassForTeacher,
  getClassReadingProfile,
} from '@/features/pilot/services/classes';
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
} from '@/features/pilot/services/errors';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const UuidSchema = pipe(string(), uuid());

type ClassProfilePageProps = Readonly<{
  params: Promise<{ locale: string; classId: string }>;
}>;

export async function generateMetadata({
  params,
}: ClassProfilePageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pilot_teach' });
  return {
    title: t('profile.title'),
    robots: { index: false, follow: false },
  };
}

export default async function ClassProfilePage({
  params,
}: ClassProfilePageProps) {
  await connection();
  const { locale, classId } = await params;
  const parsedId = safeParse(UuidSchema, classId);
  if (!parsedId.success) {
    return redirect({ href: '/teach', locale });
  }

  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    const callbackPath = `/teach/classes/${parsedId.output}/profile`;
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent(callbackPath)}`,
      locale,
    });
  }

  let cls;
  let profile;
  try {
    [cls, profile] = await Promise.all([
      getClassForTeacher(db, {
        actorUserId: session.user.id,
        classId: parsedId.output,
      }),
      getClassReadingProfile(db, {
        actorUserId: session.user.id,
        classId: parsedId.output,
      }),
    ]);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    if (error instanceof AuthorizationError || error instanceof NotFoundError) {
      return redirect({ href: '/teach', locale });
    }
    throw error;
  }

  return (
    <ClassProfileEditor
      classId={cls.id}
      classNameLabel={cls.name}
      initialProfile={profile}
    />
  );
}
