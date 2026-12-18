import { NextResponse } from 'next/server';
import { readTokenFromRequest, verifySessionToken } from './lib/session';

// Origin aplikasi mobile Capacitor (Android: https://localhost, iOS: capacitor://localhost)
const DEFAULT_ORIGINS = ['https://localhost', 'http://localhost', 'capacitor://localhost', 'ionic://localhost'];
const ALLOWED_ORIGINS = new Set([
  ...DEFAULT_ORIGINS,
  ...(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
]);

// Rute yang boleh diakses tanpa sesi
const PUBLIC_ROUTES = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/me']);

function corsHeaders(request) {
  const origin = request.headers.get('origin');
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin'
  };
}

function deny(request, status, error) {
  return NextResponse.json({ success: false, error }, { status, headers: corsHeaders(request) });
}

/** Matriks hak akses per peran. Super admin boleh semua. */
function isAllowed(session, method, path) {
  if (session.role === 'super_admin') return true;

  if (session.role === 'admin_pabrik') {
    if (path === '/api/seed' || path.startsWith('/api/users')) return false;
    if (path === '/api/pabrik') return method === 'GET';
    if (path.startsWith('/api/pabrik/')) return method === 'GET';
    return true;
  }

  if (session.role === 'pedagang') {
    if (path === '/api/produk') return method === 'GET';
    if (path === '/api/checkpoint') return ['GET', 'POST', 'DELETE'].includes(method);
    if (path === '/api/laporan/kartu-piutang') return method === 'GET';
    return false;
  }

  return false;
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  const method = request.method;

  if (method === 'OPTIONS') {
    return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
  }

  if (PUBLIC_ROUTES.has(pathname)) {
    return withCors(NextResponse.next(), request);
  }

  let session;
  try {
    session = await verifySessionToken(readTokenFromRequest(request));
  } catch (err) {
    console.error('Proxy session error:', err.message);
    return deny(request, 500, 'Konfigurasi sesi server belum lengkap');
  }

  if (!session) {
    return deny(request, 401, 'Sesi tidak valid atau sudah berakhir. Silakan masuk kembali.');
  }

  if (!isAllowed(session, method, pathname)) {
    return deny(request, 403, 'Anda tidak memiliki akses ke fitur ini');
  }

  // Pembatasan pabrik/pedagang per request dilakukan di route (lib/guard.js)
  return withCors(NextResponse.next(), request);
}

function withCors(response, request) {
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    response.headers.set(k, v);
  }
  return response;
}

export const config = {
  matcher: '/api/:path*'
};
