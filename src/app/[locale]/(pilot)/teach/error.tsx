'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type TeachErrorProps = Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>;

export default function TeachError({ error, reset }: TeachErrorProps) {
  const t = useTranslations('pilot_teach');

  return (
    <div className="mx-auto max-w-md p-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('error_title')}</CardTitle>
          <CardDescription>
            {error.message || t('error_description')}
          </CardDescription>
        </CardHeader>
        <CardContent />
        <CardFooter>
          <Button
            type="button"
            size="lg"
            onClick={reset}
            className="min-h-11 w-full"
          >
            {t('retry')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
