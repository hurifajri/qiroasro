export type InAppBrowserApp =
  'whatsapp' | 'instagram' | 'facebook' | 'line' | 'webview';

export type DetectedPlatform = 'ios' | 'android' | 'other';

export type InAppBrowserDetection = Readonly<{
  isInApp: boolean;
  appName: InAppBrowserApp | null;
  platform: DetectedPlatform;
}>;

export const PENDING_INVITE_STORAGE_KEY = 'qiroasro_pending_invite';

function detectPlatform(ua: string): DetectedPlatform {
  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  return 'other';
}

export function detectInAppBrowser(userAgent: string): InAppBrowserDetection {
  const platform = detectPlatform(userAgent);

  if (/whatsapp/i.test(userAgent)) {
    return { isInApp: true, appName: 'whatsapp', platform };
  }
  if (/instagram/i.test(userAgent)) {
    return { isInApp: true, appName: 'instagram', platform };
  }
  if (/fban|fbav|fb_iab|fb4a/i.test(userAgent)) {
    return { isInApp: true, appName: 'facebook', platform };
  }
  if (/\bline\//i.test(userAgent)) {
    return { isInApp: true, appName: 'line', platform };
  }

  const isAndroidWebView =
    platform === 'android' && /;\s*wv\)/i.test(userAgent);
  const isIosWebView =
    platform === 'ios' &&
    /applewebkit/i.test(userAgent) &&
    !/safari|crios|fxios|edgios/i.test(userAgent);

  if (isAndroidWebView || isIosWebView) {
    return { isInApp: true, appName: 'webview', platform };
  }

  return { isInApp: false, appName: null, platform };
}

/** Builds an Android Chrome Intent URL for `https:` URLs; returns null otherwise. */
export function buildAndroidChromeIntentUrl(currentUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(currentUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') {
    return null;
  }

  const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
  return `intent://${hostAndPath}#Intent;scheme=https;package=com.android.chrome;end`;
}
