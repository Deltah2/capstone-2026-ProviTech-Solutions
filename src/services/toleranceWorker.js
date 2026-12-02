/**
 * Worker de Tolerancia Anti-Fantasmas + Cierre Automático de Salidas + Retención 30 Días
 * 1) Cada 2 segundos: libera reservas en `pendiente_checkin` vencidas (> 15 min) -> `liberada_no_show`
 * 2) Cada 60 segundos: cierra automáticamente sesiones de días anteriores y salas/Cowork al fin de jornada
 * 3) Cada 60 minutos (y al iniciar): ejecuta retención de 30 días preservando estadísticas mensuales
 */

const { getDB, setLastOp } = require('../config/db');
const { dateKey } = require('../utils/reglasEspacios');
const { registrarEventoAuditoria } = require('./auditService');
const { consolidarYPurgarAntiguos } = require('./retentionService');

let demoMode = String(process.env.DEMO_MODE || 'true').toLowerCase() !== 'false';
let workerTimer = null;
let autoCheckoutTimer = null;
let retentionTimer = null;

function getDemoMode() {
  return demoMode;
}

function setDemoMode(val) {
  demoMode = Boolean(val);
  return demoMode;
}

async function liberarReservaPorNoShow(reservaDoc, io, esAutomatica = true) {
  const db = getDB();
  const ts = new Date().toISOString();
  const nuevosEventos = [
    { tipo: 'tolerancia_expirada', ts, origen: esAutomatica ? 'worker_servidor' : 'simulacion_demo' },
    { tipo: 'bloque_liberado_automaticamente', ts }
  ];

  await db.collection('reservas_trazabilidad').updateOne(
    { _id: reservaDoc._id },
    {
      $set: {
        estado: 'liberada_no_show',
        deadline_ts: null
      },
      $push: {
        eventos: { $each: nuevosEventos }
      }
    }
  );

  setLastOp(
    `db.reservas_trazabilidad.updateOne({ _id: "${reservaDoc._id}" }, { $set: { estado: "liberada_no_show" } }) // +1 bloque recuperado`
  );

  await registrarEventoAuditoria({
    tipo: 'liberada_no_show',
    titulo: `Bloque liberado por No-Show · ${reservaDoc.espacio_nombre}`,
    usuario_rut: reservaDoc.usuario_rut,
    usuario_nombre: reservaDoc.usuario_nombre,
    espacio_id: reservaDoc.espacio_id,
    espacio_nombre: reservaDoc.espacio_nombre,
    metodo: esAutomatica ? 'worker_15m' : 'admin_manual',
    detalle: `${reservaDoc.slot === 'DIA' ? 'Pase Diario' : reservaDoc.bloque?.inicio}`
  });

  const actualizada = await db.collection('reservas_trazabilidad').findOne({ _id: reservaDoc._id });

  if (io) {
    io.emit('reserva_expirada', {
      reserva: actualizada,
      automatica: esAutomatica,
      serverTime: Date.now()
    });
    io.emit('estado_actualizado', {
      motivo: 'liberada_no_show',
      reserva_id: reservaDoc._id,
      espacio_id: reservaDoc.espacio_id,
      espacio_nombre: reservaDoc.espacio_nombre,
      usuario_nombre: reservaDoc.usuario_nombre,
      slot: reservaDoc.slot,
      bloque: reservaDoc.bloque,
      automatica: esAutomatica,
      serverTime: Date.now()
    });
  }

  return actualizada;
}

async function ejecutarCierreAutomaticoSalidas(io) {
  try {
    const db = getDB();
    const ahora = new Date();
    const hoy = dateKey(ahora);
    const ahoraIso = ahora.toISOString();
    const horaActualMin = ahora.getHours() * 60 + ahora.getMinutes();

    const cierreCfg = String(process.env.COWORK_AUTO_CLOSE_HOUR || '18:30');
    const [ch, cm] = cierreCfg.split(':').map(Number);
    const cierreJornadaMin = (Number.isFinite(ch) ? ch : 18) * 60 + (Number.isFinite(cm) ? cm : 30);

    let huboCambios = false;

    // 1. Cerrar reservas en_uso de días anteriores (o bloques finalizados en modo horario real)
    const reservasEnUso = await db
      .collection('reservas_trazabilidad')
      .find({ estado: 'en_uso' })
      .toArray();

    for (const r of reservasEnUso) {
      let debeCerrar = r.fecha < hoy;
      let metodoSalida = 'cierre_automatico_dia';

      if (!debeCerrar && !demoMode && r.fecha === hoy && r.bloque?.fin) {
        const [fh, fm] = String(r.bloque.fin).split(':').map(Number);
        const finMin = fh * 60 + fm + 15; // 15 min de gracia tras fin del bloque
        if (horaActualMin >= finMin) {
          debeCerrar = true;
          metodoSalida = 'fin_bloque_automatico';
        }
      }

      if (debeCerrar) {
        const entradaMs = r.check_in?.confirmado_en ? new Date(r.check_in.confirmado_en).getTime() : ahora.getTime() - 60 * 60000;
        const duracionMin = Math.max(5, Math.round((ahora.getTime() - entradaMs) / 60000));

        await db.collection('reservas_trazabilidad').updateOne(
          { _id: r._id },
          {
            $set: {
              estado: 'completada',
              hora_salida: ahoraIso,
              duracion_min: duracionMin,
              metodo_salida: metodoSalida
            },
            $push: {
              eventos: { tipo: 'salida_automatica', ts: ahoraIso, metodo: metodoSalida }
            }
          }
        );
        huboCambios = true;
      }
    }

    // 2. Cerrar visitas Cowork activas de días anteriores o tras cierre de jornada (18:30)
    const visitasActivas = await db
      .collection('visitas_cowork')
      .find({ estado: 'dentro' })
      .toArray();

    for (const v of visitasActivas) {
      const esDiaAnterior = v.fecha < hoy;
      const esCierreJornada = !demoMode && v.fecha === hoy && horaActualMin >= cierreJornadaMin;

      if (esDiaAnterior || esCierreJornada) {
        const entradaMs = v.hora_entrada ? new Date(v.hora_entrada).getTime() : ahora.getTime() - 120 * 60000;
        const duracionMin = Math.min(540, Math.max(10, Math.round((ahora.getTime() - entradaMs) / 60000)));
        const metodo = esDiaAnterior ? 'cierre_automatico_dia' : 'cierre_automatico_jornada';

        await db.collection('visitas_cowork').updateOne(
          { _id: v._id },
          {
            $set: {
              estado: 'finalizada',
              hora_salida: ahoraIso,
              duracion_min: duracionMin,
              metodo_salida: metodo
            }
          }
        );
        huboCambios = true;
      }
    }

    if (huboCambios && io) {
      io.emit('estado_actualizado', {
        motivo: 'cierre_automatico_salidas',
        serverTime: Date.now()
      });
    }
  } catch (err) {
    console.error('[AutoCheckout] Error al procesar cierres automáticos:', err.message);
  }
}

function startToleranceWorker(io) {
  if (workerTimer) clearInterval(workerTimer);
  if (autoCheckoutTimer) clearInterval(autoCheckoutTimer);
  if (retentionTimer) clearInterval(retentionTimer);

  // Worker 1: Tolerancia 15 min Anti-Fantasmas cada 2s
  workerTimer = setInterval(async () => {
    try {
      const db = getDB();
      const ahora = Date.now();
      const pendientes = await db
        .collection('reservas_trazabilidad')
        .find({ estado: 'pendiente_checkin' })
        .toArray();

      for (const r of pendientes) {
        if (typeof r.deadline_ts === 'number' && r.deadline_ts <= ahora) {
          await liberarReservaPorNoShow(r, io, true);
        }
      }
    } catch (err) {
      console.error('[ToleranceWorker] Error al evaluar vencimientos:', err.message);
    }
  }, 2000);

  // Worker 2: Cierre automático de salidas cada 60s
  ejecutarCierreAutomaticoSalidas(io);
  autoCheckoutTimer = setInterval(() => ejecutarCierreAutomaticoSalidas(io), 60 * 1000);

  // Worker 3: Retención de 30 días al arrancar y cada 60 min
  consolidarYPurgarAntiguos({ io, silencioso: false }).catch((err) =>
    console.error('[Retención 30d] Error inicial:', err.message)
  );
  retentionTimer = setInterval(
    () => consolidarYPurgarAntiguos({ io, silencioso: true }).catch(() => {}),
    60 * 60 * 1000
  );

  console.log(
    `⏱️  [Workers] Tolerancia 15m (2s) · Auto-Salida (60s) · Retención 30d (60m) · Modo Demo: ${demoMode ? 'ACTIVO' : 'HORARIO REAL'}`
  );
}

module.exports = {
  getDemoMode,
  setDemoMode,
  liberarReservaPorNoShow,
  ejecutarCierreAutomaticoSalidas,
  startToleranceWorker
};
