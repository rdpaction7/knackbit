import type { AppPage } from '../components/layout/TopNav.tsx';
import {
  SITE_ORIGIN,
  buildStructuredDataJson,
  getSeoForPath,
} from './seoMeta.ts';

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildRouteNoscriptHtml(page: AppPage, title: string, description: string): string {
  const navLinks = `<nav>
          <a href="${SITE_ORIGIN}/">Home</a> ·
          <a href="${SITE_ORIGIN}/courses">Courses</a> ·
          <a href="${SITE_ORIGIN}/discover">Discover Skills</a> ·
          <a href="${SITE_ORIGIN}/privacy">Privacy Policy</a> ·
          <a href="${SITE_ORIGIN}/terms">Terms of Service</a>
        </nav>`;

  let heading = 'SkillSwap – Learn, Create &amp; Share Skills';
  if (page === 'courses') {
    heading = 'SkillSwap Course Marketplace — Free &amp; SkillCoin Classes';
  } else if (page === 'discover') {
    heading = 'Discover Skills &amp; Mentors on SkillSwap';
  } else if (page === 'privacy') {
    heading = 'SkillSwap Privacy Policy';
  } else if (page === 'terms') {
    heading = 'SkillSwap Terms of Service';
  }

  return `<noscript>
      <main style="max-width:720px;margin:40px auto;padding:20px;font-family:sans-serif;color:#231B15;">
        <h1>${heading}</h1>
        <p>${escapeHtmlText(description || title)}</p>
        ${navLinks}
      </main>
    </noscript>`;
}

export function injectRouteSeoIntoHtml(html: string, reqPath: string, reqUrl = reqPath): string {
  const search = reqUrl.includes('?') ? reqUrl.slice(reqUrl.indexOf('?')) : '';
  const seo = getSeoForPath(reqPath, search);
  const ldJson = buildStructuredDataJson(seo.page);

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(seo.title)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtmlAttr(seo.description)}" />`
    )
    .replace(
      /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="robots" content="${escapeHtmlAttr(seo.robots)}" />`
    )
    .replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${escapeHtmlAttr(seo.ogType)}" />`
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${escapeHtmlAttr(seo.canonicalUrl)}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(seo.title)}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(seo.description)}" />`
    )
    .replace(
      /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image:alt" content="${escapeHtmlAttr(seo.ogImageAlt)}" />`
    )
    .replace(
      /<meta\s+name="twitter:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:url" content="${escapeHtmlAttr(seo.canonicalUrl)}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${escapeHtmlAttr(seo.title)}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${escapeHtmlAttr(seo.description)}" />`
    )
    .replace(
      /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image:alt" content="${escapeHtmlAttr(seo.ogImageAlt)}" />`
    )
    .replace(
      /<script id="skillswap-ld-json" type="application\/ld\+json">[\s\S]*?<\/script>/i,
      `<script id="skillswap-ld-json" type="application/ld+json">${ldJson}</script>`
    );

  if (seo.indexable) {
    if (/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i.test(out)) {
      out = out.replace(
        /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
        `<link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />`
      );
    } else {
      out = out.replace(
        /<\/head>/i,
        `    <link rel="canonical" href="${escapeHtmlAttr(seo.canonicalUrl)}" />\n  </head>`
      );
    }
    out = out.replace(
      /<noscript>[\s\S]*?<\/noscript>/i,
      buildRouteNoscriptHtml(seo.page, seo.title, seo.description)
    );
  } else {
    out = out.replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>\s*/i, '');
  }

  return out;
}
