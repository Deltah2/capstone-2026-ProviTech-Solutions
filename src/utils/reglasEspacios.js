/**
 * Reglas de negocio por espacio y utilidades de horario — Hub Providencia
 */

const TOLERANCIA_MIN = 15;
const TOLERANCIA_MS = TOLERANCIA_MIN * 60 * 1000;

const GRUPOS_ESPACIOS = [
  {
    id: 'imp3d',
    nombre: 'Laboratorio Impresión 3D',
    icon: 'box',
    badge: 'Modalidad por Cupos (1-2h / 3-5h) · 30 min presenciales requeridos',
    desc: 'Deja tu pieza imprimiendo: solo necesitas estar presente para la configuración.',
    unidades: [{ id: 'imp3d', nombre: 'Impresión 3D', cat: 0 }]
  },
  {
    id: 'laser',
    nombre: 'Laboratorio Corte Láser',
    icon: 'zap',
    badge: 'Bloques rígidos de 30 min',
    desc: 'Uso supervisado de la cortadora. Bloques exactos, sin extensiones.',
    unidades: [{ id: 'laser', nombre: 'Corte Láser', cat: 1 }]
  },
  {
    id: 'salas',
    nombre: 'Salas de Reuniones',
    sub: 'Sala 1: 5 pax | Sala 4: 15 pax',
    icon: 'users',
    badge: 'Bloques de 1 hora · Máx. 7 días de anticipación',
    desc: 'Reuniones de equipo, mentorías y talleres pequeños.',
    unidades: [
      { id: 'sala1', nombre: 'Sala 1', aforo: '5 personas', aforo_num: 5, cat: 2 },
      { id: 'sala4', nombre: 'Sala 4', aforo: '15 personas', aforo_num: 15, cat: 3 }
    ]
  },
  {
    id: 'cowork',
    nombre: 'Cowork y Lab Videojuegos',
    icon: 'gamepad-2',
    badge: 'Pase Diario Libre',
    desc: 'Uso libre durante toda la jornada, sin bloques horarios.',
    unidades: [
      { id: 'cowork', nombre: 'Cowork', cupos: 40, cat: 4 },
      { id: 'gamer', nombre: 'Lab Videojuegos', cupos: 12, cat: 4 }
    ]
  }
];

const UNIDADES_MAP = {};
GRUPOS_ESPACIOS.forEach((g) => {
  g.unidades.forEach((u) => {
    UNIDADES_MAP[u.id] = {
      ...u,
      grupo_id: g.id,
      grupo_nombre: g.nombre,
      nombre_completo: g.unidades.length > 1 ? u.nombre : g.nombre,
      badge: g.badge,
      icon: g.icon
    };
  });
});

const DOCUMENTOS_ESPACIOS_REGLAS = [
  {
    _id: 'imp3d',
    nombre: 'Laboratorio Impresión 3D',
    grupo_id: 'imp3d',
    categoria_idx: 0,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'cupos',
      cupos: [
        { id: 'corto', etiqueta: 'Cupo corto · 1-2 h', duracion_h: [1, 2], duracion_min: 120, ultimo_inicio: '16:00' },
        { id: 'largo', etiqueta: 'Cupo largo · 3-5 h', duracion_h: [3, 5], duracion_min: 300, ultimo_inicio: '13:00' }
      ],
      presencial_requerido_min: [30, 45]
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  },
  {
    _id: 'laser',
    nombre: 'Laboratorio Corte Láser',
    grupo_id: 'laser',
    categoria_idx: 1,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'bloque_rigido',
      duracion_min: 30,
      extensible: false,
      ultimo_inicio: '17:30'
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  },
  {
    _id: 'sala1',
    nombre: 'Sala 1',
    grupo_id: 'salas',
    categoria_idx: 2,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'bloque',
      duracion_min: 60,
      aforo: 5,
      anticipacion_max_dias: 7,
      ultimo_inicio: '17:00'
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  },
  {
    _id: 'sala4',
    nombre: 'Sala 4',
    grupo_id: 'salas',
    categoria_idx: 3,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'bloque',
      duracion_min: 60,
      aforo: 15,
      anticipacion_max_dias: 7,
      ultimo_inicio: '17:00'
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  },
  {
    _id: 'cowork',
    nombre: 'Cowork',
    grupo_id: 'cowork',
    categoria_idx: 4,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'pase_diario',
      uso: 'libre',
      cupos_dia: 40
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  },
  {
    _id: 'gamer',
    nombre: 'Lab Videojuegos',
    grupo_id: 'cowork',
    categoria_idx: 4,
    horario: { apertura: '09:00', cierre: '18:00' },
    reglas: {
      tipo_agenda: 'pase_diario',
      uso: 'libre',
      cupos_dia: 12
    },
    check_in: { tolerancia_min: 15, liberacion_automatica: true }
  }
];

const CATEGORIAS_METRICAS = [
  'Impresión 3D',
  'Corte Láser',
  'Sala 1',
  'Sala 4',
  'Cowork y Videojuegos'
];

// Línea base histórica semanal (para contextualizar los gráficos municipales junto con las operaciones en vivo)
const BASE_HISTORICA = {
  real: [42, 58, 28, 22, 108],
  ghost: [8, 12, 7, 5, 15],
  ofertados: 380,
  horas: [16, 24, 35, 40, 28, 20, 33, 38, 27, 11]
};

const HORAS_JORNADA = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
const ESTADOS_ACTIVOS = ['pendiente_checkin', 'en_uso', 'agendada'];

const pad = (n) => String(n).padStart(2, '0');

function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addMin(hhmm, m) {
  const [h, mi] = String(hhmm).split(':').map(Number);
  const t = h * 60 + mi + m;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

function slotsDe(espacioId) {
  const out = [];
  if (espacioId === 'laser') {
    for (let t = 9 * 60; t < 18 * 60; t += 30) {
      out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
    }
  } else if (espacioId === 'cowork' || espacioId === 'gamer') {
    out.push('DIA');
  } else {
    for (let h = 9; h < 18; h++) {
      out.push(`${pad(h)}:00`);
    }
  }
  return out;
}

/**
 * Calcula diferencia en días calendario (YYYY-MM-DD) respecto a hoy
 */
function diffDias(fechaStr, hoyStr = dateKey()) {
  const [y1, m1, d1] = hoyStr.split('-').map(Number);
  const [y2, m2, d2] = String(fechaStr || '').split('-').map(Number);
  if (!y2 || !m2 || !d2) return NaN;
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
}

/**
 * Valida todas las reglas de negocio para una solicitud de reserva
 */
function validarReglasReserva({ espacio_id, slot, fecha, cupo }) {
  const hoy = dateKey();
  const unidad = UNIDADES_MAP[espacio_id];
  if (!unidad) {
    return { ok: false, error: 'Espacio o laboratorio no existe.' };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || ''))) {
    return { ok: false, error: 'Formato de fecha inválido (debe ser YYYY-MM-DD).' };
  }

  const diasAnticipacion = diffDias(fecha, hoy);
  if (Number.isNaN(diasAnticipacion) || diasAnticipacion < 0) {
    return { ok: false, error: 'No se pueden realizar reservas en fechas pasadas.' };
  }

  // Regla de anticipación por calendario:
  // - Salas de Reuniones: hoy + 7 días abiertos
  // - Espacios diarios (Impresión 3D, Corte Láser, Cowork, Videojuegos): hoy y mañana abiertos (0 o 1 día)
  if (unidad.grupo_id === 'salas') {
    if (diasAnticipacion > 7) {
      return { ok: false, error: 'Las Salas permiten máximo 7 días de anticipación.' };
    }
  } else if (diasAnticipacion > 1) {
    return { ok: false, error: `${unidad.nombre_completo} solo permite agendar para hoy o mañana.` };
  }

  const slotsValidos = slotsDe(espacio_id);
  if (!slotsValidos.includes(slot)) {
    return { ok: false, error: `El bloque horario "${slot}" no es válido para ${unidad.nombre_completo}.` };
  }

  let fin = '18:00';
  let modalidad = 'bloque_1h';
  let presencial_requerido_min = null;

  if (espacio_id === 'cowork' || espacio_id === 'gamer') {
    fin = '18:00';
    modalidad = 'pase_diario_libre';
  } else if (espacio_id === 'imp3d') {
    const tipoCupo = cupo === 'largo' ? 'largo' : 'corto';
    const horaInicio = Number(slot.slice(0, 2));
    const maxHora = tipoCupo === 'largo' ? 13 : 16;
    if (horaInicio > maxHora) {
      return {
        ok: false,
        error: `En Impresión 3D (${tipoCupo === 'largo' ? 'cupo largo 3-5 h' : 'cupo corto 1-2 h'}), el último inicio permitido es a las ${maxHora}:00 hrs.`
      };
    }
    fin = addMin(slot, tipoCupo === 'largo' ? 300 : 120);
    modalidad = tipoCupo === 'largo' ? 'cupo_largo_3_5h' : 'cupo_corto_1_2h';
    presencial_requerido_min = 30;
  } else if (espacio_id === 'laser') {
    fin = addMin(slot, 30);
    modalidad = 'bloque_rigido_30min';
  } else {
    fin = addMin(slot, 60);
    modalidad = 'bloque_1h';
  }

  return {
    ok: true,
    unidad,
    fecha,
    esHoy: fecha === hoy,
    esPase: slot === 'DIA',
    bloque: {
      inicio: slot === 'DIA' ? '09:00' : slot,
      fin
    },
    modalidad,
    presencial_requerido_min
  };
}

/**
 * Calcula el timestamp límite (deadline_ts) para el check-in de una reserva.
 * - En modo demo: Date.now() + 15 min desde su creación (si es para hoy).
 * - En modo producción: hora de inicio del bloque + 15 min (o Date.now() + 15 min si es pase diario o ya inició el bloque).
 */
function calcularDeadlineCheckin({ fecha, bloqueInicio, demoMode, restanteMs }) {
  const hoy = dateKey();
  if (fecha !== hoy) return null;

  const ahora = Date.now();
  if (typeof restanteMs === 'number') {
    return ahora + restanteMs;
  }
  if (demoMode) {
    return ahora + TOLERANCIA_MS;
  }

  // Modo horario real: se calcula desde la hora de inicio del bloque en el día actual
  const [y, m, d] = fecha.split('-').map(Number);
  const [hh, mm] = String(bloqueInicio || '09:00').split(':').map(Number);
  const inicioBloqueTs = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
  const baseTs = Math.max(ahora, inicioBloqueTs);
  return baseTs + TOLERANCIA_MS;
}

module.exports = {
  TOLERANCIA_MIN,
  TOLERANCIA_MS,
  GRUPOS_ESPACIOS,
  UNIDADES_MAP,
  DOCUMENTOS_ESPACIOS_REGLAS,
  CATEGORIAS_METRICAS,
  BASE_HISTORICA,
  HORAS_JORNADA,
  ESTADOS_ACTIVOS,
  pad,
  dateKey,
  addMin,
  slotsDe,
  diffDias,
  validarReglasReserva,
  calcularDeadlineCheckin
};
