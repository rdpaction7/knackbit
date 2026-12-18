import {
  SML_ALLOWED_INTERNAL_ROUTES,
  SML_LIMITS,
  type SmlCallNode,
  type SmlDiagnostic,
  type SmlFunctionSpec,
  type SmlProgram,
  type SmlValidationResult,
  type SmlValue,
} from '@/src/sml/ast';
import { parseSml } from '@/src/sml/parser';
import { findClosestSmlNames, getSmlFunctionSpec } from '@/src/sml/registry';

const FORBIDDEN_ARG_NAMES = new Set([
  'dangerouslySetInnerHTML',
  'innerHTML',
  'outerHTML',
  'onclick',
  'onerror',
  'onload',
  'onmouseover',
  'onfocus',
  'eval',
  'script',
]);

const SAFE_NAMED_CSS_COLORS = new Set([
  'transparent',
  'currentcolor',
  'black',
  'white',
  'red',
  'green',
  'blue',
  'amber',
  'orange',
  'yellow',
  'emerald',
  'teal',
  'cyan',
  'indigo',
  'slate',
  'gray',
  'stone',
  'neutral',
]);

const UNSAFE_TEXT_PATTERNS: RegExp[] = [
  /<script\b/i,
  /<\/script>/i,
  /\bjavascript\s*:/i,
  /\bvbscript\s*:/i,
  /\bdata\s*:\s*text\/html/i,
  /\bon(?:error|load|click|mouseover|focus|input)\s*=/i,
  /\bexpression\s*\(/i,
];

export function isSafeColorValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 48) return false;
  if (/[;{}<>()`]/.test(trimmed) && !/^rgba?\(/i.test(trimmed)) return false;
  if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) return true;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(trimmed)) {
    return true;
  }
  return SAFE_NAMED_CSS_COLORS.has(trimmed.toLowerCase());
}

export function isAllowlistedInternalRoute(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//')) return false;
  const basePath = trimmed.split(/[?#]/)[0] || '/';
  return (SML_ALLOWED_INTERNAL_ROUTES as readonly string[]).includes(basePath);
}

export function isSafeHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (/[\s<>"'`]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function isSafeMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  // Permit first-party static assets inside public/assets/ and root brand assets
  if (
    (trimmed.startsWith('/assets/') ||
      trimmed === '/favicon.png' ||
      trimmed.startsWith('/favicon') ||
      trimmed === '/apple-touch-icon.png') &&
    !trimmed.includes('..')
  ) {
    return true;
  }
  return isSafeHttpsUrl(trimmed);
}

export function isSafeNavigationUrl(raw: string): boolean {
  return isAllowlistedInternalRoute(raw) || isSafeHttpsUrl(raw);
}

export function containsUnsafeMarkupOrScript(value: string): boolean {
  return UNSAFE_TEXT_PATTERNS.some((rx) => rx.test(value));
}

export interface SmlValidationContext {
  viewerIsSignedIn?: boolean;
  viewerIsAdmin?: boolean;
  blockPlannedFunctions?: boolean;
}

export function resolveArgValue(
  node: SmlCallNode,
  paramName: string,
  positionalIndex?: number
): SmlValue | undefined {
  const named = node.args.find((a) => a.name === paramName);
  if (named) return named.value;
  if (typeof positionalIndex === 'number') {
    const positionalArgs = node.args.filter((a) => a.name === null);
    if (positionalIndex < positionalArgs.length) {
      return positionalArgs[positionalIndex].value;
    }
  }
  return undefined;
}

function validateValueSecurity(
  val: SmlValue,
  line: number,
  col: number,
  fnName: string,
  diagnostics: SmlDiagnostic[]
): void {
  if (typeof val === 'string') {
    if (val.length > SML_LIMITS.MAX_STRING_LENGTH) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_STRING_TOO_LONG',
        message: `String in ${fnName}() exceeds ${SML_LIMITS.MAX_STRING_LENGTH} characters.`,
        line,
        col,
        functionName: fnName,
      });
    } else if (containsUnsafeMarkupOrScript(val)) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_UNSAFE_PAYLOAD',
        message: `Unsafe script, HTML tag, or URI scheme blocked in ${fnName}().`,
        line,
        col,
        functionName: fnName,
      });
    }
    return;
  }

  if (Array.isArray(val)) {
    if (val.length > SML_LIMITS.MAX_ARRAY_ITEMS) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_ARRAY_TOO_LARGE',
        message: `List in ${fnName}() exceeds ${SML_LIMITS.MAX_ARRAY_ITEMS} items.`,
        line,
        col,
        functionName: fnName,
      });
      return;
    }
    for (const item of val) {
      validateValueSecurity(item, line, col, fnName, diagnostics);
    }
    return;
  }

  if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_ARG_NAMES.has(k.toLowerCase())) {
        diagnostics.push({
          severity: 'error',
          code: 'SML_FORBIDDEN_KEY',
          message: `Property "${k}" is forbidden in ${fnName}() for security reasons.`,
          line,
          col,
          functionName: fnName,
        });
      } else {
        validateValueSecurity(v, line, col, fnName, diagnostics);
      }
    }
  }
}

function isMediaFunction(spec: SmlFunctionSpec): boolean {
  return (
    spec.name === 'image' ||
    spec.name === 'video' ||
    spec.name === 'audio' ||
    (spec.category === 'Media' && (spec.suffix === 'Show' || spec.suffix === 'Preview'))
  );
}

function validateNode(
  node: SmlCallNode,
  diagnostics: SmlDiagnostic[],
  ctx: SmlValidationContext
): void {
  const { startLine: line, startCol: col } = node.span;
  const spec = getSmlFunctionSpec(node.name);

  if (!spec) {
    const suggestions = findClosestSmlNames(node.name, 3);
    const hint = suggestions.length > 0 ? ` Did you mean: ${suggestions.join(', ')}?` : '';
    diagnostics.push({
      severity: 'error',
      code: 'SML_UNKNOWN_FUNCTION',
      message: `Unknown SML function "${node.name}".${hint}`,
      line,
      col,
      functionName: node.name,
    });
    return;
  }

  if (spec.status === 'planned') {
    diagnostics.push({
      severity: ctx.blockPlannedFunctions ? 'error' : 'warning',
      code: 'SML_PLANNED_FUNCTION',
      message: `${spec.name}() is registered in the catalogue as "planned" (module: ${spec.module}). It renders as a static preview card until full interactive support lands.`,
      line,
      col,
      functionName: spec.name,
    });
  } else if (spec.status === 'integration-dependent') {
    diagnostics.push({
      severity: 'warning',
      code: 'SML_INTEGRATION_DEPENDENT',
      message: `${spec.name}() is marked "integration-dependent" (module: ${spec.module}) and renders a safe read-only preview fallback.`,
      line,
      col,
      functionName: spec.name,
    });
  }

  if (spec.requiresAdmin && !ctx.viewerIsAdmin) {
    diagnostics.push({
      severity: 'error',
      code: 'SML_ADMIN_REQUIRED',
      message: `${spec.name}() requires administrator authorization.`,
      line,
      col,
      functionName: spec.name,
    });
  }

  // Validate argument names and values
  for (const arg of node.args) {
    if (arg.name && FORBIDDEN_ARG_NAMES.has(arg.name.toLowerCase())) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_FORBIDDEN_ARG',
        message: `Argument "${arg.name}" is blocked for security reasons.`,
        line: arg.span.startLine,
        col: arg.span.startCol,
        functionName: spec.name,
      });
    }
    validateValueSecurity(arg.value, arg.span.startLine, arg.span.startCol, spec.name, diagnostics);

    if (arg.name && (arg.name === 'color' || arg.name === 'background' || arg.name === 'border' || arg.name === 'colour')) {
      if (typeof arg.value !== 'string' || !isSafeColorValue(arg.value)) {
        diagnostics.push({
          severity: 'error',
          code: 'SML_INVALID_COLOR',
          message: `Invalid color value in ${spec.name}(). Use #hex (#22c55e), rgb(...), or a standard safe color name.`,
          line: arg.span.startLine,
          col: arg.span.startCol,
          functionName: spec.name,
        });
      }
    }
  }

  // Color positional arg on colour()/color()
  if ((spec.name === 'colour' || spec.name === 'color') && node.args.length > 0) {
    const colVal = resolveArgValue(node, 'value', 0);
    if (typeof colVal !== 'string' || !isSafeColorValue(colVal)) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_INVALID_COLOR',
        message: `${spec.name}() expects a safe CSS hex color such as "#4E5D42".`,
        line,
        col,
        functionName: spec.name,
      });
    }
  }

  // Check heading level bounds
  if (spec.name === 'heading') {
    const txt = resolveArgValue(node, 'text', 0);
    if (typeof txt !== 'string' || !txt.trim()) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_MISSING_ARG',
        message: 'heading() requires non-empty heading text as its first argument.',
        line,
        col,
        functionName: spec.name,
      });
    }
    const levelVal = resolveArgValue(node, 'level');
    if (levelVal !== undefined && (typeof levelVal !== 'number' || levelVal < 1 || levelVal > 4)) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_INVALID_RANGE',
        message: 'heading() level must be a number between 1 and 4.',
        line,
        col,
        functionName: spec.name,
      });
    }
  }

  // Check URLs on button, Link, image, video, audio, etc.
  const urlVal =
    resolveArgValue(node, 'url', isMediaFunction(spec) ? 0 : undefined) ??
    resolveArgValue(node, 'src') ??
    resolveArgValue(node, 'href');
  const posterVal = resolveArgValue(node, 'poster');

  if (spec.name === 'image' || spec.name === 'video' || spec.name === 'audio') {
    if (typeof urlVal !== 'string' || !isSafeMediaUrl(urlVal)) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_UNSAFE_MEDIA_URL',
        message: `${spec.name}() requires a direct HTTPS media URL (or approved /assets/... path). Plain HTTP, javascript:, and data: URIs are blocked.`,
        line,
        col,
        functionName: spec.name,
      });
    }
  } else if (urlVal !== undefined) {
    if (typeof urlVal !== 'string' || !isSafeNavigationUrl(urlVal)) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_UNSAFE_ROUTE_OR_URL',
        message: `${spec.name}() url must be an allowlisted internal route (${SML_ALLOWED_INTERNAL_ROUTES.join(', ')}) or a valid HTTPS URL.`,
        line,
        col,
        functionName: spec.name,
      });
    }
  }

  if (posterVal !== undefined && (typeof posterVal !== 'string' || !isSafeMediaUrl(posterVal))) {
    diagnostics.push({
      severity: 'error',
      code: 'SML_UNSAFE_POSTER_URL',
      message: `${spec.name}() poster must be a valid HTTPS image URL.`,
      line,
      col,
      functionName: spec.name,
    });
  }

  // Autoplay warning on video/audio
  if (spec.name === 'video' || spec.name === 'audio' || spec.module === 'Video' || spec.module === 'Audio') {
    const autoPlay = resolveArgValue(node, 'autoplay');
    if (autoPlay === true) {
      diagnostics.push({
        severity: 'warning',
        code: 'SML_AUTOPLAY_FORCED_OFF',
        message: `autoplay=true on ${spec.name}() is overridden to false so visitor announcements never autoplay unexpectedly.`,
        line,
        col,
        functionName: spec.name,
      });
    }
  }

  // Require label on button & *Link
  if (spec.name === 'button' || spec.suffix === 'Link') {
    const label = resolveArgValue(node, 'label', 0) ?? resolveArgValue(node, 'text', 0);
    if (typeof label !== 'string' || !label.trim()) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_MISSING_ARG',
        message: `${spec.name}() requires a button/link label.`,
        line,
        col,
        functionName: spec.name,
      });
    }
    if (spec.suffix === 'Link' && urlVal === undefined) {
      diagnostics.push({
        severity: 'error',
        code: 'SML_MISSING_URL',
        message: `${spec.name}() requires url="/route" or url="https://...".`,
        line,
        col,
        functionName: spec.name,
      });
    }
  }

  // Check child blocks
  if (node.children.length > 0 && !spec.supportsChildren) {
    diagnostics.push({
      severity: 'warning',
      code: 'SML_UNEXPECTED_CHILDREN',
      message: `${spec.name}() does not normally accept child blocks; nested nodes will render below it.`,
      line,
      col,
      functionName: spec.name,
    });
  }

  for (const child of node.children) {
    validateNode(child, diagnostics, ctx);
  }
}

export function validateSmlProgram(
  program: SmlProgram,
  ctx: SmlValidationContext = {}
): SmlValidationResult {
  const diagnostics: SmlDiagnostic[] = [];

  if (program.body.length === 0) {
    diagnostics.push({
      severity: 'error',
      code: 'SML_EMPTY_PROGRAM',
      message: 'Announcement SML must include at least one component call, e.g. paragraph("Hello").',
      line: 1,
      col: 1,
    });
  } else {
    for (const node of program.body) {
      validateNode(node, diagnostics, ctx);
    }
  }

  const errors = diagnostics.filter((d) => d.severity === 'error');
  const warnings = diagnostics.filter((d) => d.severity === 'warning');
  return {
    ok: errors.length === 0,
    program,
    diagnostics,
    errors,
    warnings,
  };
}

export function validateSmlSource(
  source: string,
  ctx: SmlValidationContext = {}
): SmlValidationResult {
  const parsed = parseSml(source);
  if (!parsed.program) {
    const errors = parsed.diagnostics.filter((d) => d.severity === 'error');
    const warnings = parsed.diagnostics.filter((d) => d.severity === 'warning');
    return {
      ok: false,
      program: null,
      diagnostics: parsed.diagnostics,
      errors,
      warnings,
    };
  }
  return validateSmlProgram(parsed.program, ctx);
}
