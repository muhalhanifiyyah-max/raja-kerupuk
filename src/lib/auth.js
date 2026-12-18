import crypto from 'node:crypto';

// Rekomendasi OWASP untuk PBKDF2-HMAC-SHA512
const ITERATIONS = 210000;
const LEGACY_ITERATIONS = 1000;
const KEY_LENGTH = 64;

/**
 * Hash password dengan PBKDF2-SHA512 + salt acak.
 * Format: pbkdf2$<iterasi>$<salt>$<hash>
 */
export function hashPassword(plainPassword) {
  if (!plainPassword) return '';
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(plainPassword, salt, ITERATIONS, KEY_LENGTH, 'sha512').toString('hex');
  return `pbkdf2$${ITERATIONS}$${salt}$${hash}`;
}

function parseStored(stored) {
  const parts = stored.split('$');
  if (parts[0] !== 'pbkdf2') return null;
  // Format lama: pbkdf2$salt$hash (1000 iterasi)
  if (parts.length === 3) return { iterations: LEGACY_ITERATIONS, salt: parts[1], hash: parts[2] };
  if (parts.length === 4) return { iterations: Number(parts[1]), salt: parts[2], hash: parts[3] };
  return null;
}

/**
 * Verifikasi password terhadap hash tersimpan.
 * Password plain-text di database tidak lagi diterima.
 */
export function verifyPassword(plainPassword, storedPassword) {
  if (!storedPassword || !plainPassword) return false;
  const parsed = parseStored(storedPassword);
  if (!parsed || !parsed.iterations || !parsed.salt || !parsed.hash) return false;

  const expected = Buffer.from(parsed.hash, 'hex');
  const actual = crypto.pbkdf2Sync(plainPassword, parsed.salt, parsed.iterations, expected.length || KEY_LENGTH, 'sha512');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** True jika hash tersimpan perlu di-upgrade ke parameter terbaru. */
export function needsRehash(storedPassword) {
  const parsed = storedPassword ? parseStored(storedPassword) : null;
  return !parsed || parsed.iterations < ITERATIONS;
}
