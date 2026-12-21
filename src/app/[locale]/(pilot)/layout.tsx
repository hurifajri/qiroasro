import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type React from 'react';

import { LocaleSelector } from '@/components/common/locale-selector';
import { ThemeSelector } from '@/components/common/theme-selector';
import { Link } from '@/i18n/navigation';
import { auth } from '@/lib/auth';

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

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 flex items-center justify-between gap-2 border-b bg-background/90 px-4 py-2 backdrop-blur-md">
        <Link href="/classes" className="text-lg font-semibold tracking-tight">
          Qiroasro
        </Link>
        <div className="flex items-center gap-2">
          <LocaleSelector userId={userId} />
          <ThemeSelector />
        </div>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
