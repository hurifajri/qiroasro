'use client';

import { useTranslations } from 'next-intl';

import { PilotErrorCard } from '@/features/pilot/components/pilot-error-card';

type TeachErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>;

export default function TeachError({ error, reset }: TeachErrorProps) {
  const t = useTranslations('pilot_teach');

  return (
    <PilotErrorCard
      title={t('error_title')}
      description={error.message || t('error_description')}
      retryLabel={t('retry')}
      onReset={reset}
    />
  );
}
