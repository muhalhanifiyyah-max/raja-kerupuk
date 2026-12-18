import { NextResponse } from 'next/server';
import { getSession, canAccessPabrik } from '@/lib/guard';
import { query, queryOne, postgrestRequest } from '@/supabase';
import { invalidateConsolidationCache } from '@/accounting';

const CHUNK = 150;

// DELETE via PostgREST; abaikan tabel yang tidak ada di database (PGRST205)
async function restDelete(endpoint) {
  try {
    await postgrestRequest(endpoint, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  } catch (err) {
    if (String(err.message).includes('PGRST205')) return;
    throw err;
  }
}

async function restIds(endpoint) {
  try {
    const rows = await postgrestRequest(endpoint);
    return Array.isArray(rows) ? rows.map((r) => r.id) : [];
  } catch (err) {
    if (String(err.message).includes('PGRST205')) return [];
    throw err;
  }
}

async function deleteByIds(table, column, ids) {
  for (let i = 0; i < ids.length; i += CHUNK) {
    await restDelete(`${table}?${column}=in.(${ids.slice(i, i + CHUNK).join(',')})`);
  }
}

async function deletePabrikCascade(pabrikId) {
  const pid = `pabrik_id=eq.${pabrikId}`;

  // 1. Baris jurnal detail (dirujuk RESTRICT oleh akun perkiraan)
  const jurnalIds = await restIds(`tabel_jurnal_transaksi?${pid}&select=id`);
  await deleteByIds('tabel_jurnal_detail', 'jurnal_id', jurnalIds);
  const akunIds = await restIds(`tabel_akun_perkiraan?${pid}&select=id`);
  await deleteByIds('tabel_jurnal_detail', 'akun_id', akunIds);

  // 2. Transaksi yang merujuk pedagang/produk/akun dengan RESTRICT
  await restDelete(`tabel_transaksi_distribusi?${pid}`);
  await restDelete(`tabel_transaksi_setoran?${pid}`);
  await restDelete(`tabel_transaksi_pembelian?${pid}`);

  // 3. Akun pengguna yang terikat ke pabrik ini
  //    Admin pabrik & pedagang dihapus; super admin hanya dilepas dari pabrik.
  await restDelete(`tabel_pengguna?${pid}&role=in.(admin_pabrik,pedagang)`);
  try {
    await postgrestRequest(`tabel_pengguna?${pid}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ pabrik_id: null, pedagang_id: null })
    });
  } catch (err) {
    if (!String(err.message).includes('PGRST205')) throw err;
  }

  // 4. Jurnal, master data, lalu pabrik itu sendiri
  await restDelete(`tabel_jurnal_transaksi?${pid}`);
  await restDelete(`tabel_pedagang?${pid}`);
  await restDelete(`tabel_produk?${pid}`);
  await restDelete(`tabel_akun_perkiraan?${pid}`);
  await restDelete(`tabel_pabrik?id=eq.${pabrikId}`);
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const pabrik = await queryOne(`SELECT * FROM tabel_pabrik WHERE id = ?`, [Number(id)]);
    if (!pabrik || !canAccessPabrik(await getSession(request), pabrik.id)) {
      return NextResponse.json({ success: false, error: 'Pabrik tidak ditemukan' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: pabrik });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { nama_pabrik, alamat, telepon, penanggung_jawab } = body;

    if (!nama_pabrik) {
      return NextResponse.json({ success: false, error: 'Nama pabrik wajib diisi' }, { status: 400 });
    }

    const updated = await query(`
      UPDATE tabel_pabrik 
      SET nama_pabrik = ?, alamat = ?, telepon = ?, penanggung_jawab = ?
      WHERE id = ?
      RETURNING *
    `, [nama_pabrik, alamat || '', telepon || '', penanggung_jawab || '', Number(id)]);

    if (!updated || updated.length === 0) {
      return NextResponse.json({ success: false, error: 'Pabrik tidak ditemukan' }, { status: 404 });
    }

    invalidateConsolidationCache();

    return NextResponse.json({ success: true, data: updated[0] });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { id } = await params;
    
    // Pastikan pabrik ada
    const pabrik = await queryOne(`SELECT id, nama_pabrik FROM tabel_pabrik WHERE id = ?`, [Number(id)]);
    if (!pabrik) {
      return NextResponse.json({ success: false, error: 'Pabrik tidak ditemukan' }, { status: 404 });
    }

    // Hapus data turunan secara berurutan. CASCADE dari tabel_pabrik saja tidak cukup:
    // tabel_jurnal_detail.akun_id, tabel_transaksi_distribusi.pedagang_id/produk_id, dll.
    // memakai ON DELETE RESTRICT sehingga Postgres menolak penghapusan pabrik.
    await deletePabrikCascade(Number(id));

    invalidateConsolidationCache();

    return NextResponse.json({ 
      success: true, 
      message: `Pabrik "${pabrik.nama_pabrik}" dan seluruh data terkait berhasil dihapus.` 
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
