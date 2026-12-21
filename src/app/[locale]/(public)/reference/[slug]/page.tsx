import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import { CURRICULUM_TOPICS } from '@/features/reference/lib/curriculum';
import { getTopicReferenceDetails } from '@/features/reference/services/reference';
import { getAlternateLanguages, getLocalePath } from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';

import { TopicReferenceSupplement } from '../_components/topic-reference-supplement';

type PageProps = Readonly<{
  params: Promise<{ locale: string; slug: string }>;
}>;

export function generateStaticParams() {
  return CURRICULUM_TOPICS.filter(
    (topic) => topic.available && topic.slug !== 'mad',
  ).map((topic) => ({
    slug: topic.slug,
  }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale, slug } = await params;
  const topic = CURRICULUM_TOPICS.find((t) => t.slug === slug);
  if (!topic) return {};

  const t = await getTranslations({ locale });
  const path = `/reference/${slug}`;

  return {
    title: t(topic.titleKey),
    description: t(topic.subtitleKey),
    alternates: {
      canonical: getLocalePath(path, locale as Locale),
      languages: getAlternateLanguages(path),
    },
  };
}

async function loadReferenceContent(
  slug: string,
  locale: string,
): Promise<React.ComponentType | null> {
  try {
    const mod = (await import(`../_contents/${slug}/${locale}.mdx`)) as {
      default: React.ComponentType;
    };
    return mod.default;
  } catch {
    return null;
  }
}

export default async function ReferenceSlugPage({ params }: PageProps) {
  const { locale, slug } = await params;

  const topic = CURRICULUM_TOPICS.find((t) => t.slug === slug);
  if (!topic?.available) notFound();

  const [sections, Content] = await Promise.all([
    getTopicReferenceDetails(slug),
    loadReferenceContent(slug, locale),
  ]);

  if (!Content && sections.length === 0) {
    notFound();
  }

  return (
    <div className="w-full min-w-0">
      {Content && <Content />}
      {sections.length > 0 && <TopicReferenceSupplement sections={sections} />}
    </div>
  );
}
