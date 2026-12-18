// Token sesi bertanda tangan HMAC-SHA256 (Web Crypto, jalan di proxy maupun route handler).
// Format: base64url(JSON payload).base64url(signature)
// Dipakai sebagai cookie httpOnly `rk_session` (web) dan header `Authorization: Bearer` (aplikasi mobile).

export const SESSION_COOKIE = 'rk_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 jam; /api/auth/me memperpanjang token

const encoder = new TextEncoder();
let cachedKey = null;

function getSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET belum diatur (minimal 32 karakter)');
  }
  return secret;
}

async function getKey() {
  if (!cachedKey) {
    cachedKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(getSecret()),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign', 'verify']
    );
  }
  return cachedKey;
}

function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Buat token sesi dari data pengguna di database. */
export async function createSessionToken(user) {
  const payload = {
    uid: Number(user.id),
    role: user.role,
    pabrik_id: user.pabrik_id != null ? Number(user.pabrik_id) : null,
    pedagang_id: user.pedagang_id != null ? Number(user.pedagang_id) : null,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const body = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await getKey(), encoder.encode(body)));
  return `${body}.${toBase64Url(sig)}`;
}

/** Verifikasi token; mengembalikan payload atau null jika tidak valid / kedaluwarsa. */
export async function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await getKey(),
      fromBase64Url(parts[1]),
      encoder.encode(parts[0])
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0])));
    if (!payload?.uid || !payload.role || !payload.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Ambil token dari header Authorization (mobile) atau cookie (web). */
export function readTokenFromRequest(request) {
  const auth = request.headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return request.cookies.get(SESSION_COOKIE)?.value || null;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_SECONDS
  };
}
