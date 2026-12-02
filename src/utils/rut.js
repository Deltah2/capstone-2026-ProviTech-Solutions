/**
 * Utilidades de validación y formateo de RUT chileno (Módulo 11)
 * y listas estandarizadas cerradas para evitar "datos sucios".
 */

const { validarPassword } = require('./password');

const TIPOS_USUARIO = ['Vecino', 'Emprendedor', 'Estudiante'];

const COMUNAS = [
  'Providencia',
  'Ñuñoa',
  'Las Condes',
  'Santiago',
  'Vitacura',
  'La Reina',
  'Otra comuna'
];

const RUBROS = [
  'Tecnología y Software',
  'Diseño y Fabricación Digital',
  'Comercio y Retail',
  'Gastronomía',
  'Educación',
  'Salud y Bienestar',
  'Servicios Profesionales',
  'Arte y Cultura',
  'Videojuegos y Entretenimiento',
  'Otro'
];

function rutClean(v) {
  return String(v ?? '').replace(/[^0-9kK]/g, '').toUpperCase();
}

function rutDV(cuerpo) {
  let s = 0;
  let m = 2;
  const str = String(cuerpo);
  for (let i = str.length - 1; i >= 0; i--) {
    s += Number(str[i]) * m;
    m = m === 7 ? 2 : m + 1;
  }
  const r = 11 - (s % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

function rutFormat(v) {
  const c = rutClean(v);
  if (c.length < 2) return c;
  const cuerpo = c.slice(0, -1);
  const dv = c.slice(-1);
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}

function rutValid(v) {
  const c = rutClean(v);
  if (!/^\d{7,8}[0-9K]$/.test(c)) return false;
  return rutDV(c.slice(0, -1)) === c.slice(-1);
}

function rutFrom(n) {
  const str = String(n);
  return rutFormat(str + rutDV(str));
}

function rutMask(r) {
  const formatted = rutFormat(r);
  return formatted.replace(/\.(\d{3})-/, '.***-');
}

function validarDatosUsuario(payload = {}) {
  const errores = [];
  const rut = rutFormat(payload.rut || '');
  const nombre = String(payload.nombre || '').trim().replace(/\s+/g, ' ');
  const correo = String(payload.correo || '').trim().toLowerCase();
  const tipo_usuario = String(payload.tipo_usuario || payload.tipo || '').trim();
  const comuna = String(payload.comuna || '').trim();
  const rubro = String(payload.rubro || '').trim();
  const claveRaw = payload.password !== undefined ? payload.password : payload.clave !== undefined ? payload.clave : payload.pin;
  const checkClave = validarPassword(claveRaw);

  if (!rutValid(rut)) {
    errores.push('RUT inválido (dígito verificador no coincide).');
  }
  if (!checkClave.ok) {
    errores.push(checkClave.error);
  }
  if (nombre.split(/\s+/).filter(Boolean).length < 2) {
    errores.push('Debes ingresar nombre y apellido.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(correo)) {
    errores.push('El formato del correo electrónico no es válido.');
  }
  if (!TIPOS_USUARIO.includes(tipo_usuario)) {
    errores.push('Tipo de usuario no pertenece a la lista estandarizada.');
  }
  if (!COMUNAS.includes(comuna)) {
    errores.push('Comuna no pertenece a la lista estandarizada.');
  }
  if (!RUBROS.includes(rubro)) {
    errores.push('Rubro / Ocupación no pertenece a la lista estandarizada.');
  }

  return {
    ok: errores.length === 0,
    errores,
    datos: {
      rut,
      nombre,
      correo,
      tipo_usuario,
      comuna,
      rubro,
      password: checkClave.value || ''
    }
  };
}

module.exports = {
  TIPOS_USUARIO,
  COMUNAS,
  RUBROS,
  rutClean,
  rutDV,
  rutFormat,
  rutValid,
  rutFrom,
  rutMask,
  validarDatosUsuario
};
