import { query, queryOne, queryAll } from '@/supabase';

const ROLES = ['super_admin', 'admin_pabrik', 'pedagang'];

/**
 * Validasi penugasan pabrik & pedagang untuk akun baru / akun yang diedit.
 * Mengembalikan { pabrikId, pedagangId } atau melempar Error dengan pesan untuk pengguna.
 * pedagang_id = 'new' → buat data pedagang baru di pabrik tersebut memakai nama akun.
 */
export async function resolveAssignment({ role, pabrik_id, pedagang_id, nama }) {
  if (!ROLES.includes(role)) {
    throw new Error('Role tidak valid');
  }

  if (role === 'super_admin') {
    return { pabrikId: pabrik_id ? Number(pabrik_id) : null, pedagangId: null };
  }

  const pabrikId = Number(pabrik_id);
  if (!pabrikId) {
    throw new Error('Pilih pabrik untuk akun Admin Pabrik / Pedagang');
  }
  const pabrik = await queryOne(`SELECT id FROM tabel_pabrik WHERE id = ?`, [pabrikId]);
  if (!pabrik) {
    throw new Error('Pabrik yang dipilih tidak ditemukan');
  }

  if (role !== 'pedagang') {
    return { pabrikId, pedagangId: null };
  }

  if (!pedagang_id || pedagang_id === 'new') {
    const inserted = await query(`
      INSERT INTO tabel_pedagang (pabrik_id, nama_pedagang, no_telepon, alamat, limit_piutang, saldo_piutang)
      VALUES (?, ?, ?, ?, ?, 0)
      RETURNING *
    `, [pabrikId, nama, '', '', 0]);
    return { pabrikId, pedagangId: inserted[0].id };
  }

  const pedagang = await queryOne(
    `SELECT id FROM tabel_pedagang WHERE id = ? AND pabrik_id = ?`,
    [Number(pedagang_id), pabrikId]
  );
  if (!pedagang) {
    throw new Error('Data pedagang tidak ditemukan di pabrik yang dipilih');
  }
  return { pabrikId, pedagangId: pedagang.id };
}

export async function findDuplicateUser(username, email, excludeId = null) {
  const rows = await queryAll(`SELECT id, username, email FROM tabel_pengguna`);
  const u = username.toLowerCase().trim();
  const e = email.toLowerCase().trim();
  const dup = rows.find((r) =>
    Number(r.id) !== Number(excludeId) &&
    ((r.username || '').toLowerCase() === u || (r.email || '').toLowerCase() === e)
  );
  if (!dup) return null;
  return (dup.username || '').toLowerCase() === u
    ? `Username "${username}" sudah dipakai`
    : `Email "${email}" sudah dipakai`;
}
