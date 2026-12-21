import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { NextIntlClientProvider } from 'next-intl';
import { type ComponentType, createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { StudentFeedbackCard } from '@/features/pilot/components/student-feedback-card';
import {
  classifyStudentItemFeedback,
  getSessionCheckReferenceUrl,
} from '@/features/pilot/lib/student-feedback';
import type { StudentTeacherReview } from '@/features/pilot/services/student-portal';
import {
  getFocusCategory,
  resolveFocusNodeId,
} from '@/features/tajweed-graph/lib/focus-node';
import { MAD_REFERENCE_ANCHORS } from '@/lib/tajwid-links';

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

void test('classifyStudentItemFeedback never maps not_assessed or unsure to ok', () => {
  assert.equal(
    classifyStudentItemFeedback({
      state: 'not_assessed',
      verdict: 'not_assessed',
      differsFromProfile: null,
    }),
    'not_assessed',
  );
  assert.equal(
    classifyStudentItemFeedback({
      state: 'not_assessed',
      verdict: 'ok',
      differsFromProfile: false,
    }),
    'not_assessed',
  );
  assert.equal(
    classifyStudentItemFeedback({
      state: 'unsure',
      verdict: 'unsure',
      differsFromProfile: null,
    }),
    'unsure',
  );
  assert.equal(
    classifyStudentItemFeedback({
      state: 'assessed',
      verdict: 'ok',
      differsFromProfile: true,
    }),
    'valid_differs_from_class',
  );
  assert.equal(
    classifyStudentItemFeedback({
      state: 'assessed',
      verdict: 'ok',
      differsFromProfile: false,
    }),
    'ok',
  );
  assert.equal(
    classifyStudentItemFeedback({
      state: 'assessed',
      verdict: 'ok',
      differsFromProfile: null,
    }),
    'ok',
  );
  for (const verdict of [
    'short',
    'long',
    'invalid_length',
    'makhraj_error',
    'sifat_error',
  ] as const) {
    assert.equal(
      classifyStudentItemFeedback({
        state: 'assessed',
        verdict,
        differsFromProfile: false,
      }),
      'needs_improvement',
    );
  }

  assert.equal(
    getSessionCheckReferenceUrl('muttasil_consistency'),
    '/reference/mad#taswiyyah-consistency',
  );
  assert.equal(
    getSessionCheckReferenceUrl('hierarchy_munfasil_le_muttasil'),
    '/reference/mad#munfasil-le-muttasil',
  );
  assert.equal(
    getSessionCheckReferenceUrl('hierarchy_layyin_le_arid'),
    '/reference/mad#layyin-le-arid',
  );
});

void test('StudentFeedbackCard renders distinct statuses and deep links', () => {
  const enPage = JSON.parse(
    readFileSync(
      path.join(process.cwd(), 'src/i18n/locales/en/page.json'),
      'utf8',
    ),
  ) as Record<string, unknown>;

  const review: StudentTeacherReview = {
    id: 'rev-1',
    submittedAt: '2026-12-22T00:00:00.000Z',
    overallNote: 'Synthetic summary',
    hasVoiceNote: false,
    items: [
      {
        targetItemId: 't-ok',
        label: 'Target OK',
        targetSurfaceText: '\u0628\u0627\u062a',
        wordIndex: 0,
        targetType: 'mad',
        ruleCode: 'mad_thabii',
        state: 'assessed',
        perceivedHarakat: 2,
        verdict: 'ok',
        differsFromProfile: false,
        classStandardHarakat: null,
        feedbackStatus: 'ok',
        referenceUrl: '/reference/mad#mad-thabii',
      },
      {
        targetItemId: 't-diff',
        label: 'Target Differs',
        targetSurfaceText: '\u062a\u0627\u0628',
        wordIndex: 1,
        targetType: 'mad',
        ruleCode: 'mad_wajib_muttasil',
        state: 'assessed',
        perceivedHarakat: 4,
        verdict: 'ok',
        differsFromProfile: true,
        classStandardHarakat: 5,
        feedbackStatus: 'valid_differs_from_class',
        referenceUrl: '/reference/mad#mad-wajib-muttasil',
      },
      {
        targetItemId: 't-makhraj',
        label: 'Target Makhraj',
        targetSurfaceText: '\u062c\u0627\u0645',
        wordIndex: 2,
        targetType: 'makhraj_sifat',
        ruleCode: 'makhraj_jauf',
        state: 'assessed',
        perceivedHarakat: null,
        verdict: 'makhraj_error',
        differsFromProfile: null,
        classStandardHarakat: null,
        feedbackStatus: 'needs_improvement',
        referenceUrl: '/playground?view=all&focus=makhraj_jauf',
      },
      {
        targetItemId: 't-na',
        label: 'Target Untouched',
        targetSurfaceText: '\u062f\u0627\u0631',
        wordIndex: 3,
        targetType: 'makhraj_sifat',
        ruleCode: 'sifat_qalqalah',
        state: 'not_assessed',
        perceivedHarakat: null,
        verdict: 'not_assessed',
        differsFromProfile: null,
        classStandardHarakat: null,
        feedbackStatus: 'not_assessed',
        referenceUrl: '/playground?view=all&focus=sifat_qalqalah',
      },
    ],
    sessionChecks: [
      {
        checkCode: 'hierarchy_munfasil_le_muttasil',
        derivedVerdict: 'violated',
        referenceUrl: '/reference/mad#munfasil-le-muttasil',
      },
    ],
    manualNotes: [],
  };

  const IntlProvider = NextIntlClientProvider as ComponentType<
    Readonly<{
      locale: string;
      timeZone: string;
      messages: Record<string, unknown>;
      children?: ReactNode;
    }>
  >;

  const html = renderToStaticMarkup(
    createElement(
      IntlProvider,
      {
        locale: 'en',
        timeZone: 'UTC',
        messages: { pilot_classes: enPage.pilot_classes },
      },
      createElement(StudentFeedbackCard, {
        submissionId: '11111111-1111-4111-8111-111111111111',
        review,
      }),
    ),
  );

  assert.ok(html.includes('data-feedback-status="valid_differs_from_class"'));
  assert.ok(html.includes('Valid, differs from class standard'));
  assert.ok(html.includes('data-feedback-status="not_assessed"'));
  assert.ok(html.includes('Not Assessed'));
  assert.ok(html.includes('/reference/mad#mad-wajib-muttasil'));
  assert.ok(html.includes('/reference/mad#munfasil-le-muttasil'));
  assert.ok(html.includes('/playground?view=all&amp;focus=makhraj_jauf'));
  assert.ok(html.includes('/playground?view=all&amp;focus=sifat_qalqalah'));
});

void test('resolveFocusNodeId maps makhraj and sifat focus params accurately', () => {
  const data = {
    articulationPoints: [{ id: 1, areaId: 1, slug: 'jauf', sortOrder: 1 }],
    traits: [
      {
        id: 7,
        groupId: 2,
        slug: 'qalqalah',
        isMiddleTrait: false,
        sortOrder: 7,
      },
    ],
  };

  assert.equal(resolveFocusNodeId('makhraj_jauf', data), 'point-1');
  assert.equal(resolveFocusNodeId('sifat_qalqalah', data), 'trait-7');
  assert.equal(resolveFocusNodeId('mad_thabii', data), null);
  assert.equal(resolveFocusNodeId('makhraj_missing', data), null);
  assert.equal(resolveFocusNodeId(null, data), null);
  assert.equal(getFocusCategory('makhraj_jauf'), 'articulation');
  assert.equal(getFocusCategory('sifat_qalqalah'), 'trait');
  assert.equal(getFocusCategory('mad_lazim'), null);
});

void test('all 5 /reference/mad MDX files contain every required explicit anchor id', () => {
  const requiredAnchors = [
    ...Object.values(MAD_REFERENCE_ANCHORS),
    'tempo-adaptive-harakat',
    'taswiyyah-consistency',
    'munfasil-le-muttasil',
    'layyin-le-arid',
  ];

  for (const locale of ['id', 'en', 'tr', 'ms', 'ar'] as const) {
    const filePath = path.join(
      process.cwd(),
      `src/app/[locale]/(public)/reference/_contents/mad/${locale}.mdx`,
    );
    const content = readFileSync(filePath, 'utf8');
    for (const anchor of requiredAnchors) {
      assert.equal(
        content.includes(`id="${anchor}"`),
        true,
        `Missing id="${anchor}" in reference/_contents/mad/${locale}.mdx`,
      );
    }
  }
});

void test('pilot_classes and pilot_teach maintain 5-locale key parity after Step 5', () => {
  const locales = ['en', 'id', 'tr', 'ms', 'ar'] as const;
  for (const namespace of ['pilot_classes', 'pilot_teach'] as const) {
    const keySets = locales.map((locale) => {
      const json = JSON.parse(
        readFileSync(
          path.join(process.cwd(), `src/i18n/locales/${locale}/page.json`),
          'utf8',
        ),
      ) as Record<string, unknown>;
      assert.ok(json[namespace], `Missing ${namespace} in ${locale}/page.json`);
      return { locale, keys: flattenKeys(json[namespace]) };
    });

    const baseline = keySets[0];
    for (const current of keySets.slice(1)) {
      assert.deepEqual(
        current.keys,
        baseline.keys,
        `${namespace} key mismatch between ${baseline.locale} and ${current.locale}`,
      );
    }
  }
});
