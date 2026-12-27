import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';

import { MadLabWorkspace } from '@/features/mad-lab/components/mad-lab-workspace';
import { getMadLabWorkspaceData } from '@/features/mad-lab/services/mad-lab';
import {
  AuthenticationError,
  AuthorizationError,
} from '@/features/pilot/services/errors';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

type MadLabPageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: MadLabPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'mad_lab' });
  return {
    title: t('title'),
    description: t('subtitle'),
    robots: { index: false, follow: false },
  };
}

export default async function MadLabPage({ params }: MadLabPageProps) {
  await connection();
  const [{ locale }, requestHeaders] = await Promise.all([params, headers()]);

  const session = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent('/teach/mad-lab')}`,
      locale,
    });
  }

  let data;
  try {
    data = await getMadLabWorkspaceData(db, session.user.id);
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    if (error instanceof AuthorizationError) {
      return redirect({ href: '/classes', locale });
    }
    throw error;
  }

  return <MadLabWorkspace data={data} />;
}
