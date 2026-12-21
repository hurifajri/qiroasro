import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { selectPreferredRecordingMimeType } from '@/features/pilot/lib/audio-recorder';
import {
  buildAndroidChromeIntentUrl,
  detectInAppBrowser,
} from '@/features/pilot/lib/in-app-browser';
import {
  downsampleFloat32,
  encodePcm16MonoWav,
} from '@/features/pilot/lib/wav-encoder';
import { LOCALES } from '@/i18n/config';

function collectKeys(obj: unknown, prefix = ''): string[] {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      keys.push(...collectKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys.sort((a, b) => a.localeCompare(b));
}

void test('in-app browser detection and Android Chrome intent URL', async (t) => {
  await t.test(
    'detects WhatsApp, Instagram, Facebook, LINE, and WebViews',
    () => {
      assert.deepEqual(
        detectInAppBrowser(
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36 WhatsApp/2.24.20',
        ),
        { isInApp: true, appName: 'whatsapp', platform: 'android' },
      );
      assert.deepEqual(
        detectInAppBrowser(
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 WhatsApp/24.20',
        ),
        { isInApp: true, appName: 'whatsapp', platform: 'ios' },
      );
      assert.deepEqual(
        detectInAppBrowser('Mozilla/5.0 (iPhone) Instagram 340.0'),
        { isInApp: true, appName: 'instagram', platform: 'ios' },
      );
      assert.deepEqual(
        detectInAppBrowser('Mozilla/5.0 (Linux; Android 13; wv) FBAN/FBIOS'),
        { isInApp: true, appName: 'facebook', platform: 'android' },
      );
      assert.deepEqual(
        detectInAppBrowser('Mozilla/5.0 (Linux; Android 13) Line/14.0'),
        { isInApp: true, appName: 'line', platform: 'android' },
      );
    },
  );

  await t.test('does not flag regular Chrome or Safari browsers', () => {
    assert.equal(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ).isInApp,
      false,
    );
    assert.equal(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ).isInApp,
      false,
    );
  });

  await t.test('builds Android Chrome intent URL only for https links', () => {
    assert.equal(
      buildAndroidChromeIntentUrl(
        'https://qiroasro.app/id/classes?invite=ABC123',
      ),
      'intent://qiroasro.app/id/classes?invite=ABC123#Intent;scheme=https;package=com.android.chrome;end',
    );
    assert.equal(
      buildAndroidChromeIntentUrl('http://localhost:3000/classes'),
      null,
    );
    assert.equal(buildAndroidChromeIntentUrl('not-a-url'), null);
  });
});

void test('WAV encoder and MIME priority fallback', async (t) => {
  await t.test(
    'downsamples 48kHz to 16kHz and encodes valid PCM16 mono WAV under 1 MB for 30s',
    () => {
      const down = downsampleFloat32(new Float32Array(48_000), 48_000, 16_000);
      assert.equal(down.length, 16_000);

      // 30 seconds at 48 kHz -> 16 kHz mono PCM16 => 44 + 480,000 * 2 = 960,044 bytes (< 1 MB).
      const samples30s = new Float32Array(48_000 * 30);
      const wav = encodePcm16MonoWav(samples30s, 48_000, 16_000);
      assert.equal(wav.byteLength, 44 + 16_000 * 30 * 2);
      assert.ok(wav.byteLength < 1_000_000);

      const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
      assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
      assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
      assert.equal(view.getUint16(20, true), 1); // PCM
      assert.equal(view.getUint16(22, true), 1); // mono
      assert.equal(view.getUint32(24, true), 16_000); // sample rate
      assert.equal(view.getUint16(34, true), 16); // bits per sample
    },
  );

  await t.test(
    'prefers MP4/AAC, falls back to WebM/Ogg, then null for WAV fallback',
    () => {
      assert.equal(
        selectPreferredRecordingMimeType(
          (m) => m === 'audio/mp4' || m === 'audio/webm',
        ),
        'audio/mp4',
      );
      assert.equal(
        selectPreferredRecordingMimeType((m) => m === 'audio/webm;codecs=opus'),
        'audio/webm;codecs=opus',
      );
      assert.equal(
        selectPreferredRecordingMimeType(() => false),
        null,
      );
    },
  );
});

void test('pilot_classes i18n keys match identically across all 5 locales', async (t) => {
  await t.test('all locales share identical pilot_classes key sets', () => {
    const base = JSON.parse(
      readFileSync(
        path.resolve(process.cwd(), 'src/i18n/locales/en/page.json'),
        'utf8',
      ),
    ) as { pilot_classes?: unknown };
    assert.ok(base.pilot_classes, 'Missing pilot_classes in en/page.json');
    const baseKeys = collectKeys(base.pilot_classes);

    for (const locale of LOCALES) {
      const content = JSON.parse(
        readFileSync(
          path.resolve(process.cwd(), `src/i18n/locales/${locale}/page.json`),
          'utf8',
        ),
      ) as { pilot_classes?: unknown };
      assert.ok(
        content.pilot_classes,
        `Missing pilot_classes in ${locale}/page.json`,
      );
      assert.deepEqual(
        collectKeys(content.pilot_classes),
        baseKeys,
        `Key mismatch in ${locale}/page.json`,
      );
    }
  });
});
