'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useRouter } from '@/i18n/navigation';
import { authClient } from '@/lib/auth-client';

async function runLogout(
  onSuccess: () => void,
  onFinally: () => void,
): Promise<void> {
  try {
    await authClient.signOut({ fetchOptions: { onSuccess } });
  } finally {
    onFinally();
  }
}

export function LogoutButton() {
  const t = useTranslations('global.private_layout');
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);

  async function handleLogout() {
    setIsPending(true);
    await runLogout(
      () => {
        router.push('/');
        router.refresh();
      },
      () => {
        setIsPending(false);
      },
    );
  }

  return (
    <Button variant="outline" onClick={handleLogout} disabled={isPending}>
      {t('logout')}
    </Button>
  );
}
