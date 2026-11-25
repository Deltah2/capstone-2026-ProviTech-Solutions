/**
 * Servicio de semillas (Seed) con datos 100% ficticios de prueba
 * Nunca utiliza datos reales de vecinos.
 */

const crypto = require('crypto');
const { getDB, setLastOp } = require('../config/db');
const { rutFrom } = require('../utils/rut');
const {
  DOCUMENTOS_ESPACIOS_REGLAS,
  UNIDADES_MAP,
  dateKey,
  addMin
} = require('../utils/reglasEspacios');

function makeOpaqueToken(seedStr) {
  const hash = crypto.createHash('sha256').update('provitech_salt_' + seedStr).digest('hex');
  return 'prov_qr_' + hash.slice(0, 16);
}

const USUARIOS_SEMILLA = [
  {
    num: 15234876,
    nombre: 'Matías Soto Vergara',
    correo: 'matias.soto.demo@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Diseño y Fabricación Digital',
    comuna: 'Providencia',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 18765432,
    nombre: 'Valentina Rojas Pinto',
    correo: 'valentina.rojas.demo@ejemplo.cl',
    tipo_usuario: 'Estudiante',
    rubro: 'Educación',
    comuna: 'Providencia',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 9876543,
    nombre: 'Ignacio Paredes León',
    correo: 'ignacio.paredes.demo@ejemplo.cl',
    tipo_usuario: 'Vecino',
    rubro: 'Servicios Profesionales',
    comuna: 'Providencia',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 20111222,
    nombre: 'Francisca Muñoz Araya',
    correo: 'francisca.munoz.demo@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Comercio y Retail',
    comuna: 'Ñuñoa',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 16543987,
    nombre: 'Diego Morales Castro',
    correo: 'diego.morales.demo@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Tecnología y Software',
    comuna: 'Providencia',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 21345678,
    nombre: 'Sofía Contreras Silva',
    correo: 'sofia.contreras.demo@ejemplo.cl',
    tipo_usuario: 'Estudiante',
    rubro: 'Videojuegos y Entretenimiento',
    comuna: 'Santiago',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 12345678,
    nombre: 'Camila Fuentes Rojas',
    correo: 'camila.fuentes@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Tecnología y Software',
    comuna: 'Providencia',
    pin: '123456',
    rol: 'usuario'
  },
  {
    num: 11111111,
    nombre: 'Administrador Hub Providencia',
    correo: 'admin@hubprovidencia.cl',
    tipo_usuario: 'Vecino',
    rubro: 'Servicios Profesionales',
    comuna: 'Providencia',
    pin: '202600',
    rol: 'admin'
  }
];

async function seedDatabase({ forceReset = false } = {}) {
  const db = getDB();
  const hoy = dateKey();
  const ahora = Date.now();
  const ahoraIso = new Date(ahora).toISOString();

  // 1. Sembrar colección espacios_reglas
  for (const reglaDoc of DOCUMENTOS_ESPACIOS_REGLAS) {
    await db.collection('espacios_reglas').replaceOne(
      { _id: reglaDoc._id },
      reglaDoc,
      { upsert: true }
    );
  }

  // 2. Sembrar usuarios ficticios de prueba (siempre asegurando que tengan su PIN de 6 dígitos y rol)
  const usuariosDocs = USUARIOS_SEMILLA.map((u) => {
    const rut = rutFrom(u.num);
    return {
      _id: rut,
      rut,
      nombre: u.nombre,
      correo: u.correo,
      tipo_usuario: u.tipo_usuario,
      rubro: u.rubro,
      comuna: u.comuna,
      pin: u.pin || '123456',
      rol: u.rol || 'usuario',
      verificado: true,
      qr_token: makeOpaqueToken(rut),
      es_semilla: true,
      creado_en: ahoraIso,
      actualizado_en: ahoraIso
    };
  });

  for (const uDoc of usuariosDocs) {
    await db.collection('usuarios').replaceOne({ _id: uDoc._id }, uDoc, { upsert: true });
  }

  const totalReservasHoy = await db.collection('reservas_trazabilidad').countDocuments({ fecha: hoy });
  if (!forceReset && totalReservasHoy > 0) {
    return { reset: false, fecha: hoy };
  }

  if (forceReset) {
    await db.collection('reservas_trazabilidad').deleteMany({});
  }

  // 3. Sembrar reservas_trazabilidad del día actual
  let seq = 1;
  const nextId = () => 'res_' + String(seq++).padStart(4, '0');

  const reservasSemilla = [
    // 4 reservas en espera de check-in (con cuenta regresiva activa en servidor)
    {
      uIdx: 0,
      espacio_id: 'laser',
      slot: '10:30',
      fin: '11:00',
      modalidad: 'bloque_rigido_30min',
      estado: 'pendiente_checkin',
      restanteSeg: 828
    },
    {
      uIdx: 1,
      espacio_id: 'imp3d',
      slot: '11:00',
      fin: '13:00',
      modalidad: 'cupo_corto_1_2h',
      presencial_requerido_min: 30,
      estado: 'pendiente_checkin',
      restanteSeg: 615
    },
    {
      uIdx: 2,
      espacio_id: 'sala1',
      slot: '10:00',
      fin: '11:00',
      modalidad: 'bloque_1h',
      estado: 'pendiente_checkin',
      restanteSeg: 422
    },
    {
      uIdx: 3,
      espacio_id: 'sala4',
      slot: '12:00',
      fin: '13:00',
      modalidad: 'bloque_1h',
      estado: 'pendiente_checkin',
      restanteSeg: 280
    },
    // Reservas ya confirmadas (en_uso) para dar contexto realista al catálogo y gráficos
    {
      uIdx: 4,
      espacio_id: 'imp3d',
      slot: '09:00',
      fin: '11:00',
      modalidad: 'cupo_corto_1_2h',
      presencial_requerido_min: 30,
      estado: 'en_uso'
    },
    {
      uIdx: 5,
      espacio_id: 'imp3d',
      slot: '14:00',
      fin: '16:00',
      modalidad: 'cupo_corto_1_2h',
      presencial_requerido_min: 30,
      estado: 'en_uso'
    },
    {
      uIdx: 4,
      espacio_id: 'laser',
      slot: '09:30',
      fin: '10:00',
      modalidad: 'bloque_rigido_30min',
      estado: 'en_uso'
    },
    {
      uIdx: 5,
      espacio_id: 'laser',
      slot: '11:30',
      fin: '12:00',
      modalidad: 'bloque_rigido_30min',
      estado: 'en_uso'
    },
    {
      uIdx: 0,
      espacio_id: 'laser',
      slot: '15:00',
      fin: '15:30',
      modalidad: 'bloque_rigido_30min',
      estado: 'en_uso'
    },
    {
      uIdx: 1,
      espacio_id: 'sala1',
      slot: '14:00',
      fin: '15:00',
      modalidad: 'bloque_1h',
      estado: 'en_uso'
    },
    {
      uIdx: 2,
      espacio_id: 'sala4',
      slot: '10:00',
      fin: '11:00',
      modalidad: 'bloque_1h',
      estado: 'en_uso'
    },
    {
      uIdx: 4,
      espacio_id: 'cowork',
      slot: 'DIA',
      fin: '18:00',
      modalidad: 'pase_diario_libre',
      estado: 'en_uso'
    },
    {
      uIdx: 5,
      espacio_id: 'gamer',
      slot: 'DIA',
      fin: '18:00',
      modalidad: 'pase_diario_libre',
      estado: 'en_uso'
    },
    // Ejemplo de reserva liberada por No-Show temprano hoy (trazabilidad histórica)
    {
      uIdx: 3,
      espacio_id: 'laser',
      slot: '09:00',
      fin: '09:30',
      modalidad: 'bloque_rigido_30min',
      estado: 'liberada_no_show'
    }
  ];

  for (const item of reservasSemilla) {
    const user = usuariosDocs[item.uIdx];
    const unidad = UNIDADES_MAP[item.espacio_id];
    const esPendiente = item.estado === 'pendiente_checkin';
    const esEnUso = item.estado === 'en_uso';
    const esNoShow = item.estado === 'liberada_no_show';

    const eventos = [{ tipo: 'reserva_creada', ts: new Date(ahora - 12 * 60 * 1000).toISOString() }];
    if (esEnUso) {
      eventos.push({ tipo: 'check_in_confirmado', ts: new Date(ahora - 5 * 60 * 1000).toISOString(), metodo: 'qr' });
    } else if (esNoShow) {
      const expTs = new Date(ahora - 20 * 60 * 1000).toISOString();
      eventos.push(
        { tipo: 'tolerancia_expirada', ts: expTs },
        { tipo: 'bloque_liberado_automaticamente', ts: expTs }
      );
    }

    const doc = {
      _id: nextId(),
      usuario_rut: user.rut,
      usuario_nombre: user.nombre,
      espacio_id: item.espacio_id,
      espacio_nombre: unidad.nombre_completo,
      fecha: hoy,
      slot: item.slot,
      bloque: {
        inicio: item.slot === 'DIA' ? '09:00' : item.slot,
        fin: item.fin || addMin(item.slot, 60)
      },
      modalidad: item.modalidad,
      estado: item.estado,
      deadline_ts: esPendiente ? ahora + item.restanteSeg * 1000 : null,
      check_in: {
        tolerancia_min: 15,
        confirmado_en: esEnUso ? new Date(ahora - 5 * 60 * 1000).toISOString() : null,
        metodo: esEnUso ? 'qr' : null
      },
      eventos,
      es_semilla: true
    };

    if (item.presencial_requerido_min) {
      doc.presencial_requerido_min = item.presencial_requerido_min;
    }

    await db.collection('reservas_trazabilidad').insertOne(doc);
  }

  setLastOp(`db.reservas_trazabilidad.find({ fecha: "${hoy}" })`);
  return { reset: true, fecha: hoy, totalSemillas: reservasSemilla.length };
}

module.exports = {
  seedDatabase,
  makeOpaqueToken
};
