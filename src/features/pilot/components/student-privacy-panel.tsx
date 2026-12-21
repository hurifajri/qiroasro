'use client';

import { ShieldOffIcon, Trash2Icon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getLocaleDir } from '@/i18n/locale';
import { useRouter } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';

import {
  deleteStudentAccountAction,
  revokeTier1ConsentAction,
  toggleTier2ConsentAction,
} from '../services/student-actions';
import type { ConsentCopyItem } from '../services/student-portal';

type StudentPrivacyPanelProps = Readonly<{
  hasAdultConfirmation: boolean;
  hasTier1Consent: boolean;
  hasTier2Consent: boolean;
  tier2Copy: ConsentCopyItem;
}>;

export function StudentPrivacyPanel({
  hasAdultConfirmation,
  hasTier1Consent,
  hasTier2Consent,
  tier2Copy,
}: StudentPrivacyPanelProps) {
  const t = useTranslations('pilot_classes.privacy');
  const locale = useLocale() as Locale;
  const dir = getLocaleDir(locale);
  const router = useRouter();
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleToggleTier2 = (enabled: boolean) => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await toggleTier2ConsentAction({ enabled, locale });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      router.refresh();
    });
  };

  const handleRevokeTier1 = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await revokeTier1ConsentAction({
        confirmed: true,
        locale,
      });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      setRevokeOpen(false);
      router.refresh();
    });
  };

  const handleDeleteAccount = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await deleteStudentAccountAction({
        confirmationText: deleteConfirmText,
      });
      if (!result.ok) {
        setErrorMessage(result.error);
        return;
      }
      setDeleteOpen(false);
      router.push('/');
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge variant={hasAdultConfirmation ? 'default' : 'outline'}>
              {t('adult_badge')}:{' '}
              {hasAdultConfirmation ? t('active') : t('inactive')}
            </Badge>
            <Badge variant={hasTier1Consent ? 'default' : 'outline'}>
              {t('tier1_badge')}:{' '}
              {hasTier1Consent ? t('active') : t('inactive')}
            </Badge>
            <Badge variant={hasTier2Consent ? 'secondary' : 'outline'}>
              {t('tier2_badge')}:{' '}
              {hasTier2Consent ? t('active') : t('inactive')}
            </Badge>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="privacy-tier2-switch" className="font-semibold">
                {t('tier2_toggle_label')}
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {tier2Copy.canonicalText}
              </p>
            </div>
            <Switch
              id="privacy-tier2-switch"
              dir={dir}
              checked={hasTier2Consent}
              disabled={isPending}
              onCheckedChange={handleToggleTier2}
            />
          </div>

          {errorMessage && (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage}
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">
            {t('danger_title')}
          </CardTitle>
          <CardDescription>{t('danger_description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row">
          <Dialog open={revokeOpen} onOpenChange={setRevokeOpen}>
            <DialogTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="lg"
                disabled={!hasTier1Consent}
                className="min-h-11 flex-1"
              >
                <ShieldOffIcon className="size-4" />
                {t('revoke_tier1_button')}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('revoke_dialog_title')}</DialogTitle>
                <DialogDescription>
                  {t('revoke_dialog_description')}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRevokeOpen(false)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isPending}
                  onClick={handleRevokeTier1}
                >
                  {isPending ? t('processing') : t('revoke_confirm')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
            <DialogTrigger asChild>
              <Button
                type="button"
                variant="destructive"
                size="lg"
                className="min-h-11 flex-1"
              >
                <Trash2Icon className="size-4" />
                {t('delete_account_button')}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t('delete_dialog_title')}</DialogTitle>
                <DialogDescription>
                  {t('delete_dialog_description')}
                </DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-2">
                <Label htmlFor="delete-confirm-input">
                  {t('delete_type_prompt')}
                </Label>
                <Input
                  id="delete-confirm-input"
                  value={deleteConfirmText}
                  onChange={(event) => setDeleteConfirmText(event.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                />
              </div>
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDeleteOpen(false)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isPending || deleteConfirmText !== 'DELETE'}
                  onClick={handleDeleteAccount}
                >
                  {isPending ? t('processing') : t('delete_confirm')}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>
    </div>
  );
}
