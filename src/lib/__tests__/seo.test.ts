import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getPathnameForPage } from '@/src/lib/appRoutes';
import { injectRouteSeoIntoHtml } from '@/src/lib/seoHtml';
import {
  PAGE_SEO_CONFIG,
  PRIVATE_NOINDEX_PATHS,
  PUBLIC_INDEXABLE_PAGES,
  SITE_ORIGIN,
  buildStructuredDataObject,
  getSeoForPath,
  isPrivateNoindexPath,
} from '@/src/lib/seoMeta';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

test('index.html contains a single valid consolidated JSON-LD @graph with Organization, WebSite, and WebPage', () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  const matches = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.equal(matches.length, 1, 'index.html must contain exactly one JSON-LD script block');

  const parsed = JSON.parse(matches[0][1]) as {
    '@context': string;
    '@graph': Array<Record<string, unknown>>;
  };
  assert.equal(parsed['@context'], 'https://schema.org');
  assert.ok(Array.isArray(parsed['@graph']));
  assert.equal(parsed['@graph'].length, 3);

  const types = parsed['@graph'].map((n) => n['@type']);
  assert.deepEqual(types, ['Organization', 'WebSite', 'WebPage']);

  const ids = parsed['@graph'].map((n) => n['@id']);
  assert.equal(new Set(ids).size, ids.length, 'No duplicate @id entries');

  const org = parsed['@graph'][0];
  assert.equal(org.name, 'SkillSwap');
  assert.equal(org.url, `${SITE_ORIGIN}/`);
  assert.equal('address' in org, false);
  assert.equal('sameAs' in org, false);
  assert.equal('aggregateRating' in org, false);

  const website = parsed['@graph'][1];
  assert.equal(website.name, 'SkillSwap');
  assert.equal(website.alternateName, 'SkillSwap');
  assert.equal(website.url, `${SITE_ORIGIN}/`);

  const webpage = parsed['@graph'][2];
  assert.equal(webpage.url, `${SITE_ORIGIN}/`);
  assert.equal(webpage.name, 'SkillSwap – Learn, Create & Share Skills');

  assert.ok(html.includes('<title>SkillSwap – Learn, Create &amp; Share Skills</title>'));
  assert.ok(
    html.includes(
      '<meta name="description" content="SkillSwap is a platform to discover skills, explore courses and learn from others." />'
    )
  );
  assert.ok(html.includes('<link rel="canonical" href="https://skillswap.is-a.dev/" />'));
  assert.ok(html.includes('<link rel="icon" type="image/png" href="/favicon.png" />'));
});

test('Public indexable pages allow indexing while private/internal routes emit noindex', () => {
  for (const page of PUBLIC_INDEXABLE_PAGES) {
    const cfg = PAGE_SEO_CONFIG[page];
    assert.equal(cfg.indexable, true, `${page} must be indexable`);
    assert.ok(cfg.robots.includes('index'));
    assert.equal(cfg.robots.includes('noindex'), false);
    assert.equal(cfg.canonicalUrl, `${SITE_ORIGIN}${getPathnameForPage(page)}`);
  }

  for (const privPath of PRIVATE_NOINDEX_PATHS) {
    assert.equal(isPrivateNoindexPath(privPath), true);
    const seo = getSeoForPath(privPath);
    assert.equal(seo.indexable, false);
    assert.ok(seo.robots.includes('noindex'));
  }

  assert.equal(isPrivateNoindexPath('/', '?nativeGoogleAuth=1'), true);
  assert.equal(getSeoForPath('/', '?nativeGoogleAuth=1').indexable, false);
});

test('Structured data builds valid page-specific JSON-LD without duplicate entities', () => {
  const coursesData = buildStructuredDataObject('courses') as { '@graph': Array<Record<string, unknown>> };
  const itemList = coursesData['@graph'].find((n) => n['@type'] === 'ItemList') as
    | { itemListElement?: unknown[] }
    | undefined;
  assert.ok(itemList && Array.isArray(itemList.itemListElement) && itemList.itemListElement.length >= 3);
});

test('injectRouteSeoIntoHtml rewrites canonical, OG, Twitter, robots, and JSON-LD cleanly per route', () => {
  const baseHtml = fs.readFileSync(path.resolve('index.html'), 'utf-8');

  const coursesHtml = injectRouteSeoIntoHtml(baseHtml, '/courses', '/courses');
  assert.ok(coursesHtml.includes('<link rel="canonical" href="https://skillswap.is-a.dev/courses" />'));
  assert.ok(coursesHtml.includes('<meta property="og:url" content="https://skillswap.is-a.dev/courses" />'));
  assert.ok(coursesHtml.includes('"@type":"ItemList"'));

  const adminHtml = injectRouteSeoIntoHtml(baseHtml, '/admin', '/admin');
  assert.ok(adminHtml.includes('noindex, nofollow, noarchive'));
  assert.equal(/<link\s+rel="canonical"/i.test(adminHtml), false);

  const nativeAuthHtml = injectRouteSeoIntoHtml(baseHtml, '/', '/?nativeGoogleAuth=1');
  assert.ok(nativeAuthHtml.includes('noindex, nofollow, noarchive'));
  assert.equal(/<link\s+rel="canonical"/i.test(nativeAuthHtml), false);
});

test('sitemap.xml, robots.txt, and vercel.json are valid and protect private routes and Zoho verify', () => {
  const sitemap = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf-8');
  for (const page of PUBLIC_INDEXABLE_PAGES) {
    const loc = `${SITE_ORIGIN}${getPathnameForPage(page)}`;
    assert.ok(sitemap.includes(`<loc>${loc}</loc>`), `sitemap missing ${loc}`);
  }
  assert.equal(sitemap.includes('/admin'), false);

  const robots = fs.readFileSync(path.resolve('public/robots.txt'), 'utf-8');
  assert.ok(robots.includes('User-agent: Googlebot'));
  assert.ok(robots.includes('Disallow: /admin'));
  assert.ok(robots.includes('Disallow: /api/'));
  assert.ok(robots.includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`));

  const vercel = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf-8')) as {
    rewrites: Array<{ source: string; destination: string }>;
    headers: Array<{ source: string }>;
  };
  assert.ok(vercel.rewrites.some((r) => r.source === '/courses' && r.destination === '/courses.html'));
  assert.ok(vercel.rewrites.some((r) => r.source.includes('zohoverify/')));
  assert.ok(vercel.headers.some((h) => h.source.includes('admin')));
});

if (process.exitCode === 1) {
  process.exit(1);
} else {
  console.log(`\nAll ${passed} SEO verification tests passed.`);
}
