import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { Separator } from '@/components/ui/separator';
import { MOCK_LESSON_PREFERENCES } from '@/features/user-profile/lib/settings-mock-data';

import { Settings } from './_components/settings';
import { Preferences } from './[slug]/_components/preferences';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('settings_page.metadata');

  return {
    title: t('title'),
    description: t('description'),
    robots: { index: false, follow: false },
  };
}

export default async function SettingsPage() {
  const t = await getTranslations('settings_page');

  return (
    <>
      <Settings />
      <div className="hidden md:block">
        <h1 className="mx-auto max-w-3xl pb-3 text-xl font-bold">
          {t('preferences.title')}
        </h1>
        <Separator className="mx-auto mb-6 max-w-3xl" />
        <Preferences lessonPreferences={MOCK_LESSON_PREFERENCES} />
      </div>
    </>
  );
}
