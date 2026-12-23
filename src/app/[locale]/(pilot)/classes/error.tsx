'use client';

import { useTranslations } from 'next-intl';

import { PilotErrorCard } from '@/features/pilot/components/pilot-error-card';

type ClassesErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>;

export default function ClassesError({ error, reset }: ClassesErrorProps) {
  const t = useTranslations('pilot_classes');

  return (
    <PilotErrorCard
      title={t('error_title')}
      description={error.message || t('error_description')}
      retryLabel={t('retry')}
      onReset={reset}
    />
  );
}
