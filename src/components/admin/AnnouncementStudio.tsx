import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bold, Italic, Link2, Megaphone, Pin, Plus, X } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  ALLOWED_ANNOUNCEMENT_ROUTES,
  MARKDOWN_ANNOUNCEMENT_MAX_LENGTH,
  parseInlineMarkdown,
  resolveBroadcastMarkdown,
  resolveMarkdownHref,
  type MarkdownInlineToken,
} from '@/src/lib/announcementMarkdown';
import { clearBroadcastSlot, publishRichBroadcast } from '@/src/services/firestoreService';
import type { BroadcastAudience, BroadcastMode, PlatformBroadcast } from '@/src/types';

interface AnnouncementStudioProps {
  broadcastSlots: {
    header: PlatformBroadcast | null;
    popup: PlatformBroadcast | null;
  };
  onRunCommand: (cmd: string) => Promise<void>;
  runningCmd: boolean;
  onRefreshAudit?: () => void;
}

interface LinkButtonItem {
  id: string;
  label: string;
  url: string;
}

const ROUTE_DESTINATIONS: Array<{ label: string; value: string }> = [
  { label: 'Courses (/courses)', value: '/courses' },
  { label: 'Discover Skills (/discover)', value: '/discover' },
  { label: 'Messages (/messages)', value: '/messages' },
  { label: 'Wallet & Rewards (/wallet)', value: '/wallet' },
  { label: 'Profile (/profile)', value: '/profile' },
  { label: 'Home (/)', value: '/' },
  { label: 'Custom https:// URL', value: '__custom__' },
];

function wrapInlineLines(text: string, marker: '**' | '*'): string {
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      const start = line.indexOf(trimmed);
      const leading = line.slice(0, start);
      const trailing = line.slice(start + trimmed.length);
      return `${leading}${marker}${trimmed}${marker}${trailing}`;
    })
    .join('\n');
}

function serializeChildren(parent: Node): string {
  let out = '';
  parent.childNodes.forEach((child) => {
    const isBlock =
      child.nodeType === Node.ELEMENT_NODE &&
      ['DIV', 'P'].includes((child as HTMLElement).tagName.toUpperCase());
    if (isBlock && out.length > 0 && !out.endsWith('\n')) {
      out += '\n';
    }
    out += serializeNode(child);
  });
  return out;
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }
  const el = node as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '\n';

  if (tag === 'DIV' || tag === 'P') {
    if (el.childNodes.length === 1 && el.firstChild?.nodeName.toUpperCase() === 'BR') {
      return '\n';
    }
    const inner = serializeChildren(el);
    return inner.endsWith('\n') ? inner : `${inner}\n`;
  }

  const inner = serializeChildren(el);
  if (tag === 'STRONG' || tag === 'B') {
    return wrapInlineLines(inner, '**');
  }
  if (tag === 'EM' || tag === 'I') {
    return wrapInlineLines(inner, '*');
  }
  return inner;
}

function serializeEditor(root: HTMLElement | null): string {
  if (!root) return '';
  return serializeChildren(root)
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function appendTokensToDom(container: Node, tokens: MarkdownInlineToken[]) {
  for (const token of tokens) {
    if (token.type === 'text') {
      container.appendChild(document.createTextNode(token.text));
    } else if (token.type === 'bold') {
      const strong = document.createElement('strong');
      appendTokensToDom(strong, token.children);
      container.appendChild(strong);
    } else if (token.type === 'italic') {
      const em = document.createElement('em');
      appendTokensToDom(em, token.children);
      container.appendChild(em);
    } else if (token.type === 'link') {
      container.appendChild(document.createTextNode(token.label));
    } else if (token.type === 'strike') {
      appendTokensToDom(container, token.children);
    } else if (token.type === 'code') {
      container.appendChild(document.createTextNode(token.text));
    }
  }
}

function extractLinksAndPopulateEditor(root: HTMLElement | null, rawText: string): LinkButtonItem[] {
  const extractedLinks: LinkButtonItem[] = [];
  const cleanedLines = (rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      return line.replace(/\[([^\]]+)\]\(((?:[^()\s]+|\([^)\s]*\))+)\)/g, (_full, label: string, url: string) => {
        const resolved = resolveMarkdownHref(url);
        if (resolved.kind !== 'blocked') {
          extractedLinks.push({
            id: `btn_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            label: label.trim(),
            url: resolved.href,
          });
          return '';
        }
        return label;
      });
    })
    .map((l) => l.trimEnd())
    .filter((l, idx, arr) => l.trim().length > 0 || (idx > 0 && idx < arr.length - 1));

  if (root) {
    const frag = document.createDocumentFragment();
    cleanedLines.forEach((line, idx) => {
      if (idx > 0) frag.appendChild(document.createElement('br'));
      const cleanLine = line.replace(/^#{1,3}\s+/, '').replace(/^>\s?/, '').replace(/^[-*]\s+/, '');
      appendTokensToDom(frag, parseInlineMarkdown(cleanLine));
    });
    root.replaceChildren(frag);
  }

  return extractedLinks;
}

export function AnnouncementStudio({
  broadcastSlots,
  onRunCommand,
  runningCmd,
  onRefreshAudit,
}: AnnouncementStudioProps) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const editorRef = useRef<HTMLDivElement | null>(null);

  const [slot, setSlot] = useState<BroadcastMode | 'both'>('header');
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState<BroadcastAudience>('all');
  const [pinned, setPinned] = useState(false);
  const [expiresAt, setExpiresAt] = useState('');
  const [publishing, setPublishing] = useState(false);

  const [charCount, setCharCount] = useState(0);
  const [isBoldActive, setIsBoldActive] = useState(false);
  const [isItalicActive, setIsItalicActive] = useState(false);

  const [linkButtons, setLinkButtons] = useState<LinkButtonItem[]>([]);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkTarget, setLinkTarget] = useState('/courses');
  const [customLinkUrl, setCustomLinkUrl] = useState('');

  const syncToolbarState = useCallback(() => {
    try {
      const sel = window.getSelection();
      if (!sel || !editorRef.current || !editorRef.current.contains(sel.anchorNode)) {
        setIsBoldActive(false);
        setIsItalicActive(false);
        return;
      }
      setIsBoldActive(document.queryCommandState('bold'));
      setIsItalicActive(document.queryCommandState('italic'));
    } catch {
      // Ignore selection query errors
    }
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', syncToolbarState);
    return () => document.removeEventListener('selectionchange', syncToolbarState);
  }, [syncToolbarState]);

  const updateCharCount = () => {
    const textLen = (editorRef.current?.textContent || '').trim().length;
    setCharCount(textLen);
  };

  const applyFormat = (cmd: 'bold' | 'italic') => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(cmd, false);
    syncToolbarState();
    updateCharCount();
  };

  const handleLoadActiveSlot = (which: BroadcastMode) => {
    const active = broadcastSlots[which];
    if (!active) return;
    setSlot(which);
    setTitle(active.title || '');
    setAudience(active.audience || 'all');
    setPinned(Boolean(active.pinned));
    setExpiresAt(active.expiresAt || '');

    const rawBody =
      active.format === 'markdown' ? resolveBroadcastMarkdown(active) : active.message || '';
    const links = extractLinksAndPopulateEditor(editorRef.current, rawBody);
    setLinkButtons(links);
    updateCharCount();
    showToast(`Loaded active ${which} announcement.`, 'info');
  };

  const handleAddLinkButton = () => {
    const cleanLabel = linkLabel.trim().replace(/[\[\]]/g, '');
    if (!cleanLabel) {
      showToast('Enter a label for the link button.', 'error');
      return;
    }

    const rawUrl = linkTarget === '__custom__' ? customLinkUrl.trim() : linkTarget;
    if (rawUrl.startsWith('/')) {
      const normalized = rawUrl.length > 1 ? rawUrl.replace(/\/+$/, '') : rawUrl;
      if (!ALLOWED_ANNOUNCEMENT_ROUTES[normalized]) {
        showToast('Select a valid page route.', 'error');
        return;
      }
    } else {
      const resolved = resolveMarkdownHref(rawUrl);
      if (resolved.kind === 'blocked') {
        showToast('Enter a valid https:// URL.', 'error');
        return;
      }
    }

    setLinkButtons((prev) => [
      ...prev,
      {
        id: `btn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        label: cleanLabel.slice(0, 60),
        url: rawUrl,
      },
    ]);
    setLinkLabel('');
    setCustomLinkUrl('');
    setShowLinkForm(false);
  };

  const handleRemoveLinkButton = (id: string) => {
    setLinkButtons((prev) => prev.filter((b) => b.id !== id));
  };

  const handlePublish = async () => {
    if (!user) return;
    const textBody = serializeEditor(editorRef.current);
    const linksLine = linkButtons
      .map((b) => `[${b.label}](${b.url})`)
      .join(' ');
    const combinedMessage = [textBody, linksLine].filter(Boolean).join('\n\n').trim();

    if (!combinedMessage) {
      showToast('Enter an announcement message first.', 'error');
      return;
    }

    if (combinedMessage.length > MARKDOWN_ANNOUNCEMENT_MAX_LENGTH) {
      showToast('Announcement is too long.', 'error');
      return;
    }

    const hasFormatting =
      linkButtons.length > 0 ||
      Boolean(editorRef.current?.querySelector('strong, b, em, i'));

    setPublishing(true);
    try {
      await publishRichBroadcast({
        actorUid: user.uid,
        actorEmail: user.email || 'admin@skillswap',
        slot,
        format: hasFormatting ? 'markdown' : 'text',
        title: title.trim(),
        message: combinedMessage,
        smlSource: '',
        audience,
        pinned,
        expiresAt: expiresAt.trim(),
      });
      showToast(`Published announcement to ${slot}.`, 'success');
      onRefreshAudit?.();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to publish announcement.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleTurnOffAll = async () => {
    if (!user) return;
    setPublishing(true);
    try {
      await clearBroadcastSlot({
        actorUid: user.uid,
        actorEmail: user.email || 'admin@skillswap',
        slot: 'both',
      });
      showToast('Turned off header & popup announcements.', 'success');
      onRefreshAudit?.();
    } catch {
      await onRunCommand('/broadcast off all');
    } finally {
      setPublishing(false);
    }
  };

  const slotBadgeText = (item: PlatformBroadcast | null) => (item?.active ? 'ON' : 'OFF');

  return (
    <div className="w-full min-w-0 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-4 sm:p-5">
      {/* Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/80 pb-3">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[#231B15]">
          <Megaphone className="h-4 w-4 shrink-0 text-[#8C6239]" />
          <span className="truncate">Announcement</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => handleLoadActiveSlot('header')}
            className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
              broadcastSlots.header?.active
                ? 'border-[#4E5D42]/40 bg-[#F2F5EE] text-[#324028]'
                : 'border-[#E2D8C8] bg-[#F3EDE2] text-[#847566]'
            }`}
          >
            1. Header: {slotBadgeText(broadcastSlots.header)}
          </button>
          <button
            type="button"
            onClick={() => handleLoadActiveSlot('popup')}
            className={`rounded-md border px-2 py-0.5 font-medium transition-colors ${
              broadcastSlots.popup?.active
                ? 'border-[#4E5D42]/40 bg-[#F2F5EE] text-[#324028]'
                : 'border-[#E2D8C8] bg-[#F3EDE2] text-[#847566]'
            }`}
          >
            2. Popup: {slotBadgeText(broadcastSlots.popup)}
          </button>
        </div>
      </div>

      <div className="mt-3.5 space-y-3.5">
        {/* Slot Selector */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'header', label: '1. Header Box' },
              { id: 'popup', label: '2. Popup Modal' },
              { id: 'both', label: 'Both Slots' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSlot(opt.id)}
              className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                slot === opt.id
                  ? 'border-[#231B15] bg-[#231B15] text-white'
                  : 'border-[#E2D8C8] bg-[#FAF7F2] text-[#5E5044] hover:text-[#231B15]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Title + Audience + Expiry */}
        <div className="grid min-w-0 gap-2 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-medium text-[#5E5044]">Announcement Title</label>
            <input
              type="text"
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title (shown in banner / popup)"
              className="mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-[#5E5044]">Audience</label>
            <select
              aria-label="Target audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value as BroadcastAudience)}
              className="mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            >
              <option value="all">All Visitors</option>
              <option value="members">Signed-In Members</option>
              <option value="guests">Guests Only</option>
              <option value="admins">Admins &amp; Owner</option>
            </select>
          </div>

          <div className="sm:col-span-4">
            <label className="block text-[11px] font-medium text-[#5E5044]">Expires At (Optional)</label>
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              className="font-mono-tabular mt-1 w-full min-w-0 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
            />
          </div>
        </div>

        {/* Simple Text Editor with Bold, Italic & Link Button */}
        <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FFFDF9]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8] bg-[#F3EDE2] px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormat('bold')}
                title="Bold"
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isBoldActive
                    ? 'border-[#231B15] bg-[#231B15] text-white'
                    : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#FAF7F2]'
                }`}
              >
                <Bold className="h-3 w-3" /> Bold
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormat('italic')}
                title="Italic"
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  isItalicActive
                    ? 'border-[#231B15] bg-[#231B15] text-white'
                    : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#FAF7F2]'
                }`}
              >
                <Italic className="h-3 w-3" /> Italic
              </button>
              <button
                type="button"
                onClick={() => setShowLinkForm((v) => !v)}
                title="Add Link Button"
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  showLinkForm
                    ? 'border-[#8C6239] bg-[#8C6239] text-white'
                    : 'border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#FAF7F2]'
                }`}
              >
                <Link2 className="h-3 w-3" /> Add Link Button
              </button>
            </div>

            <span className="font-mono-tabular text-[11px] text-[#5E5044]">
              {charCount.toLocaleString()} chars
            </span>
          </div>

          {showLinkForm && (
            <div className="flex flex-wrap items-end gap-2 border-b border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2.5">
              <div className="min-w-[140px] flex-1">
                <label className="block text-[10px] font-medium text-[#5E5044]">Button Text</label>
                <input
                  type="text"
                  maxLength={60}
                  value={linkLabel}
                  onChange={(e) => setLinkLabel(e.target.value)}
                  placeholder="e.g. Browse Courses"
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                />
              </div>

              <div className="min-w-[160px] flex-1">
                <label className="block text-[10px] font-medium text-[#5E5044]">Destination</label>
                <select
                  value={linkTarget}
                  onChange={(e) => setLinkTarget(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                >
                  {ROUTE_DESTINATIONS.map((dest) => (
                    <option key={dest.value} value={dest.value}>
                      {dest.label}
                    </option>
                  ))}
                </select>
              </div>

              {linkTarget === '__custom__' && (
                <div className="min-w-[180px] flex-1">
                  <label className="block text-[10px] font-medium text-[#5E5044]">HTTPS URL</label>
                  <input
                    type="url"
                    value={customLinkUrl}
                    onChange={(e) => setCustomLinkUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleAddLinkButton}
                className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#8C6239] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#75502C]"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          )}

          <div className="relative">
            {charCount === 0 && (
              <span className="pointer-events-none absolute left-3.5 top-3 text-xs text-[#847566]">
                Write your announcement message here...
              </span>
            )}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Announcement message"
              onInput={updateCharCount}
              onKeyUp={syncToolbarState}
              onMouseUp={syncToolbarState}
              onPaste={(e) => {
                e.preventDefault();
                const plain = e.clipboardData.getData('text/plain');
                document.execCommand('insertText', false, plain);
                updateCharCount();
              }}
              className="min-h-[120px] w-full whitespace-pre-wrap break-words bg-[#FAF7F2] p-3.5 text-xs leading-relaxed text-[#231B15] focus:outline-none"
            />
          </div>

          {linkButtons.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#E2D8C8] bg-[#FFFDF9] px-3 py-2.5">
              <span className="text-[11px] font-medium text-[#5E5044]">Link Buttons:</span>
              {linkButtons.map((btn) => (
                <span
                  key={btn.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#8C6239] px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  <span>{btn.label}</span>
                  <span className="text-[10px] opacity-80">({btn.url})</span>
                  <button
                    type="button"
                    aria-label={`Remove ${btn.label}`}
                    onClick={() => handleRemoveLinkButton(btn.id)}
                    className="rounded p-0.5 hover:bg-black/20"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={publishing || runningCmd}
              onClick={() => void handlePublish()}
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-[#8C6239] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#75502C] disabled:opacity-50"
            >
              <Megaphone className="h-3.5 w-3.5" />
              {publishing ? 'Publishing...' : 'Publish Announcement'}
            </button>

            <button
              type="button"
              onClick={() => setPinned((p) => !p)}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                pinned
                  ? 'border-[#4E5D42] bg-[#F2F5EE] text-[#324028]'
                  : 'border-[#E2D8C8] bg-[#FAF7F2] text-[#5E5044]'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
              {pinned ? 'Pinned' : 'Pin'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={publishing || runningCmd}
              onClick={() => void handleTurnOffAll()}
              className="min-h-[36px] rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3 py-1.5 text-xs font-medium text-[#A1452C] hover:bg-[#F9E3DA] disabled:opacity-50"
            >
              Turn Off All
            </button>
            <button
              type="button"
              disabled={runningCmd}
              onClick={() => void onRunCommand('/broadcast status')}
              className="min-h-[36px] rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#5E5044] hover:text-[#231B15] disabled:opacity-50"
            >
              Check Status
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
