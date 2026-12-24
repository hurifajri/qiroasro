import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import { ReactFlowProvider } from '@xyflow/react';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { Playground } from '@/features/tajweed-graph/components/playground';
import { PlaygroundStoreProvider } from '@/features/tajweed-graph/providers/playground';
import { QuizStoreProvider } from '@/features/tajweed-graph/providers/quiz';
import { getPlaygroundDataOpt } from '@/features/tajweed-graph/queries/tajweed-graph';
import {
  getAlternateLanguages,
  getLocalePath,
  getOgLocale,
} from '@/i18n/locale';
import type { Locale } from '@/i18n/routing';
import { createQueryClient } from '@/lib/query-client';

type PageProps = {
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: 'playground_page.metadata',
  });

  return {
    title: t('title'),
    description: t('description'),
    alternates: {
      canonical: getLocalePath('/playground', locale as Locale),
      languages: getAlternateLanguages('/playground'),
    },
    openGraph: {
      title: t('title'),
      description: t('description'),
      locale: getOgLocale(locale as Locale),
    },
  };
}

export default async function PlaygroundPage({ params }: Readonly<PageProps>) {
  const { locale } = await params;

  const t = await getTranslations({ locale, namespace: 'playground_page' });

  const queryClient = createQueryClient();
  await queryClient.prefetchQuery(getPlaygroundDataOpt());

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <h1 className="sr-only">{t('title')}</h1>
      <PlaygroundStoreProvider>
        <QuizStoreProvider>
          <ReactFlowProvider>
            <Suspense
              fallback={
                <div
                  aria-busy="true"
                  className="h-[calc(100dvh-49px)] w-full animate-pulse bg-muted/20"
                />
              }
            >
              <Playground />
            </Suspense>
          </ReactFlowProvider>
        </QuizStoreProvider>
      </PlaygroundStoreProvider>
    </HydrationBoundary>
  );
}
