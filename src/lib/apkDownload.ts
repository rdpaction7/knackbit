import { Capacitor } from '@capacitor/core';
import { getSkillSwapConfig, isConfiguredValue } from '@/src/lib/appConfig';

const APP_WRAPPER_PARAM_SESSION_KEY = 'ss_android_app_param_wrapper';

/**
 * Detects whether the user is running inside a native Capacitor app or an
 * Android Web-to-APK wrapper vs a normal web browser.
 * Normal Chrome on Android / Safari / Desktop browsers return false.
 */
export function isInsideAndroidAppWrapper(): boolean {
  if (Capacitor.isNativePlatform()) {
    return true;
  }

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }

  try {
    // Clear legacy buggy flag that could have been set by @capacitor/core web global
    window.sessionStorage?.removeItem('ss_inside_android_apk_wrapper');
  } catch {
    // ignore storage errors
  }

  try {
    const search = new URLSearchParams(window.location.search || '');
    const appParam = (search.get('app') || search.get('source') || '').toLowerCase();
    const inAppParam = (search.get('inApp') || search.get('webview') || '').toLowerCase();
    if (
      appParam === 'android' ||
      appParam === 'apk' ||
      inAppParam === '1' ||
      inAppParam === 'true'
    ) {
      try {
        window.sessionStorage?.setItem(APP_WRAPPER_PARAM_SESSION_KEY, '1');
      } catch {
        // ignore storage errors
      }
      return true;
    }
    if (window.sessionStorage?.getItem(APP_WRAPPER_PARAM_SESSION_KEY) === '1') {
      return true;
    }
  } catch {
    // ignore storage / URL parsing errors
  }

  const ua = navigator.userAgent || '';

  // 1. Android WebView specific markers (absent in regular Chrome/Firefox/Safari)
  const isAndroidWebViewUa =
    /;\s*wv\b|\bwv\)/i.test(ua) ||
    (/Android/i.test(ua) && /Version\/[0-9.]+\s+Chrome\//i.test(ua));

  // 2. Web-to-APK & hybrid app user-agent tokens
  const isWrapperUa =
    /(WebToApk|Website2APK|WebIntoApp|AppGeyser|Median|GoNative|Cordova|Crosswalk)/i.test(ua);

  // 3. Android app referrer (TWA / Android WebView launches)
  const referrer = (typeof document !== 'undefined' ? document.referrer : '') || '';
  const hasAndroidAppReferrer = referrer.toLowerCase().startsWith('android-app://');

  // 4. Native Android / Web-to-APK JavaScript bridge globals
  // Note: Never check `win.Capacitor` by existence alone because `@capacitor/core`
  // attaches a web `window.Capacitor` stub on every browser visit. Native Capacitor
  // is handled above via `Capacitor.isNativePlatform()` and `win.androidBridge`.
  const win = window as unknown as Record<string, unknown>;
  const hasNativeBridge = Boolean(
    win.androidBridge ||
      win.Android ||
      win.AndroidInterface ||
      win.WebToApk ||
      win.Website2APK ||
      win.website2apk ||
      win.Median ||
      win.gonative ||
      win.ReactNativeWebView ||
      win.cordova
  );

  return Boolean(
    isAndroidWebViewUa ||
      isWrapperUa ||
      hasAndroidAppReferrer ||
      hasNativeBridge
  );
}

function resolveApkProxyUrl(): string {
  const cfg = getSkillSwapConfig();
  if (isConfiguredValue(cfg.renderServerUrl)) {
    const base = cfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}/api/download/apk`;
    }
  }
  return '/api/download/apk';
}

function triggerInvisibleIframeDownload(url: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  const cleanup = () => {
    iframe.removeEventListener('load', cleanup);
    if (iframe.isConnected) iframe.remove();
  };
  iframe.addEventListener('load', () => setTimeout(cleanup, 4000), { once: true });
  iframe.src = url;
  document.body.appendChild(iframe);
  setTimeout(cleanup, 60000);
}

/**
 * Downloads the SkillSwap Android APK exclusively through our first-party proxy
 * (/api/download/apk) via a hidden download frame. Users never get redirected,
 * never leave SkillSwapPage, and never see the upstream source link.
 */
export async function downloadSkillSwapApk(): Promise<{ proxied: true }> {
  const proxyUrl = resolveApkProxyUrl();
  const requestUrl = `${proxyUrl}?file=skillswap.apk`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);
  try {
    const probe = await fetch(requestUrl, {
      method: 'HEAD',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    const ct = (probe.headers.get('content-type') || '').toLowerCase();

    if (!probe.ok || ct.includes('text/html')) {
      throw new Error('SkillSwap Android APK package is temporarily unavailable.');
    }

    triggerInvisibleIframeDownload(requestUrl);
    return { proxied: true };
  } finally {
    clearTimeout(timeoutId);
  }
}
