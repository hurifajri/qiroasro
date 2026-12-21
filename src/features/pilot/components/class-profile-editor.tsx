'use client';

import { useTranslations } from 'next-intl';
import { useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { ClassReadingProfile } from '@/features/pilot/schemas/class-profile';
import { updateClassReadingProfileAction } from '@/features/pilot/services/teach-actions';
import { Link } from '@/i18n/navigation';

type ClassProfileEditorProps = Readonly<{
  classId: string;
  classNameLabel: string;
  initialProfile: ClassReadingProfile;
}>;

const MUTTASIL_MUNFASIL_OPTIONS = [null, 4, 5] as const;
const ARID_LAYYIN_OPTIONS = [null, 2, 4, 6] as const;

export function ClassProfileEditor({
  classId,
  classNameLabel,
  initialProfile,
}: ClassProfileEditorProps) {
  const t = useTranslations('pilot_teach');
  const [profile, setProfile] = useState<ClassReadingProfile>(initialProfile);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      const result = await updateClassReadingProfileAction({
        classId,
        profile,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setProfile(result.data);
      setMessage(t('profile.saved_success'));
    });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('profile.title')}
          </h1>
          <p className="text-sm text-muted-foreground">{classNameLabel}</p>
        </div>
        <Button asChild variant="outline" className="min-h-11">
          <Link href="/teach">{t('back_to_dashboard')}</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('profile.card_title')}</CardTitle>
          <CardDescription>{t('profile.description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('profile.muttasil_label')}</p>
            <div className="flex flex-wrap gap-2">
              {MUTTASIL_MUNFASIL_OPTIONS.map((val) => {
                const isSelected = profile.profileMuttasilHarakat === val;
                return (
                  <Button
                    key={`mut-${String(val)}`}
                    type="button"
                    variant={isSelected ? 'default' : 'outline'}
                    className="min-h-11 min-w-16"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setProfile((prev) => ({
                        ...prev,
                        profileMuttasilHarakat: val,
                      }));
                    }}
                  >
                    {val === null ? t('profile.unset') : String(val)}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('profile.munfasil_label')}</p>
            <div className="flex flex-wrap gap-2">
              {MUTTASIL_MUNFASIL_OPTIONS.map((val) => {
                const isSelected = profile.profileMunfasilHarakat === val;
                return (
                  <Button
                    key={`mun-${String(val)}`}
                    type="button"
                    variant={isSelected ? 'default' : 'outline'}
                    className="min-h-11 min-w-16"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setProfile((prev) => ({
                        ...prev,
                        profileMunfasilHarakat: val,
                      }));
                    }}
                  >
                    {val === null ? t('profile.unset') : String(val)}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('profile.arid_label')}</p>
            <div className="flex flex-wrap gap-2">
              {ARID_LAYYIN_OPTIONS.map((val) => {
                const isSelected = profile.profileAridHarakat === val;
                return (
                  <Button
                    key={`arid-${String(val)}`}
                    type="button"
                    variant={isSelected ? 'default' : 'outline'}
                    className="min-h-11 min-w-16"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setProfile((prev) => ({
                        ...prev,
                        profileAridHarakat: val,
                      }));
                    }}
                  >
                    {val === null ? t('profile.unset') : String(val)}
                  </Button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-sm font-medium">{t('profile.layyin_label')}</p>
            <div className="flex flex-wrap gap-2">
              {ARID_LAYYIN_OPTIONS.map((val) => {
                const isSelected = profile.profileLayyinHarakat === val;
                return (
                  <Button
                    key={`lay-${String(val)}`}
                    type="button"
                    variant={isSelected ? 'default' : 'outline'}
                    className="min-h-11 min-w-16"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setProfile((prev) => ({
                        ...prev,
                        profileLayyinHarakat: val,
                      }));
                    }}
                  >
                    {val === null ? t('profile.unset') : String(val)}
                  </Button>
                );
              })}
            </div>
          </div>

          <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
            {t('profile.hierarchy_hint')}
          </p>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {message ? (
            <p role="status" className="text-sm text-foreground">
              {message}
            </p>
          ) : null}
        </CardContent>
        <CardFooter>
          <Button
            type="button"
            disabled={isPending}
            className="min-h-11 w-full sm:w-auto"
            onClick={handleSave}
          >
            {isPending ? t('profile.saving') : t('profile.save')}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
}
