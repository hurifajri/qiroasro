import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';

import { Tier2ExportAdmin } from '@/features/pilot/components/tier2-export-admin';
import {
  AuthenticationError,
  AuthorizationError,
} from '@/features/pilot/services/errors';
import { getTier2ExportAdminData } from '@/features/pilot/services/tier2-export-queries';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

type ExportsAdminPageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: ExportsAdminPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'pilot_teach.exports',
  });
  return {
    title: t('title'),
    robots: { index: false, follow: false },
  };
}

export default async function Tier2ExportsAdminPage({
  params,
}: ExportsAdminPageProps) {
  await connection();
  const [{ locale }, requestHeaders] = await Promise.all([params, headers()]);

  const session = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent('/teach/admin/exports')}`,
      locale,
    });
  }

  let data;
  try {
    data = await getTier2ExportAdminData(db, session.user.id);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    if (error instanceof AuthorizationError) {
      return redirect({ href: '/teach', locale });
    }
    throw error;
  }

  return <Tier2ExportAdmin data={data} />;
}
