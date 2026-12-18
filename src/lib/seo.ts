import type { AppPage } from '@/src/components/layout/TopNav';
import {
  SITE_NAME,
  buildStructuredDataJson,
  getSeoForPage,
} from '@/src/lib/seoMeta';

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  const selector = `meta[${attr}="${key}"]`;
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  if (el.getAttribute('content') !== content) {
    el.setAttribute('content', content);
  }
}

function syncCanonical(href: string | null) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!href) {
    if (link) link.remove();
    return;
  }
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) {
    link.setAttribute('href', href);
  }
}

function syncStructuredData(page: AppPage) {
  if (typeof document === 'undefined') return;
  let script = document.getElementById('skillswap-ld-json') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'skillswap-ld-json';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  const nextJson = buildStructuredDataJson(page);
  if (script.textContent !== nextJson) {
    script.textContent = nextJson;
  }
}

export function applyPageSeo(page: AppPage, options?: { forceNoIndex?: boolean }) {
  if (typeof document === 'undefined') return;
  const meta = getSeoForPage(page);
  const noIndex = Boolean(options?.forceNoIndex) || !meta.indexable;
  const robotsValue = noIndex ? 'noindex, nofollow, noarchive' : meta.robots;

  if (document.title !== meta.title) {
    document.title = meta.title;
  }

  upsertMeta('name', 'description', meta.description);
  upsertMeta('name', 'robots', robotsValue);
  syncCanonical(noIndex ? null : meta.canonicalUrl);

  upsertMeta('property', 'og:type', meta.ogType);
  upsertMeta('property', 'og:site_name', SITE_NAME);
  upsertMeta('property', 'og:locale', 'en_US');
  upsertMeta('property', 'og:url', meta.canonicalUrl);
  upsertMeta('property', 'og:title', meta.title);
  upsertMeta('property', 'og:description', meta.description);
  upsertMeta('property', 'og:image', meta.ogImage);
  upsertMeta('property', 'og:image:secure_url', meta.ogImage);
  upsertMeta('property', 'og:image:type', 'image/jpeg');
  upsertMeta('property', 'og:image:width', '1200');
  upsertMeta('property', 'og:image:height', '630');
  upsertMeta('property', 'og:image:alt', meta.ogImageAlt);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:url', meta.canonicalUrl);
  upsertMeta('name', 'twitter:title', meta.title);
  upsertMeta('name', 'twitter:description', meta.description);
  upsertMeta('name', 'twitter:image', meta.ogImage);
  upsertMeta('name', 'twitter:image:alt', meta.ogImageAlt);

  syncStructuredData(page);
}
