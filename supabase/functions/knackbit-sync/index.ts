// Supabase Edge Function: knackbit-sync
// Handles authenticated WRITES for suspended_users and certificates tables.
// Deploy: supabase functions deploy knackbit-sync --no-verify-jwt
// Edge Function Secrets (supports FUNCTION_* since Supabase reserves SUPABASE_* prefix):
//   FUNCTION_URL (Project URL), FUNCTION_SECRET_KEY (Service Role Key),
//   FUNCTION_ANON_KEY (Anon Key), FUNCTION_EDGE_SECRET (Shared Edge Secret)
// Optional (only needed if allowing direct browser fallback with Firebase ID tokens):
//   FIREBASE_WEB_API_KEY, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
const SAFE_CERT_CODE_RE = /^[a-zA-Z0-9_-]{6,64}$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-skillswap-edge-secret, x-knackbit-edge-secret, x-firebase-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyFirebaseCaller(idToken: string): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const apiKey = (Deno.env.get('FIREBASE_WEB_API_KEY') || '').trim();
  if (!apiKey || !idToken) return null;

  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as {
    users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
  };
  const user = json.users?.[0];
  if (!user?.localId) return null;
  return {
    uid: user.localId,
    email: (user.email || '').toLowerCase(),
    emailVerified: Boolean(user.emailVerified),
  };
}

async function isFirebaseAdmin(caller: { uid: string; email: string; emailVerified: boolean }, idToken: string): Promise<boolean> {
  if (caller.emailVerified && caller.email === OWNER_EMAIL) return true;
  const projectId = (Deno.env.get('FIREBASE_PROJECT_ID') || 'skillswap-80174').trim();
  const dbId = (Deno.env.get('FIRESTORE_DATABASE_ID') || 'ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0').trim();
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(caller.uid)}`,
    { headers: { Authorization: `Bearer ${idToken}` } }
  );
  return res.ok;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonRes({ error: 'Method not allowed.' }, 405);
  }

  const supabaseUrl = (Deno.env.get('FUNCTION_URL') || Deno.env.get('SUPABASE_URL') || '').trim();
  const serviceRoleKey = (Deno.env.get('FUNCTION_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonRes(
      { error: 'Supabase Edge Function is missing FUNCTION_URL / FUNCTION_SECRET_KEY (or SUPABASE_*).' },
      500
    );
  }

  const expectedEdgeSecret = (Deno.env.get('FUNCTION_EDGE_SECRET') || Deno.env.get('SUPABASE_EDGE_SECRET') || '').trim();
  const providedEdgeSecret = (
    req.headers.get('x-skillswap-edge-secret') ||
    req.headers.get('x-knackbit-edge-secret') ||
    ''
  ).trim();
  const trustedServerCall = Boolean(expectedEdgeSecret && constantTimeEqual(providedEdgeSecret, expectedEdgeSecret));

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonRes({ error: 'Invalid JSON request body.' }, 400);
  }

  const action = String(body.action || '').trim();

  if (!trustedServerCall) {
    const firebaseToken = (req.headers.get('x-firebase-token') || '').trim();
    const caller = await verifyFirebaseCaller(firebaseToken);
    if (!caller) {
      return jsonRes({ error: 'Unauthorized: missing valid server secret or Firebase token.' }, 401);
    }

    if (action === 'sync_suspended_users') {
      const adminOk = await isFirebaseAdmin(caller, firebaseToken);
      if (!adminOk) {
        return jsonRes({ error: 'Forbidden: administrator privileges required.' }, 403);
      }
    } else if (action === 'upsert_certificate' || action === 'delete_certificate') {
      const cert = (body.certificate || {}) as Record<string, unknown>;
      const certUid = String(cert.userId || '');
      const certCreatorId = String(cert.creatorId || '');
      const adminOk = await isFirebaseAdmin(caller, firebaseToken);
      if (!adminOk && caller.uid !== certUid && caller.uid !== certCreatorId) {
        return jsonRes({ error: 'Forbidden: cannot modify this certificate record.' }, 403);
      }
    }
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'sync_suspended_users') {
    const rawList = Array.isArray(body.suspendedUsers) ? body.suspendedUsers : [];
    const updatedBy = String(body.updatedBy || 'admin').slice(0, 120);
    const nowIso = new Date().toISOString();

    const cleanRows: Array<{
      uid: string;
      email: string;
      display_name: string;
      role: string;
      status: string;
      updated_by: string;
      updated_at: string;
    }> = [];
    const seen = new Set<string>();

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const uid = String(row.uid || '').trim();
      const email = String(row.email || '').trim().toLowerCase();
      if (!uid || !SAFE_ID_RE.test(uid) || email === OWNER_EMAIL || seen.has(uid)) continue;
      seen.add(uid);
      cleanRows.push({
        uid,
        email,
        display_name: String(row.displayName || row.display_name || 'Member').slice(0, 120),
        role: String(row.role || 'member').slice(0, 32),
        status: 'suspended',
        updated_by: updatedBy,
        updated_at: String(row.updatedAt || row.updated_at || nowIso),
      });
    }

    if (cleanRows.length > 0) {
      const { error: upsertError } = await supabase
        .from('suspended_users')
        .upsert(cleanRows, { onConflict: 'uid' });
      if (upsertError) {
        return jsonRes({ error: `Failed to upsert suspended users: ${upsertError.message}` }, 502);
      }

      const { data: existingRows, error: listErr } = await supabase
        .from('suspended_users')
        .select('uid');
      if (!listErr && Array.isArray(existingRows)) {
        const staleUids = existingRows
          .map((r: { uid: string }) => r.uid)
          .filter((uid) => !seen.has(uid));
        if (staleUids.length > 0) {
          await supabase.from('suspended_users').delete().in('uid', staleUids);
        }
      }
    } else {
      const { error: clearErr } = await supabase.from('suspended_users').delete().neq('uid', '');
      if (clearErr) {
        return jsonRes({ error: `Failed to clear suspended users: ${clearErr.message}` }, 502);
      }
    }

    return jsonRes({
      ok: true,
      synced: true,
      count: cleanRows.length,
      storage: 'supabase',
      updatedAt: nowIso,
    });
  }

  if (action === 'upsert_certificate') {
    const cert = (body.certificate || {}) as Record<string, unknown>;
    const certificateCode = String(cert.certificateCode || cert.id || '').trim();
    const oldCertificateCode = String(body.oldCertificateCode || '').trim();
    const courseId = String(cert.courseId || '').trim();
    const userId = String(cert.userId || '').trim();

    if (!SAFE_CERT_CODE_RE.test(certificateCode)) {
      return jsonRes({ error: 'Invalid certificateCode format.' }, 400);
    }
    if (!SAFE_ID_RE.test(courseId) || !SAFE_ID_RE.test(userId)) {
      return jsonRes({ error: 'Invalid courseId or userId.' }, 400);
    }
    if (oldCertificateCode && !SAFE_CERT_CODE_RE.test(oldCertificateCode)) {
      return jsonRes({ error: 'Invalid oldCertificateCode format.' }, 400);
    }

    const row = {
      certificate_code: certificateCode,
      course_id: courseId,
      user_id: userId,
      student_name: String(cert.studentName || 'SkillSwap Learner').slice(0, 120),
      course_title: String(cert.courseTitle || 'SkillSwap Course').slice(0, 160),
      course_category: String(cert.courseCategory || '').slice(0, 100),
      creator_id: String(cert.creatorId || '').slice(0, 128),
      creator_name: String(cert.creatorName || '').slice(0, 120),
      template_id: String(cert.templateId || '').slice(0, 128),
      template_name: String(cert.templateName || '').slice(0, 120),
      layout_style: String(cert.layoutStyle || 'classic-editorial').slice(0, 64),
      title: String(cert.title || 'Certificate of Completion').slice(0, 140),
      subtitle: String(cert.subtitle || '').slice(0, 180),
      body_text: String(cert.bodyText || '').slice(0, 500),
      issuer_name: String(cert.issuerName || '').slice(0, 120),
      issuer_title: String(cert.issuerTitle || '').slice(0, 120),
      accent_color: String(cert.accentColor || '#8C6239').slice(0, 16),
      secondary_color: String(cert.secondaryColor || '#231B15').slice(0, 16),
      show_seal: Boolean(cert.showSeal),
      show_border: Boolean(cert.showBorder),
      completion_date: String(cert.completionDate || '').slice(0, 32),
      revoked: Boolean(cert.revoked),
      verify_url: `https://skillswap.is-a.dev/verify/${encodeURIComponent(certificateCode)}`,
      synced_at: new Date().toISOString(),
    };

    const { error: upsertErr } = await supabase
      .from('certificates')
      .upsert(row, { onConflict: 'certificate_code' });
    if (upsertErr) {
      return jsonRes({ error: `Failed to save certificate: ${upsertErr.message}` }, 502);
    }

    if (oldCertificateCode && oldCertificateCode !== certificateCode) {
      await supabase.from('certificates').delete().eq('certificate_code', oldCertificateCode);
    }

    return jsonRes({
      ok: true,
      synced: true,
      certificateCode,
      storage: 'supabase',
      verifyUrl: row.verify_url,
    });
  }

  if (action === 'delete_certificate') {
    const certificateCode = String(body.certificateCode || '').trim();
    if (!SAFE_CERT_CODE_RE.test(certificateCode)) {
      return jsonRes({ error: 'Invalid certificateCode format.' }, 400);
    }
    const { error: delErr } = await supabase
      .from('certificates')
      .delete()
      .eq('certificate_code', certificateCode);
    if (delErr) {
      return jsonRes({ error: `Failed to delete certificate: ${delErr.message}` }, 502);
    }
    return jsonRes({ ok: true, deleted: certificateCode });
  }

  return jsonRes({ error: `Unsupported action: ${action}` }, 400);
});
