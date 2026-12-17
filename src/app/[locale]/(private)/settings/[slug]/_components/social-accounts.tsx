'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import type { SocialAccount } from '@/features/user-profile/schemas/settings';
import { getLocaleDir } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';

interface SocialAccountsProps {
  accounts: SocialAccount[];
}

export function SocialAccounts({ accounts }: Readonly<SocialAccountsProps>) {
  const t = useTranslations('settings_page.social');
  const locale = useLocale() as Locale;
  const dir = getLocaleDir(locale);

  const [connectedOverrides, setConnectedOverrides] = useState<
    Record<string, boolean>
  >({});

  const handleToggle = (id: string, connected: boolean) => {
    setConnectedOverrides((prev) => ({ ...prev, [id]: connected }));
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-4">
        <FieldGroup className="gap-4">
          {accounts.map((account) => (
            <Field key={account.id} orientation="horizontal">
              <FieldLabel htmlFor={account.id}>
                {t(account.labelKey)}
              </FieldLabel>
              <Switch
                id={account.id}
                checked={connectedOverrides[account.id] ?? account.connected}
                onCheckedChange={(checked) => handleToggle(account.id, checked)}
                dir={dir}
              />
            </Field>
          ))}
        </FieldGroup>
      </div>
    </div>
  );
}
