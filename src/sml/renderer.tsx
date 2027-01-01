import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ExternalLink,
  FileText,
  ImageOff,
  Info,
  Music2,
  PlayCircle,
  VideoOff,
} from 'lucide-react';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { SmlCallNode, SmlFunctionSpec, SmlProgram, SmlValue } from '@/src/sml/ast';
import { getSmlFunctionSpec } from '@/src/sml/registry';
import {
  isAllowlistedInternalRoute,
  isSafeColorValue,
  isSafeHttpsUrl,
  isSafeMediaUrl,
  resolveArgValue,
  validateSmlProgram,
  validateSmlSource,
} from '@/src/sml/validator';

const ROUTE_TO_PAGE: Record<string, AppPage> = {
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
};

function toText(val: SmlValue | undefined, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return fallback;
}

function toNum(val: SmlValue | undefined, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function toStringList(val: SmlValue | undefined): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => {
      if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
        return String(item);
      }
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const title = toText(item.title || item.label || item.name);
        return title || JSON.stringify(item);
      }
      return '';
    })
    .filter(Boolean);
}

function resolveWidthStyle(val: SmlValue | undefined): string | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return `${Math.min(1200, Math.max(24, val))}px`;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d{1,3}%$/.test(trimmed)) return trimmed;
    if (/^\d{1,4}px$/.test(trimmed)) return trimmed;
  }
  return undefined;
}

function safeColor(val: SmlValue | undefined): string | undefined {
  if (typeof val !== 'string') return undefined;
  return isSafeColorValue(val) ? val.trim() : undefined;
}

function SafeMediaImage({
  url,
  alt,
  width,
  caption,
}: {
  url: string;
  alt: string;
  width?: string;
  caption?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!isSafeMediaUrl(url) || failed) {
    return (
      <figure className="my-1.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3 text-left">
        <div className="flex items-center gap-2.5 text-xs text-[#5E5044]">
          <ImageOff className="h-4 w-4 shrink-0 text-[#8C6239]" />
          <div className="min-w-0">
            <p className="font-medium text-[#231B15] truncate">{alt || 'Announcement image'}</p>
            <p className="text-[11px] text-[#847566]">Image preview unavailable due to host or CORS restriction.</p>
          </div>
        </div>
        {caption && <figcaption className="mt-1.5 text-[11px] text-[#5E5044]">{caption}</figcaption>}
      </figure>
    );
  }

  return (
    <figure className="my-1 max-w-full">
      <img
        src={url}
        alt={alt || 'Announcement visual'}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        style={width ? { width, maxWidth: '100%' } : undefined}
        className="max-h-64 max-w-full rounded-xl border border-[#E2D8C8] object-cover"
      />
      {caption && <figcaption className="mt-1 text-[11px] text-[#5E5044]">{caption}</figcaption>}
    </figure>
  );
}

function SafeMediaVideo({
  url,
  poster,
  title,
  controls,
}: {
  url: string;
  poster?: string;
  title?: string;
  controls: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!isSafeMediaUrl(url) || failed) {
    return (
      <div className="my-1.5 flex items-center gap-2.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3 text-left text-xs text-[#5E5044]">
        <VideoOff className="h-4 w-4 shrink-0 text-[#8C6239]" />
        <div className="min-w-0">
          <p className="font-medium text-[#231B15] truncate">{title || 'Video attachment'}</p>
          <p className="text-[11px] text-[#847566]">Direct HTTPS video playback unavailable on this host or codec.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="my-1.5 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#1E1813]">
      <video
        src={url}
        poster={poster && isSafeMediaUrl(poster) ? poster : undefined}
        controls={controls}
        autoPlay={false}
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        className="max-h-64 w-full bg-black object-contain"
      />
      {title && (
        <div className="flex items-center gap-1.5 bg-[#FAF7F2] px-3 py-1.5 text-[11px] font-medium text-[#231B15]">
          <PlayCircle className="h-3.5 w-3.5 shrink-0 text-[#8C6239]" />
          <span className="truncate">{title}</span>
        </div>
      )}
    </div>
  );
}

function SafeMediaAudio({
  url,
  title,
  controls,
}: {
  url: string;
  title?: string;
  controls: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!isSafeMediaUrl(url) || failed) {
    return (
      <div className="my-1.5 flex items-center gap-2.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3 text-left text-xs text-[#5E5044]">
        <Music2 className="h-4 w-4 shrink-0 text-[#8C6239]" />
        <div className="min-w-0">
          <p className="font-medium text-[#231B15] truncate">{title || 'Audio attachment'}</p>
          <p className="text-[11px] text-[#847566]">Audio stream unavailable or blocked by host.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="my-1.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3 text-left">
      {title && (
        <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#231B15]">
          <Music2 className="h-3.5 w-3.5 shrink-0 text-[#8C6239]" />
          <span className="truncate">{title}</span>
        </div>
      )}
      <audio
        src={url}
        controls={controls}
        autoPlay={false}
        preload="metadata"
        onError={() => setFailed(true)}
        className="w-full"
      />
    </div>
  );
}

function SafeNavAction({
  label,
  url,
  variant = 'primary',
  accentColor,
  compact,
  onNavigate,
  onActionComplete,
}: {
  label: string;
  url?: string;
  variant?: string;
  accentColor?: string;
  compact?: boolean;
  onNavigate?: (page: AppPage) => void;
  onActionComplete?: () => void;
}) {
  const baseClass = compact
    ? 'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap'
    : 'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap';

  const variantClass =
    variant === 'secondary'
      ? 'border border-[#E2D8C8] bg-[#FAF7F2] text-[#231B15] hover:bg-[#F3EDE2]'
      : variant === 'accent'
      ? 'bg-[#8C6239] text-white hover:bg-[#75502C]'
      : 'bg-[#231B15] text-[#FAF7F2] hover:bg-[#3A2E25]';

  const customStyle = accentColor && variant === 'primary' ? { backgroundColor: accentColor, color: '#ffffff' } : undefined;

  if (url && isAllowlistedInternalRoute(url)) {
    const basePath = url.split(/[?#]/)[0] || '/';
    const page = ROUTE_TO_PAGE[basePath] || 'landing';
    return (
      <button
        type="button"
        style={customStyle}
        onClick={() => {
          onNavigate?.(page);
          onActionComplete?.();
        }}
        className={`${baseClass} ${variantClass}`}
      >
        {label}
      </button>
    );
  }

  if (url && isSafeHttpsUrl(url)) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        style={customStyle}
        className={`${baseClass} ${variantClass}`}
      >
        {label}
        <ExternalLink className="h-3 w-3 shrink-0" />
      </a>
    );
  }

  return (
    <span className={`${baseClass} border border-[#E2D8C8] bg-[#FAF7F2] text-[#5E5044]`}>
      {label}
    </span>
  );
}

interface RenderCtx {
  variant: 'banner' | 'popup' | 'preview';
  accentColor?: string;
  onNavigate?: (page: AppPage) => void;
  onActionComplete?: () => void;
}

function renderCatalogueModuleNode(
  node: SmlCallNode,
  spec: SmlFunctionSpec,
  ctx: RenderCtx,
  renderChildren: (nodes: SmlCallNode[], subCtx?: Partial<RenderCtx>) => React.ReactNode
): React.ReactNode {
  const accent = safeColor(resolveArgValue(node, 'color')) || ctx.accentColor || '#8C6239';
  const suffix = spec.suffix;

  // Honest clear fallback box for planned or integration-dependent modules
  if (spec.status !== 'implemented') {
    const titleArg =
      toText(resolveArgValue(node, 'title', 0)) ||
      toText(resolveArgValue(node, 'label', 0)) ||
      spec.module;
    const descArg = toText(resolveArgValue(node, 'description')) || spec.purpose;
    const statusLabel = spec.status === 'integration-dependent' ? 'Integration Required' : 'Planned Module';

    return (
      <div className="rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3 text-left">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono-tabular font-semibold text-[#231B15]">{spec.name}()</span>
          <span className="font-medium text-[#8C6239]">
            {spec.module} · {statusLabel}
          </span>
        </div>
        {titleArg && titleArg !== spec.module && (
          <p className="mt-1 text-xs font-medium text-[#231B15]">{titleArg}</p>
        )}
        <p className="mt-0.5 text-xs text-[#5E5044]">{descArg}</p>
        {node.children.length > 0 && <div className="mt-2 space-y-2">{renderChildren(node.children)}</div>}
      </div>
    );
  }

  // Implemented 1,092 catalogue functions across 52 presentation/safe-media/data modules
  if (suffix === 'Hide') {
    return null;
  }

  if (suffix === 'Title') {
    const txt = toText(resolveArgValue(node, 'text', 0) ?? resolveArgValue(node, 'title', 0), spec.module);
    return (
      <h4 style={{ color: safeColor(resolveArgValue(node, 'color')) }} className="font-serif-display text-base font-semibold text-[#231B15]">
        {txt}
      </h4>
    );
  }

  if (suffix === 'Description' || suffix === 'Summary' || suffix === 'Details') {
    const headingTxt = toText(resolveArgValue(node, 'title'));
    const txt = toText(resolveArgValue(node, 'text', 0) ?? resolveArgValue(node, 'description', 0), spec.purpose);
    return (
      <div className="text-left text-xs sm:text-sm leading-relaxed text-[#5E5044]">
        {headingTxt && <p className="mb-1 font-semibold text-[#231B15]">{headingTxt}</p>}
        <p className="whitespace-pre-line">{txt}</p>
        {node.children.length > 0 && <div className="mt-2 space-y-2">{renderChildren(node.children)}</div>}
      </div>
    );
  }

  if (suffix === 'Label') {
    const txt = toText(resolveArgValue(node, 'text', 0) ?? resolveArgValue(node, 'label', 0), spec.module);
    return <span className="text-xs font-semibold tracking-wide text-[#5E5044]">{txt}</span>;
  }

  if (suffix === 'Badge' || suffix === 'Status') {
    const txt = toText(resolveArgValue(node, 'text', 0) ?? resolveArgValue(node, 'label', 0), 'active');
    return (
      <span
        style={{ borderColor: accent, color: accent }}
        className="inline-flex items-center gap-1 rounded-md border bg-[#FAF7F2] px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
      >
        {txt}
      </span>
    );
  }

  if (suffix === 'Link') {
    const label = toText(resolveArgValue(node, 'label', 0) ?? resolveArgValue(node, 'text', 0), 'Open');
    const url = toText(resolveArgValue(node, 'url'));
    return (
      <SafeNavAction
        label={label}
        url={url}
        variant="secondary"
        compact={ctx.variant === 'banner'}
        onNavigate={ctx.onNavigate}
        onActionComplete={ctx.onActionComplete}
      />
    );
  }

  if (suffix === 'List') {
    const items = toStringList(resolveArgValue(node, 'items', 0));
    const isTimeline = spec.module === 'Timeline';
    if (items.length === 0) {
      return <p className="text-xs text-[#847566]">No items supplied for {spec.name}().</p>;
    }
    return (
      <ul className={`space-y-1.5 text-left text-xs text-[#231B15] ${isTimeline ? 'pl-1' : 'list-disc pl-4'}`}>
        {items.map((item, i) => (
          <li key={`${i}_${item}`} className={isTimeline ? 'flex items-start gap-2' : ''}>
            {isTimeline && (
              <span className="font-mono-tabular mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#F3EDE2] text-[10px] font-semibold text-[#8C6239]">
                {i + 1}
              </span>
            )}
            <span>{item}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (suffix === 'Grid') {
    const items = toStringList(resolveArgValue(node, 'items', 0));
    const cols = toNum(resolveArgValue(node, 'columns'), 2, 1, 4);
    if (spec.module === 'ImageGallery') {
      return (
        <div className={`grid gap-2 ${cols === 1 ? 'grid-cols-1' : cols >= 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
          {items.map((url, idx) => (
            <SafeMediaImage key={`${idx}_${url}`} url={url} alt={`Gallery item ${idx + 1}`} />
          ))}
        </div>
      );
    }
    return (
      <div className={`grid gap-2 ${cols === 1 ? 'grid-cols-1' : cols >= 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`}>
        {items.map((item, i) => (
          <div key={`${i}_${item}`} className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs font-medium text-[#231B15]">
            {item}
          </div>
        ))}
      </div>
    );
  }

  if (suffix === 'Count') {
    const val = resolveArgValue(node, 'value') ?? resolveArgValue(node, 'count', 0);
    const label = toText(resolveArgValue(node, 'label'), spec.module);
    return (
      <div className="inline-flex items-baseline gap-2 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-left">
        <span className="font-mono-tabular text-base font-semibold text-[#231B15]">
          {typeof val === 'number' ? val.toLocaleString() : toText(val, '0')}
        </span>
        <span className="text-[11px] text-[#5E5044]">{label}</span>
      </div>
    );
  }

  if (suffix === 'Stats') {
    const total = resolveArgValue(node, 'total');
    const active = resolveArgValue(node, 'active');
    const label = toText(resolveArgValue(node, 'label'), `${spec.module} Stats`);
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-left">
        <span className="text-xs font-medium text-[#5E5044]">{label}</span>
        <div className="flex items-center gap-4 font-mono-tabular text-xs">
          {total !== undefined && (
            <span className="text-[#231B15]">
              Total: <strong>{String(total)}</strong>
            </span>
          )}
          {active !== undefined && (
            <span className="text-[#4E5D42]">
              Active: <strong>{String(active)}</strong>
            </span>
          )}
        </div>
      </div>
    );
  }

  if (suffix === 'Empty') {
    const msg = toText(resolveArgValue(node, 'message', 0), `No ${spec.module.toLowerCase()} items right now.`);
    return (
      <div className="rounded-xl border border-dashed border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3 text-center text-xs text-[#847566]">
        {msg}
      </div>
    );
  }

  if (suffix === 'Loading') {
    const label = toText(resolveArgValue(node, 'label', 0), `Loading ${spec.module.toLowerCase()}...`);
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#5E5044]">
        <div className="h-3.5 w-3.5 animate-pulse rounded-full bg-[#C69C6D]" />
        <span>{label}</span>
      </div>
    );
  }

  if (suffix === 'Error') {
    const msg = toText(resolveArgValue(node, 'message', 0), `${spec.module} notice could not be loaded.`);
    return (
      <div className="flex items-start gap-2 rounded-xl border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2.5 text-left text-xs text-[#7B321C]">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{msg}</span>
      </div>
    );
  }

  if (suffix === 'Header') {
    const title = toText(resolveArgValue(node, 'title', 0), spec.module);
    return (
      <div className="border-b border-[#E2D8C8] pb-2 text-left">
        <p className="font-serif-display text-sm font-semibold text-[#231B15]">{title}</p>
        {node.children.length > 0 && <div className="mt-2 space-y-2">{renderChildren(node.children)}</div>}
      </div>
    );
  }

  if (suffix === 'Footer') {
    const text = toText(resolveArgValue(node, 'text', 0));
    return (
      <div className="border-t border-[#E2D8C8] pt-2 text-left text-[11px] text-[#847566]">
        {text && <p>{text}</p>}
        {node.children.length > 0 && <div className="mt-1.5 space-y-1.5">{renderChildren(node.children)}</div>}
      </div>
    );
  }

  if (suffix === 'Preview' && spec.category === 'Media') {
    const url = toText(resolveArgValue(node, 'url'));
    const title = toText(resolveArgValue(node, 'title', 0), `${spec.module} Preview`);
    if (url && spec.module.startsWith('Video')) {
      return <SafeMediaVideo url={url} title={title} controls={true} />;
    }
    if (url && spec.module.startsWith('Audio')) {
      return <SafeMediaAudio url={url} title={title} controls={true} />;
    }
    if (url) {
      return <SafeMediaImage url={url} alt={title} />;
    }
  }

  // Card / Show / Preview fallback for all presentation modules
  const title = toText(resolveArgValue(node, 'title', 0) ?? resolveArgValue(node, 'label', 0), spec.module);
  const desc = toText(resolveArgValue(node, 'description') ?? resolveArgValue(node, 'text'));
  const url = toText(resolveArgValue(node, 'url'));
  const isAlert = spec.module === 'Alert';
  const isFile = spec.module === 'FileDisplay' || spec.module === 'FileAttachment';

  return (
    <div
      style={safeColor(resolveArgValue(node, 'color')) ? { borderColor: accent } : undefined}
      className={`rounded-xl border p-3.5 text-left ${
        isAlert ? 'border-[#8C6239]/35 bg-[#F3EDE2]' : 'border-[#E2D8C8] bg-[#FAF7F2]'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {isAlert ? (
          <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: accent }} />
        ) : isFile ? (
          <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#8C6239]" />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#231B15]">{title}</p>
          {desc && <p className="mt-1 text-xs leading-relaxed text-[#5E5044]">{desc}</p>}
        </div>
        {url && (
          <SafeNavAction
            label="Open"
            url={url}
            variant="secondary"
            compact
            onNavigate={ctx.onNavigate}
            onActionComplete={ctx.onActionComplete}
          />
        )}
      </div>
      {node.children.length > 0 && <div className="mt-2.5 space-y-2">{renderChildren(node.children, { accentColor: accent })}</div>}
    </div>
  );
}

function SmlNodeView({
  node,
  ctx,
}: {
  node: SmlCallNode;
  ctx: RenderCtx;
}) {
  const spec = getSmlFunctionSpec(node.name);
  if (!spec) {
    return (
      <div className="rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3 py-1.5 text-xs text-[#7B321C]">
        Unsupported component: {node.name}()
      </div>
    );
  }

  const renderChildren = (nodes: SmlCallNode[], subCtx?: Partial<RenderCtx>) =>
    nodes.map((child, idx) => (
      <SmlNodeView key={`${child.name}_${idx}_${child.span.startLine}`} node={child} ctx={{ ...ctx, ...subCtx }} />
    ));

  // Core 15 primitives
  if (spec.name === 'heading') {
    const txt = toText(resolveArgValue(node, 'text', 0));
    const level = Math.round(toNum(resolveArgValue(node, 'level'), 2, 1, 4));
    const color = safeColor(resolveArgValue(node, 'color'));
    const align = toText(resolveArgValue(node, 'align'), ctx.variant === 'banner' ? 'left' : 'left');
    const sizeClass =
      level === 1
        ? 'text-xl sm:text-2xl'
        : level === 2
        ? 'text-lg sm:text-xl'
        : level === 3
        ? 'text-base sm:text-lg'
        : 'text-sm sm:text-base';
    const alignClass = align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
    return (
      <h3 style={color ? { color } : undefined} className={`font-serif-display font-semibold leading-snug text-[#231B15] ${sizeClass} ${alignClass}`}>
        {txt}
      </h3>
    );
  }

  if (spec.name === 'colour' || spec.name === 'color') {
    const val = safeColor(resolveArgValue(node, 'value', 0)) || '#8C6239';
    const label = toText(resolveArgValue(node, 'label'));
    if (node.children.length > 0) {
      return <div className="space-y-2">{renderChildren(node.children, { accentColor: val })}</div>;
    }
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-xs text-[#231B15]">
        <span style={{ backgroundColor: val }} className="h-3.5 w-3.5 rounded-sm border border-black/15" />
        <span className="font-mono-tabular">{label || val}</span>
      </div>
    );
  }

  if (spec.name === 'paragraph') {
    const txt = toText(resolveArgValue(node, 'text', 0));
    const color = safeColor(resolveArgValue(node, 'color'));
    const align = toText(resolveArgValue(node, 'align'), 'left');
    const alignClass = align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';
    return (
      <p style={color ? { color } : undefined} className={`whitespace-pre-line break-words text-xs sm:text-sm leading-relaxed text-[#5E5044] ${alignClass}`}>
        {txt}
      </p>
    );
  }

  if (spec.name === 'text') {
    const txt = toText(resolveArgValue(node, 'text', 0));
    const tone = toText(resolveArgValue(node, 'tone'), 'default');
    const bold = resolveArgValue(node, 'bold') === true;
    const color = safeColor(resolveArgValue(node, 'color'));
    const toneClass =
      tone === 'muted' ? 'text-[#847566]' : tone === 'accent' ? 'text-[#8C6239]' : 'text-[#231B15]';
    return (
      <span style={color ? { color } : undefined} className={`text-xs sm:text-sm ${bold ? 'font-semibold' : 'font-normal'} ${toneClass}`}>
        {txt}
      </span>
    );
  }

  if (spec.name === 'image') {
    const url = toText(resolveArgValue(node, 'url', 0));
    const alt = toText(resolveArgValue(node, 'alt'), 'SkillSwap announcement image');
    const width = resolveWidthStyle(resolveArgValue(node, 'width'));
    const caption = toText(resolveArgValue(node, 'caption'));
    return <SafeMediaImage url={url} alt={alt} width={width} caption={caption || undefined} />;
  }

  if (spec.name === 'video') {
    const url = toText(resolveArgValue(node, 'url', 0));
    const poster = toText(resolveArgValue(node, 'poster'));
    const title = toText(resolveArgValue(node, 'title'));
    const controls = resolveArgValue(node, 'controls') !== false;
    return <SafeMediaVideo url={url} poster={poster || undefined} title={title || undefined} controls={controls} />;
  }

  if (spec.name === 'audio') {
    const url = toText(resolveArgValue(node, 'url', 0));
    const title = toText(resolveArgValue(node, 'title'));
    const controls = resolveArgValue(node, 'controls') !== false;
    return <SafeMediaAudio url={url} title={title || undefined} controls={controls} />;
  }

  if (spec.name === 'button') {
    const label = toText(resolveArgValue(node, 'label', 0) ?? resolveArgValue(node, 'text', 0), 'Open');
    const url = toText(resolveArgValue(node, 'url'));
    const variant = toText(resolveArgValue(node, 'variant'), 'primary');
    return (
      <SafeNavAction
        label={label}
        url={url || undefined}
        variant={variant}
        accentColor={ctx.accentColor}
        compact={ctx.variant === 'banner'}
        onNavigate={ctx.onNavigate}
        onActionComplete={ctx.onActionComplete}
      />
    );
  }

  if (spec.name === 'badge') {
    const label = toText(resolveArgValue(node, 'label', 0) ?? resolveArgValue(node, 'text', 0), 'NEW');
    const color = safeColor(resolveArgValue(node, 'color')) || ctx.accentColor || '#4E5D42';
    return (
      <span
        style={{ borderColor: `${color}55`, color, backgroundColor: `${color}14` }}
        className="inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap"
      >
        {label}
      </span>
    );
  }

  if (spec.name === 'container') {
    const pad = toNum(resolveArgValue(node, 'padding'), ctx.variant === 'banner' ? 8 : 14, 0, 40);
    const radius = toNum(resolveArgValue(node, 'radius'), 12, 0, 24);
    const bg = safeColor(resolveArgValue(node, 'background'));
    const border = safeColor(resolveArgValue(node, 'border'));
    return (
      <div
        style={{
          padding: `${pad}px`,
          borderRadius: `${radius}px`,
          backgroundColor: bg || (ctx.variant === 'banner' ? 'transparent' : '#FAF7F2'),
          borderColor: border || '#E2D8C8',
        }}
        className={`w-full min-w-0 space-y-2 border text-left ${ctx.variant === 'banner' ? 'border-transparent p-0' : ''}`}
      >
        {renderChildren(node.children)}
      </div>
    );
  }

  if (spec.name === 'row') {
    const gap = toNum(resolveArgValue(node, 'gap'), 10, 0, 32);
    const align = toText(resolveArgValue(node, 'align'), 'center');
    const alignClass = align === 'start' ? 'items-start' : align === 'end' ? 'items-end' : 'items-center';
    return (
      <div style={{ gap: `${gap}px` }} className={`flex flex-wrap ${alignClass}`}>
        {renderChildren(node.children)}
      </div>
    );
  }

  if (spec.name === 'column') {
    const gap = toNum(resolveArgValue(node, 'gap'), 8, 0, 32);
    return (
      <div style={{ gap: `${gap}px` }} className="flex flex-col text-left">
        {renderChildren(node.children)}
      </div>
    );
  }

  if (spec.name === 'divider') {
    const color = safeColor(resolveArgValue(node, 'color'));
    return <hr style={color ? { borderColor: color } : undefined} className="my-1.5 border-t border-[#E2D8C8]" />;
  }

  if (spec.name === 'spacer') {
    const size = toNum(resolveArgValue(node, 'size', 0), 12, 4, 48);
    return <div style={{ height: `${size}px` }} aria-hidden="true" />;
  }

  return renderCatalogueModuleNode(node, spec, ctx, renderChildren);
}

export interface SmlRendererProps {
  source?: string;
  program?: SmlProgram | null;
  variant?: 'banner' | 'popup' | 'preview';
  fallbackText?: string;
  onNavigate?: (page: AppPage) => void;
  onActionComplete?: () => void;
  viewerIsSignedIn?: boolean;
  viewerIsAdmin?: boolean;
}

export function SmlRenderer({
  source,
  program,
  variant = 'popup',
  fallbackText,
  onNavigate,
  onActionComplete,
  viewerIsSignedIn,
  viewerIsAdmin,
}: SmlRendererProps) {
  const validation = program
    ? validateSmlProgram(program, { viewerIsSignedIn, viewerIsAdmin })
    : validateSmlSource(source || '', { viewerIsSignedIn, viewerIsAdmin });

  if (!validation.ok || !validation.program) {
    return (
      <div className="rounded-xl border border-[#C86D51]/40 bg-[#FDF3EF] p-3 text-left text-xs text-[#7B321C]">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">Announcement SML could not render safely</p>
            {validation.errors[0] && (
              <p className="text-[11px]">
                Line {validation.errors[0].line}, Col {validation.errors[0].col}: {validation.errors[0].message}
              </p>
            )}
            {fallbackText && <p className="pt-1 text-[#231B15]">{fallbackText}</p>}
          </div>
        </div>
      </div>
    );
  }

  const ctx: RenderCtx = {
    variant,
    onNavigate,
    onActionComplete,
  };

  return (
    <div className={variant === 'banner' ? 'flex flex-wrap items-center gap-2 text-left' : 'w-full min-w-0 space-y-2.5 text-left'}>
      {validation.program.body.map((node, idx) => (
        <SmlNodeView key={`${node.name}_${idx}_${node.span.startLine}`} node={node} ctx={ctx} />
      ))}
    </div>
  );
}
