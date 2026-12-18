import type { Certificate, CertificateLayoutStyle, CertificateTemplate } from '@/src/types';

export const CERTIFICATE_LAYOUT_OPTIONS: Array<{
  value: CertificateLayoutStyle;
  label: string;
  description: string;
}> = [
  {
    value: 'classic-editorial',
    label: 'Classic Editorial',
    description: 'Warm parchment cream surface with double serif framing and brass seal.',
  },
  {
    value: 'royal-crest',
    label: 'Royal Crest',
    description: 'Deep navy & antique gold framing designed for formal academic credentials.',
  },
  {
    value: 'modern-glass',
    label: 'Modern Studio',
    description: 'Crisp alabaster canvas with architectural slate lines and sapphire accents.',
  },
];

export const BUILTIN_CERTIFICATE_TEMPLATES: CertificateTemplate[] = [
  {
    id: 'tpl-skillswap-classic',
    name: 'SkillSwap Studio Classic',
    layoutStyle: 'classic-editorial',
    title: 'Certificate of Completion',
    subtitle: 'Official SkillSwap Credential',
    bodyText:
      'This certifies that the learner named below has successfully completed all required lessons and studio coursework in',
    issuerName: 'SkillSwap Academy',
    issuerTitle: 'Peer-to-Peer Skill & Course Studio',
    accentColor: '#8C6239',
    secondaryColor: '#231B15',
    showSeal: true,
    showBorder: true,
    isDefault: true,
    active: true,
    updatedBy: 'system',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'tpl-skillswap-royal',
    name: 'SkillSwap Royal Crest',
    layoutStyle: 'royal-crest',
    title: 'Certificate of Mastery',
    subtitle: 'Distinguished Course Achievement',
    bodyText:
      'Presented in recognition of completing every lesson, study guide, and practical milestone for the course',
    issuerName: 'SkillSwap Faculty Board',
    issuerTitle: 'Verified Academic & Craft Credential',
    accentColor: '#B08D57',
    secondaryColor: '#1B2538',
    showSeal: true,
    showBorder: true,
    isDefault: false,
    active: true,
    updatedBy: 'system',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'tpl-skillswap-modern',
    name: 'SkillSwap Modern Studio',
    layoutStyle: 'modern-glass',
    title: 'Certificate of Achievement',
    subtitle: 'Verified Digital Credential',
    bodyText:
      'Awarded to the learner below upon verified completion of all curriculum modules and assessments in',
    issuerName: 'SkillSwap',
    issuerTitle: 'skillswap.is-a.dev Learning Network',
    accentColor: '#0066D6',
    secondaryColor: '#172030',
    showSeal: true,
    showBorder: true,
    isDefault: false,
    active: true,
    updatedBy: 'system',
    createdAt: null,
    updatedAt: null,
  },
];

const LEGACY_TEMPLATE_ID_MAP: Record<string, string> = {
  'tpl-knackbit-classic': 'tpl-skillswap-classic',
  'tpl-knackbit-royal': 'tpl-skillswap-royal',
  'tpl-knackbit-modern': 'tpl-skillswap-modern',
};

export function getBuiltInDefaultTemplate(): CertificateTemplate {
  return BUILTIN_CERTIFICATE_TEMPLATES[0];
}

export function resolveEffectiveTemplate(
  templates: CertificateTemplate[],
  preferredTemplateId?: string
): CertificateTemplate {
  const active = templates.filter((t) => t.active);
  if (preferredTemplateId) {
    const mappedId = LEGACY_TEMPLATE_ID_MAP[preferredTemplateId] || preferredTemplateId;
    const exact =
      templates.find((t) => t.id === preferredTemplateId) ||
      templates.find((t) => t.id === mappedId) ||
      BUILTIN_CERTIFICATE_TEMPLATES.find((t) => t.id === mappedId);
    if (exact) return exact;
  }
  const defaultTpl = active.find((t) => t.isDefault) || active[0] || templates.find((t) => t.isDefault);
  return defaultTpl || getBuiltInDefaultTemplate();
}

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function normalizeCertificatePrefix(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .replace(/^-+|-+$/g, '')
    .toUpperCase()
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : 'SS';
}

export function generateCertificateCode(prefix?: string): string {
  const cleanPrefix = normalizeCertificatePrefix(prefix);
  let code = `${cleanPrefix}-`;
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(10);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return code.slice(0, 64);
  }
  for (let i = 0; i < 10; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code.slice(0, 64);
}

export function isValidCertificateIdFormat(id: string): boolean {
  return typeof id === 'string' && id.length >= 6 && id.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function normalizeCertificateCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const verifyMatch = trimmed.match(/\/verify\/([a-zA-Z0-9_-]+)/i);
  if (verifyMatch?.[1]) {
    return verifyMatch[1].slice(0, 64);
  }
  try {
    if (trimmed.includes('id=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://skillswap.is-a.dev/${trimmed.replace(/^\/+/, '')}`);
      const q = url.searchParams.get('id');
      if (q) return q.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    }
  } catch {
    // ignore URL parse error and treat as raw ID
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export function validateHexColor(hex: string, fallback: string): string {
  const trimmed = hex.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function isCourseProgressComplete(completedLessonIds: string[], totalLessons: number): boolean {
  if (!Number.isFinite(totalLessons) || totalLessons <= 0) return false;
  const uniqueCount = new Set(completedLessonIds.filter(Boolean)).size;
  return uniqueCount >= totalLessons;
}

export function formatCertificateDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr || new Date().toISOString().slice(0, 10);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildCertificateVerifyUrl(certificateCode: string): string {
  return `https://skillswap.is-a.dev/verify/${encodeURIComponent(certificateCode)}`;
}

export interface CertificateReleasePayload {
  id: string;
  certificateCode: string;
  userId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
  courseCategory: string;
  creatorId?: string;
  creatorName: string;
  templateId: string;
  templateName: string;
  layoutStyle: CertificateLayoutStyle;
  title: string;
  subtitle: string;
  bodyText: string;
  issuerName: string;
  issuerTitle: string;
  accentColor: string;
  secondaryColor: string;
  showSeal: boolean;
  showBorder: boolean;
  completionDate: string;
  revoked: boolean;
  verifyUrl: string;
  syncedAt: string;
}

export function buildCertificateReleasePayload(cert: Certificate): CertificateReleasePayload {
  return {
    id: cert.id,
    certificateCode: cert.certificateCode,
    userId: cert.userId,
    studentName: cert.studentName,
    courseId: cert.courseId,
    courseTitle: cert.courseTitle,
    courseCategory: cert.courseCategory,
    ...(cert.creatorId ? { creatorId: cert.creatorId } : {}),
    creatorName: cert.creatorName,
    templateId: cert.templateId,
    templateName: cert.templateName,
    layoutStyle: cert.layoutStyle,
    title: cert.title,
    subtitle: cert.subtitle,
    bodyText: cert.bodyText,
    issuerName: cert.issuerName,
    issuerTitle: cert.issuerTitle,
    accentColor: cert.accentColor,
    secondaryColor: cert.secondaryColor,
    showSeal: Boolean(cert.showSeal),
    showBorder: Boolean(cert.showBorder),
    completionDate: cert.completionDate,
    revoked: Boolean(cert.revoked),
    verifyUrl: buildCertificateVerifyUrl(cert.certificateCode),
    syncedAt: new Date().toISOString(),
  };
}

export function templatePreviewToCertificate(
  template: CertificateTemplate,
  overrides?: Partial<Certificate>
): Certificate {
  return {
    id: 'SS-PREVIEW2026',
    certificateCode: 'SS-PREVIEW2026',
    userId: 'preview',
    studentName: 'Aarav Kulkarni',
    courseId: 'preview-course',
    courseTitle: 'Typography & Editorial Layout on the Web',
    courseCategory: 'Design & Typography',
    creatorName: 'SkillSwap Faculty',
    templateId: template.id,
    templateName: template.name,
    layoutStyle: template.layoutStyle,
    title: template.title,
    subtitle: template.subtitle,
    bodyText: template.bodyText,
    issuerName: template.issuerName,
    issuerTitle: template.issuerTitle,
    accentColor: template.accentColor,
    secondaryColor: template.secondaryColor,
    showSeal: template.showSeal,
    showBorder: template.showBorder,
    completionDate: new Date().toISOString().slice(0, 10),
    revoked: false,
    issuedAt: null,
    updatedAt: null,
    ...overrides,
  };
}
