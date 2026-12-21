import type { Metadata } from 'next';
import { connection } from 'next/server';
import { getTranslations } from 'next-intl/server';

import { getLettersDirectoryData } from '@/features/reference/services/reference';
import { getAlternateLanguages, getLocalePath } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';

import { Letters } from './_components/letters';

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'reference_letters_page.metadata',
  });

  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: getLocalePath('/reference/letters', locale as Locale),
      languages: getAlternateLanguages('/reference/letters'),
    },
  };
}

export default async function LettersPage({ params }: PageProps) {
  await connection();
  const { locale } = await params;

  const [t, directory] = await Promise.all([
    getTranslations({
      locale,
      namespace: 'reference_letters_page',
    }),
    getLettersDirectoryData(),
  ]);

  return (
    <>
      <h1 className="sr-only">{t('title')}</h1>
      <Letters
        groups={directory.groups}
        learnedCount={directory.learned}
        totalCount={directory.total}
      />
    </>
  );
}
