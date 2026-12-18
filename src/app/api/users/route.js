import { NextResponse } from 'next/server';
import { query, queryAll } from '@/supabase';
import { hashPassword } from '@/lib/auth';
import { resolveAssignment, findDuplicateUser } from '@/lib/users';

export async function GET() {
  try {
    const users = await queryAll(`
      SELECT
        u.id,
        u.nama,
        u.email,
        u.username,
        u.role,
        u.pabrik_id,
        u.pedagang_id,
        u.status,
        u.created_at,
        p.nama_pabrik,
        ped.nama_pedagang
      FROM tabel_pengguna u
      LEFT JOIN tabel_pabrik p ON u.pabrik_id = p.id
      LEFT JOIN tabel_pedagang ped ON u.pedagang_id = ped.id
      ORDER BY u.id ASC
    `);
    return NextResponse.json({ success: true, data: users });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { nama, email, username, password, role, pabrik_id, pedagang_id, status } = body;

    if (!nama || !email || !username || !role) {
      return NextResponse.json({ success: false, error: 'Nama, Email, Username, dan Role wajib diisi' }, { status: 400 });
    }
    if (!password || password.length < 6) {
      return NextResponse.json({ success: false, error: 'Password wajib diisi, minimal 6 karakter' }, { status: 400 });
    }

    const dupError = await findDuplicateUser(username, email);
    if (dupError) {
      return NextResponse.json({ success: false, error: dupError }, { status: 409 });
    }

    let assignment;
    try {
      assignment = await resolveAssignment({ role, pabrik_id, pedagang_id, nama });
    } catch (err) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }

    const inserted = await query(`
      INSERT INTO tabel_pengguna (nama, email, username, password, role, pabrik_id, pedagang_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING id, nama, email, username, role, pabrik_id, pedagang_id, status, created_at
    `, [
      nama,
      email.trim(),
      username.toLowerCase().trim(),
      hashPassword(password),
      role,
      assignment.pabrikId,
      assignment.pedagangId,
      status || 'aktif'
    ]);

    const { password: _pw, ...safeUser } = inserted[0] || {};
    return NextResponse.json({ success: true, data: safeUser });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
