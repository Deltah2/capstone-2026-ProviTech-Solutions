/**
 * Servicio de Retención de 30 Días (Mantenimiento automático de BD)
 * - Conserva como máximo los últimos 30 días de registros individuales en:
 *   `reservas_trazabilidad` y `visitas_cowork`
 * - Antes de eliminar registros antiguos (> 30 días), consolida sus totales
 *   en `estadisticas_mensuales` para no perder jamás los flujos históricos mensuales.
 * - Limpia además códigos OTP de recuperación vencidos.
 */

const { getDB, setLastOp } = require('../config/db');
const { RETENCION_DIAS, cutoffDateKey, monthKey, monthLabel, ESTADOS_ASISTIDOS } = require('../utils/reglasEspacios');
const { registrarEventoAuditoria } = require('./auditService');

async function consolidarYPurgarAntiguos({ io = null, silencioso = false } = {}) {
  const db = getDB();
  const cutoff = cutoffDateKey(RETENCION_DIAS);
  const ahoraMs = Date.now();

  const reservasAntiguas = await db
    .collection('reservas_trazabilidad')
    .find({ fecha: { $lt: cutoff } })
    .toArray();

  const visitasAntiguas = await db
    .collection('visitas_cowork')
    .find({ fecha: { $lt: cutoff } })
    .toArray();

  // 1. Consolidar contadores mensuales antes de purgar documentos individuales
  const deltasPorMes = {};
  const ensureMes = (ym) => {
    if (!deltasPorMes[ym]) {
      deltasPorMes[ym] = { salas: 0, cowork: 0, noshows: 0, por_espacio: {} };
    }
    return deltasPorMes[ym];
  };

  for (const r of reservasAntiguas) {
    const ym = monthKey(r.fecha);
    const bucket = ensureMes(ym);
    if (ESTADOS_ASISTIDOS.includes(r.estado)) {
      if (r.espacio_id === 'cowork') bucket.cowork++;
      else bucket.salas++;
      bucket.por_espacio[r.espacio_id] = (bucket.por_espacio[r.espacio_id] || 0) + 1;
    } else if (r.estado === 'liberada_no_show') {
      bucket.noshows++;
    }
  }

  for (const v of visitasAntiguas) {
    const ym = monthKey(v.fecha);
    const bucket = ensureMes(ym);
    bucket.cowork++;
    bucket.por_espacio.cowork = (bucket.por_espacio.cowork || 0) + 1;
  }

  for (const [ym, d] of Object.entries(deltasPorMes)) {
    const existente = await db.collection('estadisticas_mensuales').findOne({ _id: ym });
    const porEspacioNuevo = { ...(existente?.por_espacio || {}) };
    for (const [espId, cnt] of Object.entries(d.por_espacio)) {
      porEspacioNuevo[espId] = (porEspacioNuevo[espId] || 0) + cnt;
    }

    const salas = (existente?.salas || 0) + d.salas;
    const cowork = (existente?.cowork || 0) + d.cowork;
    const noshows = (existente?.noshows || 0) + d.noshows;

    await db.collection('estadisticas_mensuales').replaceOne(
      { _id: ym },
      {
        _id: ym,
        mes: ym,
        label: monthLabel(ym),
        salas,
        cowork,
        total: salas + cowork,
        noshows,
        por_espacio: porEspacioNuevo,
        consolidado_en: new Date().toISOString()
      },
      { upsert: true }
    );
  }

  // 2. Eliminar documentos mayores a 30 días para proteger rendimiento de la BD
  let reservasEliminadas = 0;
  let visitasEliminadas = 0;

  if (reservasAntiguas.length > 0) {
    const resDel = await db.collection('reservas_trazabilidad').deleteMany({ fecha: { $lt: cutoff } });
    reservasEliminadas = resDel.deletedCount || 0;
  }

  if (visitasAntiguas.length > 0) {
    const visDel = await db.collection('visitas_cowork').deleteMany({ fecha: { $lt: cutoff } });
    visitasEliminadas = visDel.deletedCount || 0;
  }

  // 3. Limpiar códigos de recuperación expirados o ya usados
  const otpDel = await db.collection('codigos_recuperacion').deleteMany({ expira_en: { $lt: ahoraMs } });
  const otpsEliminados = otpDel.deletedCount || 0;

  const resumen = {
    _id: 'retencion',
    retencion_dias: RETENCION_DIAS,
    fecha_corte: cutoff,
    ultima_ejecucion: new Date().toISOString(),
    reservas_purgadas: reservasEliminadas,
    visitas_cowork_purgadas: visitasEliminadas,
    codigos_otp_purgados: otpsEliminados
  };

  await db.collection('configuracion_sistema').replaceOne({ _id: 'retencion' }, resumen, { upsert: true });

  if (reservasEliminadas > 0 || visitasEliminadas > 0) {
    setLastOp(
      `db.reservas_trazabilidad.deleteMany({ fecha: { $lt: "${cutoff}" } }) // retención 30d: ${reservasEliminadas} res, ${visitasEliminadas} cowork`
    );
    await registrarEventoAuditoria({
      tipo: 'retencion_30d',
      titulo: `Purga automática (>30 días): ${reservasEliminadas} reservas y ${visitasEliminadas} visitas Cowork archivadas`,
      metodo: 'worker_retencion'
    });
    if (io) {
      io.emit('estado_actualizado', {
        motivo: 'retencion_30d',
        serverTime: Date.now()
      });
    }
  }

  if (!silencioso) {
    console.log(
      `🧹 [Retención 30d] Corte ${cutoff} · Purgados: ${reservasEliminadas} reservas, ${visitasEliminadas} visitas cowork, ${otpsEliminados} códigos OTP.`
    );
  }

  return resumen;
}

module.exports = {
  RETENCION_DIAS,
  consolidarYPurgarAntiguos
};
