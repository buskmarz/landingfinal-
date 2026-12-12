import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const url = Deno.env.get('SUPABASE_URL')!;
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(url, key, {auth: {persistSession: false, autoRefreshToken: false}});
const appleId = Deno.env.get('COFFEE_APPLE_SERVICE_ID');
const appleSecret = Deno.env.get('COFFEE_APPLE_CLIENT_SECRET');

async function apple(path: 'token' | 'revoke', extra: Record<string, string>) {
  if (!appleId || !appleSecret) throw new Error('Apple no está configurado.');
  return fetch('https://appleid.apple.com/auth/' + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({client_id: appleId, client_secret: appleSecret, ...extra}),
  });
}

async function verifyGrant(token: string, subject: string) {
  // The ID token is taken directly from Apple's token endpoint over HTTPS.
  const response = await apple('token', {grant_type: 'refresh_token', refresh_token: token});
  if (!response.ok) return false;
  const {id_token} = await response.json();
  const payload = typeof id_token === 'string' ? id_token.split('.')[1] : '';
  if (!payload) return false;
  const data = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')));
  return data.iss === 'https://appleid.apple.com' && data.aud === appleId && data.sub === subject;
}

Deno.serve(async request => {
  const origin = request.headers.get('origin');
  const allowed = new Set(['https://bmoodcoffee.com', 'capacitor://localhost', 'https://localhost',
    ...(Deno.env.get('COFFEE_TEST_WEB_ORIGINS') ?? '').split(',').filter(Boolean)]);
  const headers = new Headers({
    'Cache-Control': 'no-store', 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  });
  const reply = (status: number, data: object) => Response.json(data, {status, headers});
  if (origin && !allowed.has(origin)) return reply(403, {error: 'Origen no permitido.'});
  if (origin) headers.set('Access-Control-Allow-Origin', origin);
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  if (request.method !== 'POST') return reply(405, {error: 'Método no permitido.'});
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return reply(401, {error: 'Inicia sesión.'});
  const {data: {user}, error} = await admin.auth.getUser(authorization.slice(7));
  if (error || !user) return reply(401, {error: 'Inicia sesión.'});
  try {
    const raw = await request.text();
    if (raw.length > 9000) return reply(413, {error: 'Solicitud demasiado grande.'});
    const {action, refreshToken, owner} = JSON.parse(raw);
    const identity = user.identities?.find(identity => identity.provider === 'apple');
    const subject = identity?.identity_data?.sub;
    if (action === 'save-apple') {
      if (typeof subject !== 'string') return reply(403, {error: 'La cuenta no está vinculada con Apple.'});
      if (refreshToken == null) {
        const existing = await admin.from('coffee_apple_grants').select('owner').eq('owner', user.id).maybeSingle();
        return existing.data ? reply(200, {success: true}) : reply(409, {error: 'Apple no entregó permiso para revocación.'});
      }
      if (typeof refreshToken !== 'string' || refreshToken.length > 8192 || !await verifyGrant(refreshToken, subject)) {
        return reply(403, {error: 'Apple no confirmó el permiso.'});
      }
      const saved = await admin.from('coffee_apple_grants').upsert({owner: user.id, refresh_token: refreshToken});
      if (saved.error) return reply(503, {error: 'No se pudo guardar el permiso de Apple.'});
      return reply(200, {success: true});
    }
    if (action !== 'delete') return reply(400, {error: 'Operación inválida.'});
    if (owner !== user.id) return reply(409, {error: 'La cuenta cambió.'});
    // Validate the session's authentication time, not the last login from another device.
    const {data: claimData, error: claimError} = await admin.auth.getClaims(authorization.slice(7));
    const methods = claimData?.claims?.amr;
    const recent = Array.isArray(methods) && methods.some(method =>
      typeof method !== 'string' && method.method === 'oauth' &&
      method.timestamp * 1000 >= Date.now() - 10 * 60 * 1000);
    if (claimError || !recent) {
      return reply(403, {error: 'Vuelve a iniciar sesión para eliminar tu cuenta.'});
    }
    if (identity) {
      const grant = await admin.from('coffee_apple_grants').select('refresh_token').eq('owner', user.id).maybeSingle();
      if (grant.error) return reply(503, {error: 'No se pudo revisar el acceso de Apple.'});
      if (grant.data) {
        const revoked = await apple('revoke', {token: grant.data.refresh_token, token_type_hint: 'refresh_token'});
        if (!revoked.ok) return reply(503, {error: 'Apple no confirmó la revocación. Intenta de nuevo.'});
      }
    }
    const result = await admin.auth.admin.deleteUser(user.id);
    if (result.error) return reply(503, {error: 'No se pudo eliminar la cuenta.'});
    return reply(200, {success: true});
  } catch {
    return reply(503, {error: 'No se pudo completar la operación.'});
  }
});
