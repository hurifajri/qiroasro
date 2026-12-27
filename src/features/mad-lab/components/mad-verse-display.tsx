'use client';

import { useTranslations } from 'next-intl';
import { Fragment, type MouseEvent, useMemo } from 'react';

import { cn } from '@/lib/utils';

import {
  buildMushafAyahs,
  formatAyahMarker,
  getMushafSurahMeta,
  MAD_SEGMENT_TEXT_COLOR,
  MUSHAF_FONT_CLASS,
  type MushafFontId,
  type MushafWordItem,
  pickNextTargetKeyForWord,
} from '../lib/mushaf-layout';
import type { MadLabAssessTarget, MadZone } from '../types';

type MadVerseDisplayProps = Readonly<{
  verseKey: string;
  surahName: string;
  ayahRange: string;
  arabicTextNormalized: string;
  words: readonly string[];
  targets: readonly MadLabAssessTarget[];
  zoneByTargetKey: Readonly<Record<string, MadZone>>;
  selectedTargetKey: string | null;
  activeTargetKey: string | null;
  mushafFont: MushafFontId;
  onSelectTarget?: (targetKey: string) => void;
}>;

const WAQF_ONLY_SIGNS = new Set(['ۚ', 'ۖ', 'ۗ', 'ۘ', 'ۙ', 'ۛ', 'ۜ']);

function isStandaloneWaqfSign(wordText: string): boolean {
  return WAQF_ONLY_SIGNS.has(wordText.trim());
}

type MushafWordSegmentsProps = Readonly<{
  word: MushafWordItem;
  zoneByTargetKey: Readonly<Record<string, MadZone>>;
  selectedTargetKey: string | null;
  activeTargetKey: string | null;
}>;

function MushafWordSegments({
  word,
  zoneByTargetKey,
  selectedTargetKey,
  activeTargetKey,
}: MushafWordSegmentsProps) {
  return (
    <>
      {word.segments.map((segment, segIdx) => {
        if (segment.kind === 'plain') {
          return <Fragment key={`p-${segIdx}`}>{segment.text}</Fragment>;
        }
        const zone = zoneByTargetKey[segment.targetKey];
        const isSegSelected =
          selectedTargetKey === segment.targetKey ||
          activeTargetKey === segment.targetKey;
        if (!zone && !isSegSelected) {
          return <Fragment key={`p-${segIdx}`}>{segment.text}</Fragment>;
        }
        return (
          <span
            key={`${segment.targetKey}-${segIdx}`}
            data-target-key={segment.targetKey}
            className={cn(
              zone && MAD_SEGMENT_TEXT_COLOR[zone],
              isSegSelected && 'underline decoration-2 underline-offset-8',
            )}
          >
            {segment.text}
          </span>
        );
      })}
    </>
  );
}

type MushafWordButtonProps = Readonly<{
  word: MushafWordItem;
  zoneByTargetKey: Readonly<Record<string, MadZone>>;
  selectedTargetKey: string | null;
  activeTargetKey: string | null;
  onSelectTarget?: (targetKey: string) => void;
}>;

function MushafWordButton({
  word,
  zoneByTargetKey,
  selectedTargetKey,
  activeTargetKey,
  onSelectTarget,
}: MushafWordButtonProps) {
  const hasSelected =
    selectedTargetKey !== null && word.targetKeys.includes(selectedTargetKey);
  const hasActive =
    activeTargetKey !== null && word.targetKeys.includes(activeTargetKey);

  function handleClick(event: MouseEvent<HTMLButtonElement>): void {
    const clickedEl = event.target as HTMLElement | null;
    const directKey =
      clickedEl
        ?.closest('[data-target-key]')
        ?.getAttribute('data-target-key') ?? null;
    if (directKey && word.targetKeys.includes(directKey)) {
      onSelectTarget?.(directKey);
      return;
    }
    const nextKey = pickNextTargetKeyForWord(
      word.targetKeys,
      selectedTargetKey,
      zoneByTargetKey,
    );
    if (nextKey) onSelectTarget?.(nextKey);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        'inline cursor-pointer rounded-sm transition-colors hover:bg-amber-900/5 dark:hover:bg-amber-100/10',
        (hasSelected || hasActive) && 'bg-amber-900/10 dark:bg-amber-100/15',
      )}
    >
      <MushafWordSegments
        word={word}
        zoneByTargetKey={zoneByTargetKey}
        selectedTargetKey={selectedTargetKey}
        activeTargetKey={activeTargetKey}
      />
    </button>
  );
}

/**
 * Renders Quranic text as an authentic Uthmani Mushaf view with Surah header,
 * Arabic-Indic ayah-end ornaments, selectable Mushaf fonts, and focused
 * letter-level mad coloring without breaking cursive letter joins.
 */
export function MadVerseDisplay({
  verseKey,
  surahName,
  ayahRange,
  arabicTextNormalized,
  words,
  targets,
  zoneByTargetKey,
  selectedTargetKey,
  activeTargetKey,
  mushafFont,
  onSelectTarget,
}: MadVerseDisplayProps) {
  const t = useTranslations('mad_lab');
  const fontClass = MUSHAF_FONT_CLASS[mushafFont];
  const meta = useMemo(() => getMushafSurahMeta(verseKey), [verseKey]);
  const hasAnalysisResults = Object.keys(zoneByTargetKey).length > 0;
  const isInteractive = Boolean(onSelectTarget) && hasAnalysisResults;
  const ayahs = useMemo(
    () =>
      buildMushafAyahs({
        verseKey,
        words,
        arabicTextNormalized,
        targets,
      }),
    [arabicTextNormalized, targets, verseKey, words],
  );

  return (
    <div className="space-y-4 rounded-xl border border-amber-900/15 bg-amber-50/40 p-5 sm:p-6 dark:border-amber-200/15 dark:bg-muted/20">
      <div className="rounded-lg border border-amber-900/15 bg-background/70 px-4 py-2.5 text-center dark:border-amber-200/15">
        {meta ? (
          <p
            dir="rtl"
            lang="ar"
            className={cn(
              'text-xl font-normal text-foreground sm:text-2xl',
              fontClass,
            )}
          >
            {meta.arabicTitle}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {surahName} · {ayahRange}
        </p>
        {meta && !meta.includesBasmalahAsAyahOne ? (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {t('mushaf.start_from_ayah_one')}
          </p>
        ) : null}
      </div>

      <div
        dir="rtl"
        lang="ar"
        className={cn(
          'text-center text-2xl leading-[2.7] text-foreground sm:text-3xl sm:leading-[2.9]',
          fontClass,
        )}
      >
        {ayahs.map((ayah) => (
          <Fragment key={`ayah-${ayah.ayahNumber}`}>
            {ayah.words.map((word) => {
              const standaloneSign = isStandaloneWaqfSign(word.text);
              if (word.targetKeys.length === 0) {
                return (
                  <Fragment key={`w-${word.wordIndex}`}>
                    <span
                      className={cn(
                        standaloneSign && 'mx-0.5 text-muted-foreground',
                      )}
                    >
                      {word.text}
                    </span>{' '}
                  </Fragment>
                );
              }

              if (!isInteractive) {
                return (
                  <Fragment key={`w-${word.wordIndex}`}>
                    <span>
                      <MushafWordSegments
                        word={word}
                        zoneByTargetKey={zoneByTargetKey}
                        selectedTargetKey={selectedTargetKey}
                        activeTargetKey={activeTargetKey}
                      />
                    </span>{' '}
                  </Fragment>
                );
              }

              return (
                <Fragment key={`w-${word.wordIndex}`}>
                  <MushafWordButton
                    word={word}
                    zoneByTargetKey={zoneByTargetKey}
                    selectedTargetKey={selectedTargetKey}
                    activeTargetKey={activeTargetKey}
                    onSelectTarget={onSelectTarget}
                  />{' '}
                </Fragment>
              );
            })}
            <span
              aria-label={t('mushaf.ayah_aria', { number: ayah.ayahNumber })}
              className="mx-1 inline-flex items-center justify-center text-[0.82em] font-normal text-amber-800 select-none dark:text-amber-300"
            >
              {formatAyahMarker(ayah.ayahNumber, mushafFont)}
            </span>{' '}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
