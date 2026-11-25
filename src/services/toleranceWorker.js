/**
 * Worker de Tolerancia Anti-Fantasmas en el Servidor
 * Revisa cada 2 segundos las reservas en 'pendiente_checkin' cuyo deadline_ts venció
 * según el reloj del servidor, liberando el bloque automáticamente ('liberada_no_show')
 * y emitiendo el evento en tiempo real por Socket.IO.
 */

const { getDB, setLastOp } = require('../config/db');

let demoMode = String(process.env.DEMO_MODE || 'true').toLowerCase() !== 'false';
let workerTimer = null;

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

function startToleranceWorker(io) {
  if (workerTimer) clearInterval(workerTimer);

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

  console.log(`⏱️  [ToleranceWorker] Temporizador en servidor activo (cada 2s · Modo Demo: ${demoMode ? 'ACTIVO' : 'HORARIO REAL'})`);
}

module.exports = {
  getDemoMode,
  setDemoMode,
  liberarReservaPorNoShow,
  startToleranceWorker
};
