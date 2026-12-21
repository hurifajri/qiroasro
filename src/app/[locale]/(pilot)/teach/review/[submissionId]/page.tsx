import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';
import { pipe, safeParse, string, uuid } from 'valibot';

import { TeachWorkspace } from '@/features/pilot/components/teach-workspace';
import {
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
} from '@/features/pilot/services/errors';
import { getReviewWorkspaceData } from '@/features/pilot/services/reviews';
import { redirect } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

const UuidSchema = pipe(string(), uuid());

type ReviewPageProps = Readonly<{
  params: Promise<{ locale: string; submissionId: string }>;
}>;

export async function generateMetadata({
  params,
}: ReviewPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'pilot_teach' });
  return {
    title: t('workspace.meta_title'),
    robots: { index: false, follow: false },
  };
}

export default async function TeachReviewPage({ params }: ReviewPageProps) {
  await connection();
  const { locale, submissionId } = await params;
  const parsedId = safeParse(UuidSchema, submissionId);
  if (!parsedId.success) {
    return redirect({ href: '/teach', locale });
  }

  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  if (!session?.user?.id) {
    const callbackPath = `/teach/review/${parsedId.output}`;
    return redirect({
      href: `/login?callbackUrl=${encodeURIComponent(callbackPath)}`,
      locale,
    });
  }

  let data;
  try {
    data = await getReviewWorkspaceData(db, {
      actorUserId: session.user.id,
      submissionId: parsedId.output,
    });
  } catch (error: unknown) {
    if (error instanceof AuthenticationError) {
      return redirect({ href: '/login', locale });
    }
    if (error instanceof AuthorizationError || error instanceof NotFoundError) {
      return redirect({ href: '/teach', locale });
    }
    throw error;
  }

  return <TeachWorkspace data={data} />;
}
