import { eq } from 'drizzle-orm';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type React from 'react';

import { LocaleSelector } from '@/components/common/locale-selector';
import { ThemeSelector } from '@/components/common/theme-selector';
import { user, type UserRole } from '@/db/auth-schema';
import { Link } from '@/i18n/navigation';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function PilotLayout({
  children,
}: Readonly<React.PropsWithChildren>) {
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  const userId = session?.user?.id;

  let role: UserRole = 'student';
  if (userId) {
    const [row] = await db
      .select({ role: user.role })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    if (row) {
      role = row.role;
    }
  }

  const isReviewer = role === 'teacher' || role === 'assessor';

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b bg-background/90 px-4 py-2 backdrop-blur-md">
        <nav className="flex items-center gap-4">
          <Link
            href={isReviewer ? '/teach' : '/classes'}
            className="text-lg font-semibold tracking-tight"
          >
            Qiroasro
          </Link>
          <Link
            href="/classes"
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            /classes
          </Link>
          {isReviewer ? (
            <Link
              href="/teach"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              /teach
            </Link>
          ) : null}
        </nav>
        <div className="flex items-center gap-2">
          <LocaleSelector userId={userId} />
          <ThemeSelector />
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
