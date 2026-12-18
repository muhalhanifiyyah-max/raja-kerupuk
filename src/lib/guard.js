import { NextResponse } from 'next/server';
import { queryOne } from '@/supabase';
import { readTokenFromRequest, verifySessionToken } from '@/lib/session';

/** Sesi terverifikasi untuk request ini (proxy sudah menolak request tanpa sesi). */
export async function getSession(request) {
  return verifySessionToken(readTokenFromRequest(request));
}

export function isSuperAdmin(session) {
  return session?.role === 'super_admin';
}

/**
 * Pabrik yang boleh dipakai request ini.
 * Super admin bebas memilih (requested); peran lain selalu dikunci ke pabrik sesinya.
 */
export function scopePabrikId(session, requested) {
  if (isSuperAdmin(session)) {
    return requested ? Number(requested) : null;
  }
  return session?.pabrik_id ?? null;
}

/** Pedagang yang boleh dipakai: akun pedagang dikunci ke dirinya sendiri. */
export function scopePedagangId(session, requested) {
  if (session?.role === 'pedagang') {
    return session.pedagang_id ?? null;
  }
  return requested ? Number(requested) : null;
}

/**
 * Query params dengan pabrik_id (dan pedagang_id untuk akun pedagang) dikunci ke sesi.
 * Dipakai semua route GET agar pengguna non-super-admin tidak bisa membaca pabrik lain.
 */
export async function scopedSearchParams(request) {
  const params = new URL(request.url).searchParams;
  const session = await getSession(request);
  if (session && !isSuperAdmin(session)) {
    params.set('pabrik_id', String(session.pabrik_id ?? ''));
    if (session.role === 'pedagang') {
      params.set('pedagang_id', String(session.pedagang_id ?? ''));
    }
  }
  return params;
}

export function canAccessPabrik(session, pabrikId) {
  if (isSuperAdmin(session)) return true;
  return pabrikId != null && Number(pabrikId) === Number(session?.pabrik_id);
}

/**
 * Pastikan baris `table` dengan id tsb milik pabrik yang boleh diakses sesi ini.
 * Mengembalikan baris, atau null jika tidak ada / bukan milik pabrik sesi.
 */
export async function loadOwnedRow(session, table, id) {
  if (!Number.isInteger(Number(id)) || Number(id) <= 0) return null;
  const row = await queryOne(`SELECT * FROM ${table} WHERE id = ?`, [Number(id)]);
  if (!row) return null;
  return canAccessPabrik(session, row.pabrik_id) ? row : null;
}

export function forbidden(message = 'Anda tidak memiliki akses ke data ini', headers) {
  return NextResponse.json({ success: false, error: message }, { status: 403, headers });
}

export function notFound(message = 'Data tidak ditemukan', headers) {
  return NextResponse.json({ success: false, error: message }, { status: 404, headers });
}
