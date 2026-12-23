import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';

import { TeachDashboard } from '@/features/pilot/components/teach-dashboard';
import {
  AuthenticationError,
  AuthorizationError,
} from '@/features/pilot/services/errors';
import { getTeachDashboardData } from '@/features/pilot/services/reviews';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

type TeachPageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: TeachPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pilot_teach' });
  return {
    title: t('title'),
    description: t('subtitle'),
    robots: { index: false, follow: false },
  };
}

export default async function TeachPage({ params }: TeachPageProps) {
  await connection();
  const [{ locale }, requestHeaders] = await Promise.all([params, headers()]);

  const session = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent('/teach')}`,
      locale,
    });
  }

  let data;
  try {
    data = await getTeachDashboardData(db, session.user.id);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    if (error instanceof AuthorizationError) {
      return redirect({ href: '/classes', locale });
    }
    throw error;
  }

  return <TeachDashboard data={data} />;
}
