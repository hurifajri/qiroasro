import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { getAlternateLanguages, getLocalePath } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';

type MadPageProps = Readonly<{
  params: Promise<{ locale: string }>;
}>;

export async function generateMetadata({
  params,
}: MadPageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'reference_page.categories.mad_rules',
  });

  return {
    title: t('title'),
    description: t('subtitle'),
    alternates: {
      canonical: getLocalePath('/reference/mad', locale as Locale),
      languages: getAlternateLanguages('/reference/mad'),
    },
  };
}

async function loadMadMdx(locale: string): Promise<React.ComponentType> {
  try {
    const mod = (await import(`../_contents/mad/${locale}.mdx`)) as {
      default: React.ComponentType;
    };
    return mod.default;
  } catch {
    const fallback = (await import('../_contents/mad/id.mdx')) as {
      default: React.ComponentType;
    };
    return fallback.default;
  }
}

export default async function ReferenceMadPage({ params }: MadPageProps) {
  const { locale } = await params;
  const Content = await loadMadMdx(locale);

  return (
    <div className="w-full min-w-0">
      <Content />
    </div>
  );
}
