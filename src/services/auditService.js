/**
 * Servicio de Auditoría y Trazabilidad en Tiempo Real
 * Registra cada movimiento del Hub (check-in, salidas, Cowork, bloqueos, no-shows, cuentas)
 * en la colección `eventos_auditoria` para trazabilidad municipal.
 */

const { getDB } = require('../config/db');
const { dateKey } = require('../utils/reglasEspacios');

const MAX_EVENTOS_AUDITORIA = 300;

async function registrarEventoAuditoria({
  tipo,
  titulo,
  usuario_rut = null,
  usuario_nombre = null,
  espacio_id = null,
  espacio_nombre = null,
  metodo = null,
  detalle = ''
}) {
  try {
    const db = getDB();
    const ahora = new Date();
    const doc = {
      _id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tipo,
      titulo: titulo || tipo,
      usuario_rut,
      usuario_nombre,
      espacio_id,
      espacio_nombre,
      metodo,
      detalle,
      fecha: dateKey(ahora),
      ts: ahora.toISOString(),
      ts_ms: ahora.getTime()
    };

    await db.collection('eventos_auditoria').insertOne(doc);

    // Mantener la bitácora acotada para no sobreexigir la BD
    const todos = await db.collection('eventos_auditoria').find({}).sort({ ts_ms: -1 }).toArray();
    if (todos.length > MAX_EVENTOS_AUDITORIA) {
      const idsBorrar = todos.slice(MAX_EVENTOS_AUDITORIA).map((x) => x._id);
      await db.collection('eventos_auditoria').deleteMany({ _id: { $in: idsBorrar } });
    }

    return doc;
  } catch (err) {
    console.warn('[AuditService] No se pudo registrar evento:', err.message);
    return null;
  }
}

module.exports = {
  registrarEventoAuditoria
};
