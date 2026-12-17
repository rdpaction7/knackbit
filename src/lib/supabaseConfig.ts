const rawEnv =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as Record<string, string | undefined>)
    : {};

export function getSupabaseClientConfig(): { url: string; anonKey: string } {
  const url = (rawEnv.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (rawEnv.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, anonKey };
}

export function isSupabaseClientConfigured(): boolean {
  const { url, anonKey } = getSupabaseClientConfig();
  return Boolean(url && /^https?:\/\//i.test(url) && anonKey);
}

export async function callSupabaseRpc<T>(
  fnName: string,
  params: Record<string, unknown>
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const { url, anonKey } = getSupabaseClientConfig();
  if (!url || !anonKey) {
    return { ok: false, error: 'Supabase client environment variables are not configured.' };
  }

  const res = await fetch(`${url}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { ok: false, error: txt || `Supabase RPC ${fnName} failed (${res.status}).` };
  }

  const data = (await res.json()) as T;
  return { ok: true, data };
}

export async function callSupabaseEdgeFunction<T>(
  fnName: string,
  payload: Record<string, unknown>,
  firebaseIdToken?: string
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const { url, anonKey } = getSupabaseClientConfig();
  if (!url || !anonKey) {
    return { ok: false, error: 'Supabase client environment variables are not configured.' };
  }

  const headers: Record<string, string> = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    'Content-Type': 'application/json',
  };
  if (firebaseIdToken) {
    headers['x-firebase-token'] = firebaseIdToken;
  }

  const res = await fetch(`${url}/functions/v1/${encodeURIComponent(fnName)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  let parsed: (T & { error?: string }) | null = null;
  try {
    parsed = (await res.json()) as T & { error?: string };
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    return {
      ok: false,
      error: parsed?.error || `Supabase Edge Function ${fnName} failed (${res.status}).`,
    };
  }

  return { ok: true, data: (parsed ?? {}) as T };
}
