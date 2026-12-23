'use client';

import { ShieldAlertIcon, ShieldCheckIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getLocaleDir } from '@/i18n/locale';
import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';

import { grantStudentConsentsAction } from '../services/student-actions';
import type { ConsentCopyItem } from '../services/student-portal';

type ConsentGateCardProps = Readonly<{
  adultCopy: ConsentCopyItem;
  tier1Copy: ConsentCopyItem;
  tier2Copy: ConsentCopyItem;
  initialAdultConfirmed: boolean;
  initialTier1Accepted: boolean;
  initialTier2OptIn: boolean;
  isDraftBlockedInProduction: boolean;
}>;

export function ConsentGateCard({
  adultCopy,
  tier1Copy,
  tier2Copy,
  initialAdultConfirmed,
  initialTier1Accepted,
  initialTier2OptIn,
  isDraftBlockedInProduction,
}: ConsentGateCardProps) {
  const t = useTranslations('pilot_classes.consent_gate');
  const locale = useLocale() as Locale;
  const dir = getLocaleDir(locale);
  const router = useRouter();
  const [adultConfirmed, setAdultConfirmed] = useState(
    () => initialAdultConfirmed,
  );
  const [tier1Accepted, setTier1Accepted] = useState(
    () => initialTier1Accepted,
  );
  const [tier2OptIn, setTier2OptIn] = useState(() => initialTier2OptIn);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canSubmit =
    adultConfirmed &&
    tier1Accepted &&
    !isDraftBlockedInProduction &&
    !isPending;

  const handleSubmit = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await grantStudentConsentsAction({
        adultConfirmed,
        tier1Accepted,
        tier2OptIn,
        locale,
      });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <Card className="w-full">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="size-5 text-primary" />
            <CardTitle>{t('title')}</CardTitle>
          </div>
          {tier1Copy.status === 'draft' && (
            <Badge variant="outline">{t('draft_badge')}</Badge>
          )}
        </div>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {isDraftBlockedInProduction && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
          >
            <ShieldAlertIcon className="mt-0.5 size-4 shrink-0" />
            <p>{t('draft_blocked_production')}</p>
          </div>
        )}

        <div className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox
            id="consent-adult"
            checked={adultConfirmed}
            onCheckedChange={(checked) => setAdultConfirmed(checked === true)}
            className="mt-0.5 size-5"
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="consent-adult" className="font-semibold">
              {t('adult_label')}
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {adultCopy.canonicalText}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-lg border p-3">
          <Checkbox
            id="consent-tier1"
            checked={tier1Accepted}
            onCheckedChange={(checked) => setTier1Accepted(checked === true)}
            className="mt-0.5 size-5"
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="consent-tier1" className="font-semibold">
              {t('tier1_label')}
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {tier1Copy.canonicalText}
            </p>
          </div>
        </div>

        <div className="flex items-start justify-between gap-4 rounded-lg border border-dashed p-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="consent-tier2" className="font-semibold">
              {t('tier2_label')}
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {tier2Copy.canonicalText}
            </p>
          </div>
          <Switch
            id="consent-tier2"
            dir={dir}
            checked={tier2OptIn}
            onCheckedChange={setTier2OptIn}
          />
        </div>

        {errorMessage && (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage}
          </p>
        )}
      </CardContent>

      <CardFooter>
        <Button
          type="button"
          size="lg"
          disabled={!canSubmit}
          onClick={handleSubmit}
          className="min-h-11 w-full"
        >
          {isPending ? t('saving') : t('submit')}
        </Button>
      </CardFooter>
    </Card>
  );
}
