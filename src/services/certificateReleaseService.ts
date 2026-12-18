import { auth } from '@/src/lib/firebase';
import {
  getCertificateStorageConfig,
  getSkillSwapConfig,
  isConfiguredValue,
} from '@/src/lib/appConfig';
import { buildCertificateReleasePayload } from '@/src/lib/certificates';
import {
  callSupabaseEdgeFunction,
  callSupabaseRpc,
  isSupabaseClientConfigured,
} from '@/src/lib/supabaseConfig';
import type { Certificate, CertificateLayoutStyle } from '@/src/types';

export interface CertificateReleaseSyncResult {
  ok: boolean;
  synced?: boolean;
  skipped?: boolean;
  storage?: string;
  certificateCode?: string;
  verifyUrl?: string;
  reason?: string;
  error?: string;
}

interface SupabaseCertificateRow {
  certificate_code: string;
  course_id: string;
  student_name: string;
  course_title: string;
  course_category: string;
  creator_id?: string;
  creator_name: string;
  template_id: string;
  template_name: string;
  layout_style: string;
  title: string;
  subtitle: string;
  body_text: string;
  issuer_name: string;
  issuer_title: string;
  accent_color: string;
  secondary_color: string;
  show_seal: boolean;
  show_border: boolean;
  completion_date: string;
  revoked: boolean;
  verify_url?: string;
  synced_at?: string;
}

function getCertificateApiUrl(endpointPath: string): string {
  const certCfg = getCertificateStorageConfig();
  if (isConfiguredValue(certCfg.vercelApiBaseUrl)) {
    const base = certCfg.vercelApiBaseUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  const skillCfg = getSkillSwapConfig();
  if (isConfiguredValue(skillCfg.renderServerUrl)) {
    const base = skillCfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

async function readJsonSafely<T>(res: Response): Promise<T | null> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

function mapSupabaseRpcRowToCertificate(row: SupabaseCertificateRow): Certificate {
  const validLayouts: CertificateLayoutStyle[] = ['classic-editorial', 'royal-crest', 'modern-glass'];
  const layoutStyle = validLayouts.includes(row.layout_style as CertificateLayoutStyle)
    ? (row.layout_style as CertificateLayoutStyle)
    : 'classic-editorial';

  return {
    id: row.certificate_code,
    certificateCode: row.certificate_code,
    userId: '',
    studentName: row.student_name || 'SkillSwap Learner',
    courseId: row.course_id || '',
    courseTitle: row.course_title || 'SkillSwap Course',
    courseCategory: row.course_category || '',
    ...(row.creator_id ? { creatorId: row.creator_id } : {}),
    creatorName: row.creator_name || 'SkillSwap Instructor',
    templateId: row.template_id || '',
    templateName: row.template_name || 'SkillSwap Classic',
    layoutStyle,
    title: row.title || 'Certificate of Completion',
    subtitle: row.subtitle || '',
    bodyText: row.body_text || '',
    issuerName: row.issuer_name || 'SkillSwap Academy',
    issuerTitle: row.issuer_title || '',
    accentColor: row.accent_color || '#8C6239',
    secondaryColor: row.secondary_color || '#231B15',
    showSeal: Boolean(row.show_seal),
    showBorder: Boolean(row.show_border),
    completionDate: row.completion_date || '',
    revoked: Boolean(row.revoked),
    issuedAt: null,
    updatedAt: null,
  };
}

/**
 * Reads a certificate by unique ID using Supabase RPC (`get_certificate_by_code`),
 * via the SkillSwap API endpoint first and direct client RPC fallback if configured.
 */
export async function verifyCertificateViaSupabaseRpc(
  certificateCode: string
): Promise<Certificate | null> {
  const cleanCode = certificateCode.trim();
  if (!cleanCode) return null;

  try {
    const res = await fetch(
      getCertificateApiUrl(`/api/certificates/release?code=${encodeURIComponent(cleanCode)}`)
    );
    const data = await readJsonSafely<{
      ok?: boolean;
      found?: boolean;
      certificate?: Certificate | null;
    }>(res);
    if (res.ok && data?.found && data.certificate) {
      return data.certificate;
    }
  } catch {
    // Fall back to direct browser Supabase RPC when VITE_SUPABASE_* is configured
  }

  if (isSupabaseClientConfigured()) {
    try {
      const rpcRes = await callSupabaseRpc<SupabaseCertificateRow[]>('get_certificate_by_code', {
        p_code: cleanCode,
      });
      if (rpcRes.ok && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
        return mapSupabaseRpcRowToCertificate(rpcRes.data[0]);
      }
    } catch {
      // Allow Firestore fallback in caller
    }
  }

  return null;
}

/**
 * Writes/updates a certificate record via Supabase Edge Function (`knackbit-sync`),
 * going through SkillSwap's authenticated backend route first and direct Edge Function fallback if needed.
 */
export async function syncCertificateToSupabase(
  cert: Certificate,
  oldCertificateCode?: string
): Promise<CertificateReleaseSyncResult> {
  const user = auth?.currentUser;
  if (!user) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      reason: 'Sign-in required to sync certificate.',
    };
  }

  const payload = buildCertificateReleasePayload(cert);
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(getCertificateApiUrl('/api/certificates/release'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        certificate: payload,
        ...(oldCertificateCode ? { oldCertificateCode } : {}),
      }),
    });
    const data = await readJsonSafely<CertificateReleaseSyncResult>(res);
    if (data) {
      if (res.ok && data.synced) return data;
      if (res.ok && data.skipped && isSupabaseClientConfigured()) {
        const edgeRes = await callSupabaseEdgeFunction<CertificateReleaseSyncResult>(
          'knackbit-sync',
          {
            action: 'upsert_certificate',
            certificate: payload,
            ...(oldCertificateCode ? { oldCertificateCode } : {}),
          },
          idToken
        );
        if (edgeRes.ok) {
          return { ok: true, synced: true, storage: 'supabase', ...(edgeRes.data || {}) };
        }
        return { ok: false, synced: false, error: edgeRes.error };
      }
      if (!res.ok) {
        return {
          ok: false,
          synced: false,
          error: data.error || `Certificate sync failed (${res.status}).`,
        };
      }
      return data;
    }
  } catch {
    // Fall through to direct Supabase Edge Function fallback on static hosting
  }

  if (isSupabaseClientConfigured()) {
    try {
      const idToken = await user.getIdToken();
      const edgeRes = await callSupabaseEdgeFunction<CertificateReleaseSyncResult>(
        'knackbit-sync',
        {
          action: 'upsert_certificate',
          certificate: payload,
          ...(oldCertificateCode ? { oldCertificateCode } : {}),
        },
        idToken
      );
      if (edgeRes.ok) {
        return { ok: true, synced: true, storage: 'supabase', ...(edgeRes.data || {}) };
      }
      return { ok: false, synced: false, error: edgeRes.error };
    } catch (err) {
      return {
        ok: false,
        synced: false,
        error: err instanceof Error ? err.message : 'Unable to sync certificate to Supabase Edge Function.',
      };
    }
  }

  return {
    ok: true,
    synced: false,
    skipped: true,
    reason: 'Supabase environment variables are not configured.',
  };
}

export const syncCertificateToGithubRelease = syncCertificateToSupabase;
