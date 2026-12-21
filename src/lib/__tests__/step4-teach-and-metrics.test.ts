import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { NextIntlClientProvider } from 'next-intl';
import { type ComponentType, createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ReviewChecklist } from '@/features/pilot/components/review-checklist';
import {
  ACTIVE_IDLE_CUTOFF_MS,
  advanceActiveTimer,
  capReviewDurationSec,
  createActiveTimerState,
  getActiveDurationSeconds,
  MAX_REVIEW_DURATION_SEC,
  recordTimerInteraction,
  updateTimerFlags,
} from '@/features/pilot/lib/active-timer';
import {
  computeMedian,
  computePairAgreementCell,
  type MadRatingPair,
} from '@/features/pilot/lib/agreement-metrics';
import { computeAssignmentCoverage } from '@/features/pilot/lib/assignment-coverage';
import type { ReviewerAssessTarget } from '@/features/pilot/services/reviews';

function flattenKeys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${k}` : k;
    keys.push(...flattenKeys(v, next));
  }
  return keys.sort((a, b) => a.localeCompare(b));
}

void test('computeAssignmentCoverage strictly ignores role=reference targets', () => {
  const report = computeAssignmentCoverage([
    { role: 'reference', type: 'mad', ruleCode: 'mad_wajib_muttasil' },
    { role: 'reference', type: 'mad', ruleCode: 'mad_wajib_muttasil' },
    { role: 'reference', type: 'mad', ruleCode: 'mad_jaiz_munfasil' },
    { role: 'assess', type: 'mad', ruleCode: 'mad_wajib_muttasil' },
    { role: 'assess', type: 'mad', ruleCode: 'mad_arid_lissukun' },
    { role: 'assess', type: 'mad', ruleCode: 'mad_arid_lissukun' },
    { role: 'assess', type: 'makhraj_sifat', ruleCode: 'makhraj_jauf' },
  ]);

  assert.equal(report.assessTotalCount, 4);
  assert.equal(report.assessMadCount, 3);
  assert.equal(report.assessMakhrajSifatCount, 1);

  const byCode = new Map(report.checks.map((c) => [c.checkCode, c]));
  assert.equal(byCode.get('muttasil_consistency')?.isTestable, false);
  assert.equal(byCode.get('muttasil_consistency')?.assessInstanceCount, 1);
  assert.equal(byCode.get('arid_consistency')?.isTestable, true);
  assert.equal(byCode.get('hierarchy_munfasil_le_muttasil')?.isTestable, false);
  assert.equal(byCode.get('hierarchy_layyin_le_arid')?.isTestable, false);
  assert.equal(report.testableCheckCount, 1);
});

void test('active timer pauses on idle/hidden unless playing audio or recording voice note', () => {
  let state = createActiveTimerState(0);

  // Active interaction for 30s -> counts 30s
  state = advanceActiveTimer(state, 30_000);
  assert.equal(getActiveDurationSeconds(state), 30);

  // Advance to 120s without interaction -> caps at 60s idle cutoff
  state = advanceActiveTimer(state, ACTIVE_IDLE_CUTOFF_MS * 2);
  assert.equal(getActiveDurationSeconds(state), 60);

  // Hidden page with no media -> adds 0s
  state = updateTimerFlags(state, 120_000, { isPageVisible: false });
  state = advanceActiveTimer(state, 180_000);
  assert.equal(getActiveDurationSeconds(state), 60);

  // Playing audio while hidden -> MUST count active time
  state = updateTimerFlags(state, 180_000, { isPlayingAudio: true });
  state = advanceActiveTimer(state, 200_000);
  assert.equal(getActiveDurationSeconds(state), 80);

  // Recording voice note while hidden and not playing -> MUST count active time
  state = updateTimerFlags(state, 200_000, {
    isPlayingAudio: false,
    isRecordingVoiceNote: true,
  });
  state = advanceActiveTimer(state, 215_000);
  assert.equal(getActiveDurationSeconds(state), 95);

  // Interaction while visible resets idle window
  state = updateTimerFlags(state, 215_000, {
    isRecordingVoiceNote: false,
    isPageVisible: true,
  });
  state = recordTimerInteraction(state, 215_000);
  state = advanceActiveTimer(state, 230_000);
  assert.equal(getActiveDurationSeconds(state), 110);

  assert.deepEqual(capReviewDurationSec(1800), {
    reviewDurationSec: 1800,
    durationCapped: false,
  });
  assert.deepEqual(capReviewDurationSec(MAX_REVIEW_DURATION_SEC + 123), {
    reviewDurationSec: 1800,
    durationCapped: true,
  });
});

void test('computePairAgreementCell suppresses <10 pairs and computes binary label_gate metrics', () => {
  assert.equal(computeMedian([]), null);
  assert.equal(computeMedian([30, 10, 20]), 20);
  assert.equal(computeMedian([40, 10, 30, 20]), 25);

  const smallPairs: MadRatingPair[] = Array.from({ length: 9 }, () => ({
    ruleCode: 'mad_thabii',
    teacher: {
      state: 'assessed',
      perceivedHarakat: 2,
      truthClass: 'clearly_ok',
    },
    assessor: {
      state: 'assessed',
      perceivedHarakat: 2,
      truthClass: 'clearly_ok',
    },
  }));
  const suppressed = computePairAgreementCell('mad_thabii', smallPairs);
  assert.equal(suppressed.isSuppressed, true);
  assert.equal(suppressed.exactHarakatAgreement, null);
  assert.equal(suppressed.binary, null);

  // 10 assessed pairs + 2 unsure pairs (unsure excluded from agreement, reported in unsureRate)
  const pairs: MadRatingPair[] = [
    ...Array.from({ length: 4 }, () => ({
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'assessed' as const,
        perceivedHarakat: 1,
        truthClass: 'coarse_violation' as const,
      },
      assessor: {
        state: 'assessed' as const,
        perceivedHarakat: 1,
        truthClass: 'coarse_violation' as const,
      },
    })),
    // Teacher clearly_ok vs Assessor gray -> exact truth differs, binary both non-violation (TN)
    {
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'assessed',
        perceivedHarakat: 2,
        truthClass: 'clearly_ok',
      },
      assessor: { state: 'assessed', perceivedHarakat: 3, truthClass: 'gray' },
    },
    ...Array.from({ length: 4 }, () => ({
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'assessed' as const,
        perceivedHarakat: 2,
        truthClass: 'clearly_ok' as const,
      },
      assessor: {
        state: 'assessed' as const,
        perceivedHarakat: 2,
        truthClass: 'clearly_ok' as const,
      },
    })),
    // Disagreement: Teacher coarse_violation vs Assessor gray (FN)
    {
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'assessed',
        perceivedHarakat: 4,
        truthClass: 'coarse_violation',
      },
      assessor: { state: 'assessed', perceivedHarakat: 3, truthClass: 'gray' },
    },
    {
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'unsure',
        perceivedHarakat: null,
        truthClass: 'not_scored',
      },
      assessor: {
        state: 'assessed',
        perceivedHarakat: 2,
        truthClass: 'clearly_ok',
      },
    },
    {
      ruleCode: 'mad_thabii',
      teacher: {
        state: 'assessed',
        perceivedHarakat: 2,
        truthClass: 'clearly_ok',
      },
      assessor: {
        state: 'unsure',
        perceivedHarakat: null,
        truthClass: 'not_scored',
      },
    },
  ];

  const cell = computePairAgreementCell('mad_thabii', pairs);
  assert.equal(cell.isSuppressed, false);
  assert.equal(cell.totalPairCount, 12);
  assert.equal(cell.unsurePairCount, 2);
  assert.equal(cell.unsureRate, 0.1667);
  assert.equal(cell.assessedPairCount, 10);
  assert.equal(cell.exactHarakatAgreement, 0.8);
  assert.equal(cell.truthClassAgreement, 0.8);
  assert.ok(cell.binary);
  assert.equal(cell.binary.tp, 4);
  assert.equal(cell.binary.fn, 1);
  assert.equal(cell.binary.fp, 0);
  assert.equal(cell.binary.tn, 5);
  assert.equal(cell.binary.unweightedKappa, 0.8);
  assert.ok(cell.binary.positiveSpecificAgreement !== null);
  assert.ok(cell.binary.negativeSpecificAgreement !== null);
  assert.ok(cell.binary.gwetsAc1 !== null);

  // Unscored mad rule (mad_arid_lissukun): exact harakat emitted, truth/binary suppressed as null
  const unscoredPairs: MadRatingPair[] = Array.from({ length: 10 }, () => ({
    ruleCode: 'mad_arid_lissukun',
    teacher: {
      state: 'assessed',
      perceivedHarakat: 4,
      truthClass: 'not_scored',
    },
    assessor: {
      state: 'assessed',
      perceivedHarakat: 4,
      truthClass: 'not_scored',
    },
  }));
  const unscoredCell = computePairAgreementCell(
    'mad_arid_lissukun',
    unscoredPairs,
  );
  assert.equal(unscoredCell.isSuppressed, false);
  assert.equal(unscoredCell.exactHarakatAgreement, 1);
  assert.equal(unscoredCell.truthClassAgreement, null);
  assert.equal(unscoredCell.binary, null);
});

void test('ReviewChecklist DOM renders zero expected-value hints or derived verdicts in edit and confirm modes', () => {
  const enPage = JSON.parse(
    readFileSync(
      path.join(process.cwd(), 'src/i18n/locales/en/page.json'),
      'utf8',
    ),
  ) as Record<string, unknown>;

  const targets: readonly ReviewerAssessTarget[] = [
    {
      id: '00000000-0000-4000-8000-000000000001',
      targetKey: 'syn_assess_1',
      type: 'mad',
      ruleCode: 'mad_wajib_muttasil',
      label: 'Synthetic Mad Target',
      wordIndex: 2,
      targetSurfaceText: '\u0628\u0627\u062a',
      textAnchorStart: 0,
      textAnchorEnd: 3,
      orderIndex: 1,
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      targetKey: 'syn_assess_2',
      type: 'makhraj_sifat',
      ruleCode: 'makhraj_jauf',
      label: 'Synthetic Makhraj Target',
      wordIndex: 4,
      targetSurfaceText: '\u062a\u0627\u0628',
      textAnchorStart: 4,
      textAnchorEnd: 7,
      orderIndex: 2,
    },
  ];

  const IntlProvider = NextIntlClientProvider as ComponentType<
    Readonly<{
      locale: string;
      timeZone: string;
      messages: Record<string, unknown>;
      children?: ReactNode;
    }>
  >;

  for (const mode of ['edit', 'confirm'] as const) {
    const html = renderToStaticMarkup(
      createElement(
        IntlProvider,
        {
          locale: 'en',
          timeZone: 'UTC',
          messages: { pilot_teach: enPage.pilot_teach },
        },
        createElement(ReviewChecklist, {
          submissionId: '11111111-1111-4111-8111-111111111111',
          reviewerRole: 'teacher',
          targets,
          initialDraftVoiceNotePresent: false,
          isBlockedByTerms: false,
          isPlayingAudio: false,
          getCurrentAudioTimeMs: () => 0,
          onSubmitReview: () =>
            Promise.resolve({
              ok: true as const,
              data: {
                reviewId: '22222222-2222-4222-8222-222222222222',
                reviewDurationSec: 12,
                durationCapped: false,
              },
            }),
          initialMode: mode,
        }),
      ),
    );

    const forbiddenTokens = [
      'expectedMinHarakat',
      'expectedMaxHarakat',
      'expected_min',
      'expected_max',
      'coarse_violation',
      'clearly_ok',
      'invalid_length',
      'differs_from_profile',
      'muttasil_consistency',
      'hierarchy_munfasil_le_muttasil',
      'text-destructive',
    ];
    for (const token of forbiddenTokens) {
      assert.equal(
        html.includes(token),
        false,
        `Unexpected anchoring/verdict token '${token}' in ${mode} mode HTML`,
      );
    }

    if (mode === 'edit') {
      // Every unselected harakat button 1..7+ must have identical class attributes
      const buttonMatches = [
        ...html.matchAll(
          /<button[^>]*class="([^"]*)"[^>]*>([1-6]|7\+)<\/button>/g,
        ),
      ];
      assert.equal(buttonMatches.length, 7);
      const uniqueClasses = new Set(buttonMatches.map((m) => m[1]));
      assert.equal(
        uniqueClasses.size,
        1,
        'All 7 harakat tap buttons must share identical neutral styling',
      );
    }
  }
});

void test('pilot_teach translations have identical key parity across all 5 locales', () => {
  const locales = ['en', 'id', 'tr', 'ms', 'ar'] as const;
  const keySets = locales.map((locale) => {
    const json = JSON.parse(
      readFileSync(
        path.join(process.cwd(), `src/i18n/locales/${locale}/page.json`),
        'utf8',
      ),
    ) as { pilot_teach?: unknown };
    assert.ok(json.pilot_teach, `Missing pilot_teach in ${locale}/page.json`);
    return { locale, keys: flattenKeys(json.pilot_teach) };
  });

  const baseline = keySets[0];
  for (const current of keySets.slice(1)) {
    assert.deepEqual(
      current.keys,
      baseline.keys,
      `pilot_teach keys mismatch between ${baseline.locale} and ${current.locale}`,
    );
  }
});
