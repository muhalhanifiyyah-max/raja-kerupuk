import { NextResponse } from 'next/server';
import { queryOne } from '@/supabase';
import {
  createSessionToken,
  readTokenFromRequest,
  verifySessionToken,
  SESSION_COOKIE,
  sessionCookieOptions
} from '@/lib/session';

function signedOut() {
  const response = NextResponse.json({ success: false, user: null });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}

// Mengembalikan pengguna aktif dan memperpanjang token sesi (sliding expiry).
export async function GET(request) {
  try {
    const session = await verifySessionToken(readTokenFromRequest(request));
    if (!session) return signedOut();

    const user = await queryOne(
      `SELECT u.id, u.nama, u.email, u.username, u.role, u.pabrik_id, u.pedagang_id, u.status, p.nama_pabrik, ped.nama_pedagang
       FROM tabel_pengguna u
       LEFT JOIN tabel_pabrik p ON u.pabrik_id = p.id
       LEFT JOIN tabel_pedagang ped ON u.pedagang_id = ped.id
       WHERE u.id = ?`,
      [session.uid]
    );

    if (!user || user.status === 'nonaktif') return signedOut();

    // Token baru selalu mengikuti role & pabrik terkini di database
    const token = await createSessionToken(user);
    const response = NextResponse.json({ success: true, user, token });
    if (request.cookies.get(SESSION_COOKIE)) {
      response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    }
    return response;
  } catch (error) {
    console.error('Error in /api/auth/me:', error);
    return NextResponse.json({ success: false, user: null }, { status: 500 });
  }
}
