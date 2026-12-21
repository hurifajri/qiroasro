'use client';

import { KeyRoundIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
} from 'react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useRouter } from '@/i18n/navigation';

import { PENDING_INVITE_STORAGE_KEY } from '../lib/in-app-browser';
import { joinClassAction } from '../services/student-actions';

type JoinClassCardProps = Readonly<{
  initialInviteCode?: string;
}>;

function subscribeNoop(): () => void {
  return () => {
    /* sessionStorage fallback snapshot */
  };
}

function getSavedInvite(): string {
  try {
    return sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function getServerInvite(): string {
  return '';
}

export function JoinClassCard({ initialInviteCode = '' }: JoinClassCardProps) {
  const t = useTranslations('pilot_classes.join');
  const router = useRouter();
  const savedInvite = useSyncExternalStore(
    subscribeNoop,
    getSavedInvite,
    getServerInvite,
  );
  const [draftInvite, setDraftInvite] = useState<string | null>(null);
  const inviteCode = draftInvite ?? (initialInviteCode || savedInvite);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!initialInviteCode) return;
    try {
      sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, initialInviteCode);
    } catch {
      // sessionStorage may be unavailable in restricted WebViews.
    }
  }, [initialInviteCode]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    startTransition(async () => {
      const result = await joinClassAction({ inviteCode });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      try {
        sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      } catch {
        // Ignore storage cleanup error.
      }
      setDraftInvite('');
      setStatusMessage(t('joined_success', { name: result.data.name }));
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <KeyRoundIcon className="size-5 text-primary" />
          <CardTitle>{t('title')}</CardTitle>
        </div>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 sm:flex-row"
        >
          <div className="flex-1">
            <Label htmlFor="invite-code" className="sr-only">
              {t('input_label')}
            </Label>
            <Input
              id="invite-code"
              value={inviteCode}
              onChange={(event) =>
                setDraftInvite(event.target.value.toUpperCase())
              }
              placeholder={t('placeholder')}
              autoComplete="off"
              className="min-h-11 tracking-wider uppercase"
            />
          </div>
          <Button
            type="submit"
            size="lg"
            disabled={isPending || inviteCode.trim().length === 0}
            className="min-h-11 shrink-0"
          >
            {isPending ? t('joining') : t('submit')}
          </Button>
        </form>
        {statusMessage && (
          <p
            role="status"
            className="mt-2 text-sm text-emerald-600 dark:text-emerald-400"
          >
            {statusMessage}
          </p>
        )}
        {errorMessage && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {errorMessage}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
