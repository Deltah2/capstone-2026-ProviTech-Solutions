/**
 * Servicio de semillas (Seed) con datos 100% ficticios de prueba
 * - Usuarios con contraseñas hasheadas con scrypt (123456 usuarios / 202600 admin)
 * - Salas, reservas de hoy + historial reciente (< 30 días)
 * - Visitas reales de Cowork (dentro ahora + salidas completadas hoy)
 * - Estadísticas mensuales históricas (últimos 5 meses previos)
 * - Bitácora inicial de trazabilidad
 */

const crypto = require('crypto');
const { getDB, setLastOp } = require('../config/db');
const { rutFrom } = require('../utils/rut');
const { hashPassword } = require('../utils/password');
const {
  DOCUMENTOS_ESPACIOS_REGLAS,
  UNIDADES_MAP,
  dateKey,
  offsetDateKey,
  getLastNMonths,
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
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 18765432,
    nombre: 'Valentina Rojas Pinto',
    correo: 'valentina.rojas.demo@ejemplo.cl',
    tipo_usuario: 'Estudiante',
    rubro: 'Educación',
    comuna: 'Providencia',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 9876543,
    nombre: 'Ignacio Paredes León',
    correo: 'ignacio.paredes.demo@ejemplo.cl',
    tipo_usuario: 'Vecino',
    rubro: 'Servicios Profesionales',
    comuna: 'Providencia',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 20111222,
    nombre: 'Francisca Muñoz Araya',
    correo: 'francisca.munoz.demo@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Comercio y Retail',
    comuna: 'Ñuñoa',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 16543987,
    nombre: 'Diego Morales Castro',
    correo: 'diego.morales.demo@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Tecnología y Software',
    comuna: 'Providencia',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 21345678,
    nombre: 'Sofía Contreras Silva',
    correo: 'sofia.contreras.demo@ejemplo.cl',
    tipo_usuario: 'Estudiante',
    rubro: 'Videojuegos y Entretenimiento',
    comuna: 'Santiago',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 12345678,
    nombre: 'Camila Fuentes Rojas',
    correo: 'camila.fuentes@ejemplo.cl',
    tipo_usuario: 'Emprendedor',
    rubro: 'Tecnología y Software',
    comuna: 'Providencia',
    password_plain: '123456',
    rol: 'usuario'
  },
  {
    num: 11111111,
    nombre: 'Administrador Hub Providencia',
    correo: 'admin@hubprovidencia.cl',
    tipo_usuario: 'Vecino',
    rubro: 'Servicios Profesionales',
    comuna: 'Providencia',
    password_plain: '202600',
    rol: 'admin'
  }
];

async function seedDatabase({ forceReset = false } = {}) {
  const db = getDB();
  const hoy = dateKey();
  const ahora = Date.now();
  const ahoraIso = new Date(ahora).toISOString();

  // 1. Sembrar colección espacios_reglas (conservando estado de bloqueo si no es forceReset)
  for (const reglaDoc of DOCUMENTOS_ESPACIOS_REGLAS) {
    const existing = !forceReset ? await db.collection('espacios_reglas').findOne({ _id: reglaDoc._id }) : null;
    await db.collection('espacios_reglas').replaceOne(
      { _id: reglaDoc._id },
      {
        ...reglaDoc,
        habilitado: existing ? existing.habilitado !== false : true,
        motivo_bloqueo: existing ? existing.motivo_bloqueo || '' : ''
      },
      { upsert: true }
    );
  }

  // 2. Sembrar usuarios ficticios de prueba (con password_hash seguro)
  const usuariosDocs = [];
  for (const u of USUARIOS_SEMILLA) {
    const rut = rutFrom(u.num);
    const existing = !forceReset ? await db.collection('usuarios').findOne({ _id: rut }) : null;
    const doc = {
      _id: rut,
      rut,
      nombre: existing?.nombre || u.nombre,
      correo: existing?.correo || u.correo,
      tipo_usuario: existing?.tipo_usuario || u.tipo_usuario,
      rubro: existing?.rubro || u.rubro,
      comuna: existing?.comuna || u.comuna,
      password_hash:
        existing?.password_hash && !forceReset ? existing.password_hash : hashPassword(u.password_plain),
      rol: u.rol || 'usuario',
      verificado: true,
      qr_token: existing?.qr_token || makeOpaqueToken(rut),
      es_semilla: true,
      creado_en: existing?.creado_en || ahoraIso,
      actualizado_en: ahoraIso
    };
    await db.collection('usuarios').replaceOne({ _id: doc._id }, doc, { upsert: true });
    usuariosDocs.push(doc);
  }

  // 3. Sembrar estadísticas mensuales históricas (5 meses anteriores al actual) si no existen o forceReset
  const ultimos6Meses = getLastNMonths(6);
  const mesesPrevios = ultimos6Meses.slice(0, 5);
  const baseMensual = [
    { salas: 184, cowork: 312, noshows: 28, por_espacio: { imp3d: 34, laser: 48, sala1: 42, sala4: 32, gamer: 28, cowork: 312 } },
    { salas: 205, cowork: 356, noshows: 24, por_espacio: { imp3d: 40, laser: 54, sala1: 46, sala4: 35, gamer: 30, cowork: 356 } },
    { salas: 228, cowork: 398, noshows: 21, por_espacio: { imp3d: 45, laser: 60, sala1: 50, sala4: 41, gamer: 32, cowork: 398 } },
    { salas: 246, cowork: 430, noshows: 19, por_espacio: { imp3d: 50, laser: 66, sala1: 54, sala4: 44, gamer: 32, cowork: 430 } },
    { salas: 268, cowork: 472, noshows: 17, por_espacio: { imp3d: 56, laser: 72, sala1: 58, sala4: 48, gamer: 34, cowork: 472 } }
  ];

  for (let i = 0; i < mesesPrevios.length; i++) {
    const mInfo = mesesPrevios[i];
    const exM = !forceReset ? await db.collection('estadisticas_mensuales').findOne({ _id: mInfo.mes }) : null;
    if (!exM || forceReset) {
      const b = baseMensual[i];
      await db.collection('estadisticas_mensuales').replaceOne(
        { _id: mInfo.mes },
        {
          _id: mInfo.mes,
          mes: mInfo.mes,
          label: mInfo.label,
          salas: b.salas,
          cowork: b.cowork,
          total: b.salas + b.cowork,
          noshows: b.noshows,
          por_espacio: b.por_espacio,
          es_semilla: true
        },
        { upsert: true }
      );
    }
  }

  const totalReservasHoy = await db.collection('reservas_trazabilidad').countDocuments({ fecha: hoy });
  const totalVisitasHoy = await db.collection('visitas_cowork').countDocuments({ fecha: hoy });

  if (!forceReset && totalReservasHoy > 0 && totalVisitasHoy > 0) {
    return { reset: false, fecha: hoy };
  }

  if (forceReset) {
    await db.collection('reservas_trazabilidad').deleteMany({});
    await db.collection('visitas_cowork').deleteMany({});
    await db.collection('eventos_auditoria').deleteMany({});
    await db.collection('codigos_recuperacion').deleteMany({});
  }

  // 4. Sembrar reservas_trazabilidad del día actual + últimos días (dentro de 30 días)
  let seq = 1;
  const nextId = () => 'res_' + String(seq++).padStart(4, '0');

  if (forceReset || totalReservasHoy === 0) {
    const reservasSemilla = [
      // Pendientes de check-in hoy (cuenta regresiva 15 min)
      { uIdx: 0, fecha: hoy, espacio_id: 'laser', slot: '10:30', fin: '11:00', modalidad: 'bloque_rigido_30min', estado: 'pendiente_checkin', restanteSeg: 828 },
      { uIdx: 1, fecha: hoy, espacio_id: 'imp3d', slot: '11:00', fin: '13:00', modalidad: 'cupo_corto_1_2h', presencial_requerido_min: 30, estado: 'pendiente_checkin', restanteSeg: 615 },
      { uIdx: 2, fecha: hoy, espacio_id: 'sala1', slot: '10:00', fin: '11:00', modalidad: 'bloque_1h', estado: 'pendiente_checkin', restanteSeg: 422 },
      { uIdx: 6, fecha: hoy, espacio_id: 'sala4', slot: '12:00', fin: '13:00', modalidad: 'bloque_1h', estado: 'pendiente_checkin', restanteSeg: 740 },
      // Actualmente en uso (salas ocupadas en tiempo real)
      { uIdx: 4, fecha: hoy, espacio_id: 'imp3d', slot: '09:00', fin: '11:00', modalidad: 'cupo_corto_1_2h', presencial_requerido_min: 30, estado: 'en_uso', minAtras: 48 },
      { uIdx: 3, fecha: hoy, espacio_id: 'sala4', slot: '10:00', fin: '11:00', modalidad: 'bloque_1h', estado: 'en_uso', minAtras: 32 },
      { uIdx: 5, fecha: hoy, espacio_id: 'gamer', slot: 'DIA', fin: '18:00', modalidad: 'pase_diario_libre', estado: 'en_uso', minAtras: 55 },
      // Completadas temprano hoy (ya registraron salida)
      { uIdx: 0, fecha: hoy, espacio_id: 'sala1', slot: '09:00', fin: '10:00', modalidad: 'bloque_1h', estado: 'completada', duracion_min: 54 },
      { uIdx: 5, fecha: hoy, espacio_id: 'laser', slot: '09:30', fin: '10:00', modalidad: 'bloque_rigido_30min', estado: 'completada', duracion_min: 28 },
      // Liberada por No-Show hoy
      { uIdx: 3, fecha: hoy, espacio_id: 'laser', slot: '09:00', fin: '09:30', modalidad: 'bloque_rigido_30min', estado: 'liberada_no_show' },
      // Historial reciente (< 30 días) para que los usuarios vean su historial de 30 días
      { uIdx: 0, fecha: offsetDateKey(-3), espacio_id: 'imp3d', slot: '14:00', fin: '16:00', modalidad: 'cupo_corto_1_2h', estado: 'completada', duracion_min: 112 },
      { uIdx: 0, fecha: offsetDateKey(-8), espacio_id: 'sala1', slot: '11:00', fin: '12:00', modalidad: 'bloque_1h', estado: 'completada', duracion_min: 58 },
      { uIdx: 1, fecha: offsetDateKey(-2), espacio_id: 'sala4', slot: '15:00', fin: '16:00', modalidad: 'bloque_1h', estado: 'completada', duracion_min: 60 },
      { uIdx: 2, fecha: offsetDateKey(-5), espacio_id: 'sala1', slot: '16:00', fin: '17:00', modalidad: 'bloque_1h', estado: 'completada', duracion_min: 50 },
      { uIdx: 6, fecha: offsetDateKey(-4), espacio_id: 'laser', slot: '11:00', fin: '11:30', modalidad: 'bloque_rigido_30min', estado: 'completada', duracion_min: 30 },
      { uIdx: 6, fecha: offsetDateKey(-11), espacio_id: 'imp3d', slot: '10:00', fin: '12:00', modalidad: 'cupo_corto_1_2h', estado: 'completada', duracion_min: 105 },
      { uIdx: 4, fecha: offsetDateKey(-6), espacio_id: 'sala4', slot: '10:00', fin: '11:00', modalidad: 'bloque_1h', estado: 'liberada_no_show' },
      { uIdx: 5, fecha: offsetDateKey(-1), espacio_id: 'gamer', slot: 'DIA', fin: '18:00', modalidad: 'pase_diario_libre', estado: 'completada', duracion_min: 145 }
    ];

    for (const item of reservasSemilla) {
      const user = usuariosDocs[item.uIdx];
      const unidad = UNIDADES_MAP[item.espacio_id];
      const esPendiente = item.estado === 'pendiente_checkin';
      const esEnUso = item.estado === 'en_uso';
      const esCompletada = item.estado === 'completada';
      const esNoShow = item.estado === 'liberada_no_show';

      const entradaIso = new Date(ahora - (item.minAtras || 70) * 60000).toISOString();
      const salidaIso = esCompletada ? new Date(ahora - 12 * 60000).toISOString() : null;

      const eventos = [{ tipo: 'reserva_creada', ts: new Date(ahora - 95 * 60000).toISOString() }];
      if (esEnUso || esCompletada) {
        eventos.push({ tipo: 'check_in_confirmado', ts: entradaIso, metodo: 'totem_qr' });
      }
      if (esCompletada) {
        eventos.push({ tipo: 'salida_registrada', ts: salidaIso, metodo: 'totem_qr_salida' });
      }
      if (esNoShow) {
        const expTs = new Date(ahora - 25 * 60000).toISOString();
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
        fecha: item.fecha,
        slot: item.slot,
        bloque: {
          inicio: item.slot === 'DIA' ? '09:00' : item.slot,
          fin: item.fin || addMin(item.slot, 60)
        },
        modalidad: item.modalidad,
        estado: item.estado,
        deadline_ts: esPendiente ? ahora + item.restanteSeg * 1000 : null,
        hora_salida: salidaIso,
        duracion_min: item.duracion_min || null,
        metodo_salida: esCompletada ? 'totem_qr_salida' : null,
        check_in: {
          tolerancia_min: 15,
          confirmado_en: esEnUso || esCompletada ? entradaIso : null,
          metodo: esEnUso || esCompletada ? 'totem_qr' : null
        },
        eventos,
        es_semilla: true
      };

      if (item.presencial_requerido_min) {
        doc.presencial_requerido_min = item.presencial_requerido_min;
      }

      await db.collection('reservas_trazabilidad').insertOne(doc);
    }
  }

  // 5. Sembrar visitas_cowork reales (personas dentro ahora + personas que ya salieron hoy + días previos)
  if (forceReset || totalVisitasHoy === 0) {
    const visitasSemilla = [
      // Actualmente DENTRO del Cowork (6 personas en vivo)
      { id: 'cw_0001', uIdx: 0, fecha: hoy, estado: 'dentro', minAtras: 82, metodo_entrada: 'totem_qr' },
      { id: 'cw_0002', uIdx: 1, fecha: hoy, estado: 'dentro', minAtras: 54, metodo_entrada: 'totem_rut' },
      { id: 'cw_0003', uIdx: 2, fecha: hoy, estado: 'dentro', minAtras: 125, metodo_entrada: 'totem_qr' },
      { id: 'cw_0004', uIdx: 3, fecha: hoy, estado: 'dentro', minAtras: 38, metodo_entrada: 'totem_qr' },
      { id: 'cw_0005', uIdx: 4, fecha: hoy, estado: 'dentro', minAtras: 160, metodo_entrada: 'admin_manual' },
      { id: 'cw_0006', uIdx: 6, fecha: hoy, estado: 'dentro', minAtras: 19, metodo_entrada: 'totem_qr' },
      // Visitas finalizadas hoy (ya registraron salida)
      { id: 'cw_0007', uIdx: 5, fecha: hoy, estado: 'finalizada', minAtras: 185, duracion_min: 115, metodo_entrada: 'totem_qr', metodo_salida: 'totem_qr_salida' },
      { id: 'cw_0008', nombre: 'Visitante Emprendedor (Pase Día)', rut: '17.445.220-1', fecha: hoy, estado: 'finalizada', minAtras: 210, duracion_min: 140, metodo_entrada: 'admin_manual', metodo_salida: 'admin_manual' },
      { id: 'cw_0009', nombre: 'Catalina Herrera (Cowork)', rut: '19.320.114-K', fecha: hoy, estado: 'finalizada', minAtras: 150, duracion_min: 92, metodo_entrada: 'totem_rut', metodo_salida: 'portal_web_salida' },
      // Visitas de días recientes (dentro de 30 días, aportan al flujo del mes actual)
      { id: 'cw_0010', uIdx: 0, fecha: offsetDateKey(-1), estado: 'finalizada', duracion_min: 165, metodo_entrada: 'totem_qr', metodo_salida: 'totem_qr_salida' },
      { id: 'cw_0011', uIdx: 1, fecha: offsetDateKey(-1), estado: 'finalizada', duracion_min: 120, metodo_entrada: 'totem_rut', metodo_salida: 'totem_rut_salida' },
      { id: 'cw_0012', uIdx: 4, fecha: offsetDateKey(-2), estado: 'finalizada', duracion_min: 210, metodo_entrada: 'totem_qr', metodo_salida: 'cierre_automatico_jornada' },
      { id: 'cw_0013', uIdx: 6, fecha: offsetDateKey(-2), estado: 'finalizada', duracion_min: 95, metodo_entrada: 'totem_qr', metodo_salida: 'portal_web_salida' },
      { id: 'cw_0014', uIdx: 2, fecha: offsetDateKey(-3), estado: 'finalizada', duracion_min: 130, metodo_entrada: 'totem_qr', metodo_salida: 'totem_qr_salida' },
      { id: 'cw_0015', uIdx: 3, fecha: offsetDateKey(-4), estado: 'finalizada', duracion_min: 180, metodo_entrada: 'admin_manual', metodo_salida: 'admin_manual' }
    ];

    for (const v of visitasSemilla) {
      const user = v.uIdx !== undefined ? usuariosDocs[v.uIdx] : null;
      const entradaMs = v.fecha === hoy ? ahora - (v.minAtras || 60) * 60000 : ahora - 48 * 3600000;
      const salidaMs = v.estado === 'finalizada' ? entradaMs + (v.duracion_min || 90) * 60000 : null;
      await db.collection('visitas_cowork').insertOne({
        _id: v.id,
        usuario_rut: user ? user.rut : v.rut,
        usuario_nombre: user ? user.nombre : v.nombre,
        espacio_id: 'cowork',
        fecha: v.fecha,
        estado: v.estado,
        hora_entrada: new Date(entradaMs).toISOString(),
        hora_salida: salidaMs ? new Date(salidaMs).toISOString() : null,
        duracion_min: v.estado === 'finalizada' ? v.duracion_min || 90 : null,
        metodo_entrada: v.metodo_entrada,
        metodo_salida: v.metodo_salida || null,
        es_semilla: true
      });
    }
  }

  // 6. Sembrar bitácora inicial de trazabilidad si está vacía
  const totalEvs = await db.collection('eventos_auditoria').countDocuments({});
  if (forceReset || totalEvs === 0) {
    const evsIniciales = [
      { tipo: 'cowork_entrada', titulo: 'Ingreso a Cowork', usuario_nombre: 'Camila Fuentes Rojas', espacio_id: 'cowork', espacio_nombre: 'Cowork', metodo: 'totem_qr', minAtras: 19 },
      { tipo: 'check_in_confirmado', titulo: 'Check-in confirmado · Sala 4', usuario_nombre: 'Francisca Muñoz Araya', espacio_id: 'sala4', espacio_nombre: 'Sala 4', metodo: 'totem_qr', minAtras: 32 },
      { tipo: 'cowork_entrada', titulo: 'Ingreso a Cowork', usuario_nombre: 'Francisca Muñoz Araya', espacio_id: 'cowork', espacio_nombre: 'Cowork', metodo: 'totem_qr', minAtras: 38 },
      { tipo: 'check_in_confirmado', titulo: 'Check-in confirmado · Impresión 3D', usuario_nombre: 'Diego Morales Castro', espacio_id: 'imp3d', espacio_nombre: 'Laboratorio Impresión 3D', metodo: 'totem_qr', minAtras: 48 },
      { tipo: 'cowork_salida', titulo: 'Salida de Cowork (1h 55m)', usuario_nombre: 'Sofía Contreras Silva', espacio_id: 'cowork', espacio_nombre: 'Cowork', metodo: 'totem_qr_salida', minAtras: 70 },
      { tipo: 'liberada_no_show', titulo: 'Bloque liberado por No-Show · Corte Láser', usuario_nombre: 'Francisca Muñoz Araya', espacio_id: 'laser', espacio_nombre: 'Laboratorio Corte Láser', metodo: 'worker_15m', minAtras: 85 }
    ];
    for (let i = 0; i < evsIniciales.length; i++) {
      const e = evsIniciales[i];
      const tMs = ahora - e.minAtras * 60000;
      await db.collection('eventos_auditoria').insertOne({
        _id: `ev_seed_${i + 1}`,
        tipo: e.tipo,
        titulo: e.titulo,
        usuario_nombre: e.usuario_nombre,
        espacio_id: e.espacio_id,
        espacio_nombre: e.espacio_nombre,
        metodo: e.metodo,
        fecha: hoy,
        ts: new Date(tMs).toISOString(),
        ts_ms: tMs
      });
    }
  }

  setLastOp(`db.reservas_trazabilidad.find({ fecha: "${hoy}" })`);
  return { reset: true, fecha: hoy };
}

module.exports = {
  seedDatabase,
  makeOpaqueToken
};
