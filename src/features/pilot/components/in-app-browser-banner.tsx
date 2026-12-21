'use client';

import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';

import {
  buildAndroidChromeIntentUrl,
  detectInAppBrowser,
  type InAppBrowserDetection,
} from '../lib/in-app-browser';

type InAppBrowserBannerProps = Readonly<{
  showMicFallback?: boolean;
}>;

const DEFAULT_DETECTION: InAppBrowserDetection = {
  isInApp: false,
  appName: null,
  platform: 'other',
};

function subscribeNoop(): () => void {
  return () => {
    /* userAgent and location snapshot do not emit change events */
  };
}

function getClientUserAgent(): string {
  return navigator.userAgent;
}

function getServerUserAgent(): string {
  return '';
}

function getClientHref(): string {
  return window.location.href;
}

function getServerHref(): string {
  return '';
}

export function InAppBrowserBanner({
  showMicFallback = false,
}: InAppBrowserBannerProps) {
  const t = useTranslations('pilot_classes.in_app');
  const userAgent = useSyncExternalStore(
    subscribeNoop,
    getClientUserAgent,
    getServerUserAgent,
  );
  const currentUrl = useSyncExternalStore(
    subscribeNoop,
    getClientHref,
    getServerHref,
  );
  const detection = userAgent
    ? detectInAppBrowser(userAgent)
    : DEFAULT_DETECTION;
  const [isCopied, setIsCopied] = useState(false);

  if (!detection.isInApp && !showMicFallback) {
    return null;
  }

  const chromeIntentUrl =
    detection.platform === 'android'
      ? buildAndroidChromeIntentUrl(currentUrl)
      : null;

  const handleCopy = async () => {
    const urlToCopy = currentUrl || window.location.href;
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(urlToCopy);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
      return;
    }
    window.prompt(t('copy_link'), urlToCopy);
  };

  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground"
    >
      <div className="flex items-start gap-3">
        <AlertTriangleIcon className="mt-0.5 size-5 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="flex flex-col gap-1">
          <p className="font-semibold">
            {showMicFallback ? t('mic_title') : t('title')}
          </p>
          <p className="text-muted-foreground">
            {showMicFallback ? t('mic_description') : t('description')}
          </p>
          {detection.platform === 'ios' && (
            <p className="text-xs text-muted-foreground">{t('ios_hint')}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {chromeIntentUrl && (
          <Button asChild size="lg" className="min-h-11 flex-1 sm:flex-none">
            <a href={chromeIntentUrl}>
              <ExternalLinkIcon className="size-4" />
              {t('open_in_chrome')}
            </a>
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={handleCopy}
          className="min-h-11 flex-1 sm:flex-none"
        >
          {isCopied ? (
            <CheckIcon className="size-4" />
          ) : (
            <CopyIcon className="size-4" />
          )}
          {isCopied ? t('copied') : t('copy_link')}
        </Button>
      </div>
    </div>
  );
}
