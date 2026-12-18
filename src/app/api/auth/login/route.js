import { NextResponse } from 'next/server';
import { query, queryOne } from '@/supabase';
import { verifyPassword, hashPassword, needsRehash } from '@/lib/auth';
import { createSessionToken, SESSION_COOKIE, sessionCookieOptions } from '@/lib/session';

export async function POST(request) {
  try {
    const body = await request.json();
    const { identifier, password } = body;

    if (!identifier || !password) {
      return NextResponse.json(
        { success: false, error: 'Username/Email dan Password wajib diisi' },
        { status: 400 }
      );
    }

    const cleanIdentifier = identifier.trim().toLowerCase();
    const normalizedIdentifier = cleanIdentifier.replace(/\s+/g, '_');

    // Query user by username or email with pabrik & pedagang details
    const user = await queryOne(`
      SELECT 
        u.id,
        u.nama,
        u.email,
        u.username,
        u.password,
        u.role,
        u.pabrik_id,
        u.pedagang_id,
        u.status,
        p.nama_pabrik,
        ped.nama_pedagang
      FROM tabel_pengguna u
      LEFT JOIN tabel_pabrik p ON u.pabrik_id = p.id
      LEFT JOIN tabel_pedagang ped ON u.pedagang_id = ped.id
      WHERE LOWER(u.username) = ? OR LOWER(u.username) = ? OR LOWER(u.email) = ?
    `, [cleanIdentifier, normalizedIdentifier, cleanIdentifier]);

    if (!user) {
      return NextResponse.json(
        { success: false, error: 'Kredensial tidak valid. Periksa kembali username/email dan password Anda.' },
        { status: 401 }
      );
    }

    if (!verifyPassword(password, user.password)) {
      return NextResponse.json(
        { success: false, error: 'Kredensial tidak valid. Periksa kembali username/email dan password Anda.' },
        { status: 401 }
      );
    }

    // Cek status akun (setelah password valid agar tidak membocorkan keberadaan akun)
    if (user.status === 'nonaktif') {
      return NextResponse.json(
        { success: false, error: 'Akun Anda dinonaktifkan oleh administrator. Silakan hubungi Super Admin.' },
        { status: 403 }
      );
    }

    // Upgrade hash lama (1000 iterasi) ke parameter terbaru
    if (needsRehash(user.password)) {
      try {
        await query(`UPDATE tabel_pengguna SET password = ? WHERE id = ?`, [hashPassword(password), user.id]);
      } catch (err) {
        console.error('Password hash upgrade warning:', err.message);
      }
    }

    // Strip password from returned payload
    const { password: _, ...userData } = user;

    const token = await createSessionToken(userData);

    // Web memakai cookie httpOnly; aplikasi mobile memakai `token` sebagai Bearer
    const response = NextResponse.json({
      success: true,
      message: `Selamat datang kembali, ${userData.nama}!`,
      user: userData,
      token
    });

    response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());

    return response;
  } catch (error) {
    console.error('Error in /api/auth/login:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Terjadi kesalahan pada server autentikasi' },
      { status: 500 }
    );
  }
}
