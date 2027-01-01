import type { AppPage } from '@/src/components/layout/TopNav';
import type { AnnouncementDraft, PlatformBroadcast } from '@/src/types';

export const MARKDOWN_ANNOUNCEMENT_MAX_LENGTH = 30000;

export const ALLOWED_ANNOUNCEMENT_ROUTES: Record<string, AppPage> = {
  '/': 'landing',
  '/discover': 'discover',
  '/courses': 'courses',
  '/community': 'community',
  '/swaps': 'messages',
  '/messages': 'messages',
  '/wallet': 'wallet',
  '/profile': 'profile',
  '/approvals': 'approvals',
  '/admin': 'admin',
  '/privacy': 'privacy',
  '/terms': 'terms',
};

export interface MarkdownAnnouncementTemplate {
  id: string;
  name: string;
  slotHint: 'header' | 'popup' | 'both';
  title: string;
  markdown: string;
}

export const MARKDOWN_ANNOUNCEMENT_TEMPLATES: MarkdownAnnouncementTemplate[] = [
  {
    id: 'course-spotlight-banner',
    name: 'Course Spotlight (Header Banner)',
    slotHint: 'header',
    title: 'Weekend Spotlight',
    markdown:
      '**New SkillSwap Courses Live!** Earn **+5 SkillCoins** on your next peer review — [Browse Courses](/courses)',
  },
  {
    id: 'community-update-popup',
    name: 'Community Update (Popup Modal)',
    slotHint: 'popup',
    title: 'Spring Skill Exchange Update',
    markdown: [
      '### Welcome to this week’s SkillSwap Highlights',
      '',
      'We have rolled out faster peer skill matching and fresh community-vetted lessons across design, coding, and languages.',
      '',
      '- **Daily Streak Bonus:** Keep your streak alive to unlock extra SkillCoins.',
      '- **New Courses Added:** Explore verified member tutorials in [Courses](/courses).',
      '- **Direct Swaps:** Connect with mentors in [Discover Mentors](/discover).',
      '',
      '> Tip: Bookmark your favorite lessons or check your [Wallet & Rewards](/wallet) anytime.',
    ].join('\n'),
  },
  {
    id: 'maintenance-notice-both',
    name: 'Scheduled Window & Bonus Notice',
    slotHint: 'both',
    title: 'Platform Notice',
    markdown: [
      '### Quick Maintenance & Coin Bonus',
      '',
      'Everything remains online during our routine speed optimization tonight. All active swaps and course enrollments are unaffected.',
      '',
      '1. Check your active sessions on [My Swaps](/swaps)',
      '2. Review your latest balance in [Wallet](/wallet)',
      '',
      'Questions? Message an admin anytime or visit [Profile](/profile).',
    ].join('\n'),
  },
];

export type ResolvedMarkdownHref =
  | { kind: 'route'; page: AppPage; href: string }
  | { kind: 'external'; href: string }
  | { kind: 'blocked' };

export function resolveMarkdownHref(rawUrl: string): ResolvedMarkdownHref {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { kind: 'blocked' };

  if (trimmed.startsWith('/')) {
    const basePath = trimmed.split(/[?#]/)[0];
    const normalized = basePath.length > 1 ? basePath.replace(/\/+$/, '') : basePath;
    const page = ALLOWED_ANNOUNCEMENT_ROUTES[normalized];
    if (page) {
      return { kind: 'route', page, href: normalized };
    }
    return { kind: 'blocked' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return { kind: 'external', href: parsed.toString() };
    }
  } catch {
    // Invalid URL
  }
  return { kind: 'blocked' };
}

export type MarkdownInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; children: MarkdownInlineToken[] }
  | { type: 'italic'; children: MarkdownInlineToken[] }
  | { type: 'strike'; children: MarkdownInlineToken[] }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; rawUrl: string; resolved: ResolvedMarkdownHref };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; tokens: MarkdownInlineToken[] }
  | { type: 'paragraph'; tokens: MarkdownInlineToken[] }
  | { type: 'ul'; items: MarkdownInlineToken[][] }
  | { type: 'ol'; items: MarkdownInlineToken[][] }
  | { type: 'blockquote'; lines: MarkdownInlineToken[][] }
  | { type: 'codeblock'; lang: string; code: string }
  | { type: 'hr' };

export function parseInlineMarkdown(input: string, depth = 0): MarkdownInlineToken[] {
  if (!input) return [];
  if (depth > 4) return [{ type: 'text', text: input }];

  const tokens: MarkdownInlineToken[] = [];
  let i = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') {
      prev.text += text;
    } else {
      tokens.push({ type: 'text', text });
    }
  };

  while (i < input.length) {
    const rest = input.slice(i);

    // Escaped punctuation
    if (input[i] === '\\' && i + 1 < input.length && /[\\`*_{}[\]()#+\-.!~]/.test(input[i + 1])) {
      pushText(input[i + 1]);
      i += 2;
      continue;
    }

    // Inline code
    if (input[i] === '`') {
      const closeIdx = input.indexOf('`', i + 1);
      if (closeIdx > i + 1) {
        tokens.push({ type: 'code', text: input.slice(i + 1, closeIdx) });
        i = closeIdx + 1;
        continue;
      }
    }

    // Link: [label](url)
    if (input[i] === '[') {
      const linkMatch = rest.match(/^\[([^\]]+)\]\(((?:[^()\s]+|\([^)\s]*\))+)\)/);
      if (linkMatch) {
        const label = linkMatch[1];
        const rawUrl = linkMatch[2];
        const resolved = resolveMarkdownHref(rawUrl);
        if (resolved.kind === 'blocked') {
          pushText(label);
        } else {
          tokens.push({ type: 'link', label, rawUrl, resolved });
        }
        i += linkMatch[0].length;
        continue;
      }
    }

    // Bold (**text** or __text__)
    if (rest.startsWith('**') || rest.startsWith('__')) {
      const delim = rest.slice(0, 2);
      const closeIdx = input.indexOf(delim, i + 2);
      if (closeIdx > i + 2) {
        tokens.push({
          type: 'bold',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Strikethrough (~~text~~)
    if (rest.startsWith('~~')) {
      const closeIdx = input.indexOf('~~', i + 2);
      if (closeIdx > i + 2) {
        tokens.push({
          type: 'strike',
          children: parseInlineMarkdown(input.slice(i + 2, closeIdx), depth + 1),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Italic (*text* or _text_)
    if (input[i] === '*' || input[i] === '_') {
      const delim = input[i];
      const prevChar = i > 0 ? input[i - 1] : ' ';
      const nextChar = input[i + 1] || '';
      if (nextChar && nextChar !== ' ' && nextChar !== delim && (delim === '*' || !/[a-zA-Z0-9]/.test(prevChar))) {
        const closeIdx = input.indexOf(delim, i + 1);
        if (closeIdx > i + 1 && input[closeIdx - 1] !== ' ') {
          tokens.push({
            type: 'italic',
            children: parseInlineMarkdown(input.slice(i + 1, closeIdx), depth + 1),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    pushText(input[i]);
    i += 1;
  }

  return tokens;
}

export function parseMarkdownBlocks(source: string): MarkdownBlock[] {
  const normalized = (source || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)$/);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'codeblock', lang, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, tokens: parseInlineMarkdown(headingMatch[2].trim()) });
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: MarkdownInlineToken[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        const content = lines[i].trim().replace(/^>\s?/, '');
        if (content) quoteLines.push(parseInlineMarkdown(content));
        i += 1;
      }
      if (quoteLines.length > 0) {
        blocks.push({ type: 'blockquote', lines: quoteLines });
      }
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: MarkdownInlineToken[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^[-*]\s+/, '')));
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: MarkdownInlineToken[][] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(parseInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, '')));
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        /^#{1,3}\s+/.test(cur) ||
        cur.startsWith('>') ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', tokens: parseInlineMarkdown(paraLines.join(' ')) });
    }
  }

  return blocks;
}

export function resolveBroadcastMarkdown(
  broadcast: Pick<PlatformBroadcast | AnnouncementDraft, 'message' | 'title'>
): string {
  return (broadcast.message || broadcast.title || '').trim();
}
