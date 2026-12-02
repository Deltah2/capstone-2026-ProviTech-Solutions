/**
 * Utilidades criptográficas de contraseña (scrypt + salt aleatorio por usuario)
 * - Compatible con contraseñas alfanuméricas y PINs de 6+ caracteres
 * - Sin dependencias nativas externas (100% Node.js crypto estándar)
 */

const crypto = require('crypto');

const SCRYPT_PREFIX = 'scrypt$';

function validarPassword(plain) {
  const str = String(plain ?? '');
  if (str.length < 6) {
    return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
  }
  if (str.length > 64) {
    return { ok: false, error: 'La contraseña no puede superar los 64 caracteres.' };
  }
  return { ok: true, value: str };
}

function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${SCRYPT_PREFIX}${salt}$${derived}`;
}

function verifyPassword(plain, userDoc) {
  if (!userDoc || plain === undefined || plain === null) return false;
  const candidate = String(plain);

  // 1. Verificar contra password_hash seguro (scrypt)
  if (typeof userDoc.password_hash === 'string' && userDoc.password_hash.startsWith(SCRYPT_PREFIX)) {
    const parts = userDoc.password_hash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, storedHex] = parts;
    try {
      const derived = crypto.scryptSync(candidate, salt, 64);
      const stored = Buffer.from(storedHex, 'hex');
      if (derived.length !== stored.length) return false;
      return crypto.timingSafeEqual(derived, stored);
    } catch {
      return false;
    }
  }

  // 2. Compatibilidad con cuentas semilla o antiguas que solo tenían campo pin
  if (userDoc.pin !== undefined && userDoc.pin !== null) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(String(userDoc.pin));
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  return false;
}

function hashOtpCode(code, salt = '') {
  return crypto
    .createHash('sha256')
    .update(`provitech_otp_${salt}_${String(code).trim()}`)
    .digest('hex');
}

function generateOtpCode6() {
  return String(crypto.randomInt(100000, 1000000));
}

function maskEmail(email) {
  const str = String(email || '').trim();
  const [local, domain] = str.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
}

function sanitizeUser(userDoc) {
  if (!userDoc) return null;
  const copy = { ...userDoc };
  delete copy.password_hash;
  delete copy.pin;
  return copy;
}

module.exports = {
  validarPassword,
  hashPassword,
  verifyPassword,
  hashOtpCode,
  generateOtpCode6,
  maskEmail,
  sanitizeUser
};
