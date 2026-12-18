import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_COMMAND_REFERENCE } from '@/src/lib/adminCommands';
import { isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import {
  LEGAL_NOTICE_STORAGE_KEY,
  getPageFromPathname,
  getPathnameForPage,
} from '@/src/lib/appRoutes';
import {
  ALLOWED_ANNOUNCEMENT_ROUTES,
  MARKDOWN_ANNOUNCEMENT_MAX_LENGTH,
  MARKDOWN_ANNOUNCEMENT_TEMPLATES,
  parseInlineMarkdown,
  parseMarkdownBlocks,
  resolveBroadcastMarkdown,
  resolveMarkdownHref,
} from '@/src/lib/announcementMarkdown';
import { isBroadcastVisibleToViewer } from '@/src/services/firestoreService';
import type { PlatformBroadcast } from '@/src/types';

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

test('Markdown templates provide non-empty Markdown copy within 30k limit', () => {
  assert.equal(MARKDOWN_ANNOUNCEMENT_MAX_LENGTH, 30000);
  assert.ok(MARKDOWN_ANNOUNCEMENT_TEMPLATES.length >= 3);
  for (const tpl of MARKDOWN_ANNOUNCEMENT_TEMPLATES) {
    assert.ok(tpl.markdown.trim().length > 0, `${tpl.id} missing markdown`);
    assert.ok(tpl.markdown.length <= MARKDOWN_ANNOUNCEMENT_MAX_LENGTH);
  }
});

test('resolveMarkdownHref allows SPA routes including /privacy & /terms while blocking unsafe protocols', () => {
  assert.deepEqual(resolveMarkdownHref('/courses'), {
    kind: 'route',
    page: 'courses',
    href: '/courses',
  });
  assert.deepEqual(resolveMarkdownHref('/privacy'), {
    kind: 'route',
    page: 'privacy',
    href: '/privacy',
  });
  assert.deepEqual(resolveMarkdownHref('/terms'), {
    kind: 'route',
    page: 'terms',
    href: '/terms',
  });
  assert.deepEqual(resolveMarkdownHref('/discover/'), {
    kind: 'route',
    page: 'discover',
    href: '/discover',
  });
  assert.deepEqual(resolveMarkdownHref('https://skillswap.example/guide'), {
    kind: 'external',
    href: 'https://skillswap.example/guide',
  });
  assert.deepEqual(resolveMarkdownHref('javascript:alert(1)'), { kind: 'blocked' });
  assert.deepEqual(resolveMarkdownHref('data:text/html,<script>alert(1)</script>'), {
    kind: 'blocked',
  });
  assert.deepEqual(resolveMarkdownHref('/unknown-page'), { kind: 'blocked' });
  assert.ok(Object.keys(ALLOWED_ANNOUNCEMENT_ROUTES).includes('/courses'));
});

test('getPageFromPathname & getPathnameForPage handle /privacy and /terms cleanly', () => {
  assert.equal(getPageFromPathname('/privacy'), 'privacy');
  assert.equal(getPageFromPathname('/privacy/'), 'privacy');
  assert.equal(getPageFromPathname('/terms'), 'terms');
  assert.equal(getPageFromPathname('/TERMS/'), 'terms');
  assert.equal(getPageFromPathname('/'), 'landing');
  assert.equal(getPageFromPathname('/unknown'), 'landing');
  assert.equal(getPathnameForPage('privacy'), '/privacy');
  assert.equal(getPathnameForPage('terms'), '/terms');
  assert.equal(getPathnameForPage('landing'), '/');
  assert.ok(LEGAL_NOTICE_STORAGE_KEY.length > 0);

  const legalPageSrc = fs.readFileSync(path.resolve('src/pages/LegalPage.tsx'), 'utf8');
  assert.ok(legalPageSrc.includes('skillswap.is-a.dev'));
});

test('parseMarkdownBlocks parses headings, lists, blockquotes, code blocks, and inline formatting', () => {
  const md = [
    '### Weekly Update',
    '',
    'Hello **learners** and *mentors*! Check `new` [Courses](/courses) or [Click](javascript:alert(1)).',
    '',
    '- First item',
    '- Second item',
    '',
    '> Quote line',
    '',
    '```',
    'const x = 1;',
    '```',
  ].join('\n');

  const blocks = parseMarkdownBlocks(md);
  assert.equal(blocks[0].type, 'heading');
  assert.equal(blocks[1].type, 'paragraph');
  assert.equal(blocks[2].type, 'ul');
  assert.equal(blocks[3].type, 'blockquote');
  assert.equal(blocks[4].type, 'codeblock');

  const inline = parseInlineMarkdown('**Bold** [Go](/wallet) [Bad](javascript:alert(1))');
  assert.equal(inline[0].type, 'bold');
  assert.equal(inline[2].type, 'link');
  assert.deepEqual(inline[3], { type: 'text', text: ' Bad' });
});

test('resolveBroadcastMarkdown and isBroadcastVisibleToViewer handle markdown broadcasts and expiry', () => {
  const mdBroadcast: PlatformBroadcast = {
    id: 'header',
    mode: 'header',
    active: true,
    title: 'Spotlight',
    message: '**New courses** live now!',
    format: 'markdown',
    audience: 'members',
    authorId: 'owner1',
    revision: 2,
    updatedAt: null,
  };

  assert.equal(resolveBroadcastMarkdown(mdBroadcast), '**New courses** live now!');
  assert.equal(isBroadcastVisibleToViewer(mdBroadcast, { isSignedIn: false, isAdmin: false }), false);
  assert.equal(isBroadcastVisibleToViewer(mdBroadcast, { isSignedIn: true, isAdmin: false }), true);

  const expired: PlatformBroadcast = {
    ...mdBroadcast,
    expiresAt: '2020-01-01T00:00:00.000Z',
  };
  assert.equal(isBroadcastVisibleToViewer(expired, { isSignedIn: true, isAdmin: true }), false);
});

test('Announcement renderer has no iframe or raw HTML injection and docs files are removed', () => {
  const rendererSrc = fs.readFileSync(
    path.resolve('src/components/announcements/AnnouncementRenderer.tsx'),
    'utf8'
  );
  assert.equal(rendererSrc.includes('WebSandboxFrame'), false);
  assert.equal(rendererSrc.includes('dangerouslySetInnerHTML'), false);
  assert.equal(fs.existsSync(path.resolve('src/components/admin/AdminDocsModal.tsx')), false);
  assert.equal(fs.existsSync(path.resolve('src/components/admin/SMLFunctionBrowser.tsx')), false);
  assert.equal(fs.existsSync(path.resolve('src/components/announcements/WebSandboxFrame.tsx')), false);
});

test('Admin commands intact, APK link private, and browser vs Android app wrapper detection works', () => {
  assert.ok(ADMIN_COMMAND_REFERENCE.length >= 40);
  const apkClientCode = fs.readFileSync(path.resolve('src/lib/apkDownload.ts'), 'utf8');
  assert.equal(apkClientCode.includes('github.com'), false);
  assert.ok(apkClientCode.includes('/api/download/apk'));

  const g = globalThis as unknown as Record<string, unknown>;
  const prevWin = g.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNavUa = (userAgent: string) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { userAgent },
      configurable: true,
    });
  };
  try {
    g.window = {
      location: { search: '' },
      Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
    };
    setNavUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36');
    assert.equal(isInsideAndroidAppWrapper(), false);

    setNavUa(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36'
    );
    assert.equal(isInsideAndroidAppWrapper(), true);

    setNavUa('Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0');
    (g.window as Record<string, unknown>).androidBridge = {};
    assert.equal(isInsideAndroidAppWrapper(), true);
  } finally {
    g.window = prevWin;
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    } else {
      delete g.navigator;
    }
  }
});

if (process.exitCode === 1) {
  process.exit(1);
} else {
  console.log(`\nAll ${passed} Markdown, /privacy & /terms routing, and APK privacy checks passed.`);
}
