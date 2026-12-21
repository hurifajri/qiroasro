import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';

import { StudentPortal } from '@/features/pilot/components/student-portal';
import { AuthenticationError } from '@/features/pilot/services/errors';
import { getStudentPortalData } from '@/features/pilot/services/student-portal';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

type ClassesPageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export async function generateMetadata({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pilot_classes' });
  return {
    title: t('title'),
    description: t('subtitle'),
    robots: { index: false, follow: false },
  };
}

export default async function ClassesPage({
  params,
  searchParams,
}: ClassesPageProps) {
  await connection();
  const [{ locale }, resolvedSearch] = await Promise.all([
    params,
    searchParams,
  ]);
  const rawInvite = resolvedSearch.invite;
  const inviteCode = typeof rawInvite === 'string' ? rawInvite : '';

  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });

  if (!session?.user?.id) {
    const callbackSuffix = inviteCode
      ? `?invite=${encodeURIComponent(inviteCode)}`
      : '';
    const callbackPath = `/classes${callbackSuffix}`;
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent(callbackPath)}`,
      locale,
    });
  }

  let data;
  try {
    data = await getStudentPortalData(db, session.user.id);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    throw error;
  }

  return <StudentPortal data={data} initialInviteCode={inviteCode} />;
}
