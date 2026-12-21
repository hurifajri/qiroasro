import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { getAlternateLanguages, getLocalePath } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';

import { Reference } from './_components/reference';

type PageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const typedLocale = locale as Locale;
  const t = await getTranslations({
    locale,
    namespace: 'reference_page.metadata',
  });

  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: getLocalePath('/reference', typedLocale),
      languages: getAlternateLanguages('/reference'),
    },
  };
}

export default async function ReferencePage({ params }: PageProps) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'reference_page' });

  return (
    <>
      <h1 className="sr-only">{t('title')}</h1>
      <Reference />
    </>
  );
}
