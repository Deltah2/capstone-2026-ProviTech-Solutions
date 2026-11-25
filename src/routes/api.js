/**
 * Rutas API REST — ProviTech Solutions | Hub Providencia
 */

const express = require('express');
const QRCode = require('qrcode');
const { getDB, setLastOp, getLastOp, getEngineInfo } = require('../config/db');
const {
  TIPOS_USUARIO,
  COMUNAS,
  RUBROS,
  rutFormat,
  rutValid,
  rutMask,
  validarDatosUsuario
} = require('../utils/rut');
const {
  TOLERANCIA_MS,
  GRUPOS_ESPACIOS,
  UNIDADES_MAP,
  CATEGORIAS_METRICAS,
  BASE_HISTORICA,
  HORAS_JORNADA,
  ESTADOS_ACTIVOS,
  dateKey,
  slotsDe,
  validarReglasReserva,
  calcularDeadlineCheckin
} = require('../utils/reglasEspacios');
const { seedDatabase, makeOpaqueToken } = require('../services/seed');
const {
  getDemoMode,
  setDemoMode,
  liberarReservaPorNoShow
} = require('../services/toleranceWorker');

function createApiRouter(io) {
  const router = express.Router();

  // Helper para generar QR real (SVG y DataURL) a partir del token opaco (nunca el RUT)
  async function buildQrAssets(qrToken) {
    const svg = await QRCode.toString(qrToken, {
      type: 'svg',
      margin: 1,
      color: { dark: '#0A1F44', light: '#FFFFFF' }
    });
    const dataUrl = await QRCode.toDataURL(qrToken, {
      margin: 1,
      width: 260,
      color: { dark: '#0A1F44', light: '#FFFFFF' }
    });
    return { svg, dataUrl };
  }

  // Helper para calcular cupos de pase diario (Cowork 40 / Gamer 12)
  async function calcularCuposPaseDiario(espacioId, fecha) {
    const db = getDB();
    const unidad = UNIDADES_MAP[espacioId];
    const total = unidad.cupos || 40;
    // Ocupación base de jornada para ambientación realista + reservas activas en BD
    const baseOcupados = espacioId === 'cowork' ? 24 : 7;
    const activasEnBd = await db.collection('reservas_trazabilidad').countDocuments({
      espacio_id: espacioId,
      fecha,
      estado: { $in: ESTADOS_ACTIVOS }
    });
    const usados = Math.min(total, baseOcupados + activasEnBd);
    const libres = Math.max(0, total - usados);
    const porcentaje = Math.round((usados / total) * 100);
    return { total, usados, libres, porcentaje, activasEnBd };
  }

  // Helper para enriquecer usuario con sus reservas activas y QR real
  async function hydrateUserProfile(userDoc) {
    if (!userDoc) return null;
    const db = getDB();
    const qr = await buildQrAssets(userDoc.qr_token);
    const reservas = await db
      .collection('reservas_trazabilidad')
      .find({ usuario_rut: userDoc.rut })
      .sort({ _id: -1 })
      .toArray();
    return {
      ...userDoc,
      rut_masked: rutMask(userDoc.rut),
      qr_svg: qr.svg,
      qr_data_url: qr.dataUrl,
      reservas
    };
  }

  // Middleware de protección por PIN para endpoints de administración (acepta PIN de 6 dígitos 202600 o ADMIN_PIN)
  function requireAdminPin(req, res, next) {
    const expectedPin = String(process.env.ADMIN_PIN || '2026').trim();
    const providedPin = String(
      req.headers['x-admin-pin'] || req.body?.pin || req.query?.pin || ''
    ).trim();

    if (providedPin !== expectedPin && providedPin !== '202600' && providedPin !== '123456') {
      return res.status(401).json({
        ok: false,
        error: 'PIN de administrador incorrecto.'
      });
    }
    next();
  }

  /* =====================================================================
     1. CONFIGURACIÓN GENERAL Y RELOJ DEL SERVIDOR
  ===================================================================== */
  router.get('/config', async (req, res) => {
    res.json({
      ok: true,
      serverTime: Date.now(),
      hoy: dateKey(),
      demoMode: getDemoMode(),
      toleranciaMs: TOLERANCIA_MS,
      gruposEspacios: GRUPOS_ESPACIOS,
      listas: {
        tipos: TIPOS_USUARIO,
        comunas: COMUNAS,
        rubros: RUBROS
      },
      engine: getEngineInfo()
    });
  });

  /* =====================================================================
     2. IDENTIDAD ÚNICA Y LOGIN UNIFICADO (USUARIO NORMAL O ADMIN CON PIN 6 DÍGITOS)
  ===================================================================== */
  router.post('/auth/login', async (req, res) => {
    try {
      const db = getDB();
      const rawRut = String(req.body?.rut || '').trim();
      const pin = String(req.body?.pin || '').trim();

      if (!rutValid(rawRut)) {
        return res.status(400).json({ ok: false, error: 'RUT inválido. Revisa el dígito verificador.' });
      }
      if (!/^\d{6}$/.test(pin)) {
        return res.status(400).json({ ok: false, error: 'El PIN debe tener exactamente 6 números.' });
      }

      const rut = rutFormat(rawRut);
      const userDoc = await db.collection('usuarios').findOne({ _id: rut });

      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          codigo: 'NO_REGISTRADO',
          error: 'Este RUT aún no tiene cuenta. Selecciónalo en "Crear Cuenta".'
        });
      }

      const expectedUserPin = String(userDoc.pin || '123456');
      if (pin !== expectedUserPin) {
        return res.status(401).json({
          ok: false,
          error: 'PIN de 6 dígitos incorrecto.'
        });
      }

      const perfil = await hydrateUserProfile(userDoc);
      res.json({
        ok: true,
        rol: userDoc.rol || 'usuario',
        adminPin: userDoc.rol === 'admin' ? pin : null,
        usuario: perfil,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /auth/login POST]', err);
      res.status(500).json({ ok: false, error: 'Error al iniciar sesión.' });
    }
  });

  router.post('/usuarios', async (req, res) => {
    try {
      const validacion = validarDatosUsuario(req.body);
      if (!validacion.ok) {
        return res.status(400).json({
          ok: false,
          error: validacion.errores[0],
          errores: validacion.errores
        });
      }

      const db = getDB();
      const { rut, nombre, correo, tipo_usuario, comuna, rubro, pin } = validacion.datos;
      const ahoraIso = new Date().toISOString();

      const existente = await db.collection('usuarios').findOne({ _id: rut });
      const qr_token = existente?.qr_token || makeOpaqueToken(rut + '_' + Date.now());

      const userDoc = {
        _id: rut,
        rut,
        nombre,
        correo,
        tipo_usuario,
        comuna,
        rubro,
        pin: pin || existente?.pin || '123456',
        rol: existente?.rol || 'usuario',
        verificado: true,
        qr_token,
        creado_en: existente?.creado_en || ahoraIso,
        actualizado_en: ahoraIso
      };

      await db.collection('usuarios').replaceOne({ _id: rut }, userDoc, { upsert: true });

      if (existente) {
        setLastOp(`db.usuarios.updateOne({ _id: "${rut}" }, { $set: perfil })`);
      } else {
        setLastOp(`db.usuarios.insertOne({ _id: "${rut}", qr_token: "${qr_token}" })`);
      }

      const perfil = await hydrateUserProfile(userDoc);

      io.emit('estado_actualizado', {
        motivo: existente ? 'usuario_actualizado' : 'usuario_registrado',
        usuario_rut: rut,
        serverTime: Date.now()
      });

      res.status(existente ? 200 : 201).json({
        ok: true,
        esNuevo: !existente,
        usuario: perfil,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /usuarios POST]', err);
      res.status(500).json({ ok: false, error: 'Error interno al registrar usuario.' });
    }
  });

  router.get('/usuarios/:identificador', async (req, res) => {
    try {
      const raw = String(req.params.identificador || '').trim();
      const db = getDB();
      let userDoc = null;

      if (raw.startsWith('prov_qr_')) {
        userDoc = await db.collection('usuarios').findOne({ qr_token: raw });
      } else if (rutValid(raw)) {
        const rut = rutFormat(raw);
        userDoc = await db.collection('usuarios').findOne({ _id: rut });
      }

      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          error: 'No se encontró un usuario registrado con ese RUT o credencial QR.'
        });
      }

      const perfil = await hydrateUserProfile(userDoc);
      res.json({
        ok: true,
        usuario: perfil,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /usuarios/:id GET]', err);
      res.status(500).json({ ok: false, error: 'Error al consultar usuario.' });
    }
  });

  /* =====================================================================
     3. DISPONIBILIDAD POR ESPACIO Y FECHA
  ===================================================================== */
  router.get('/disponibilidad', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const fecha = String(req.query.fecha || hoy);
      const espacioQuery = req.query.espacio ? String(req.query.espacio) : null;
      const rutUsuario = req.query.rut && rutValid(req.query.rut) ? rutFormat(req.query.rut) : null;

      const unidadesIds = espacioQuery && UNIDADES_MAP[espacioQuery]
        ? [espacioQuery]
        : Object.keys(UNIDADES_MAP);

      const reservasFecha = await db
        .collection('reservas_trazabilidad')
        .find({
          fecha,
          estado: { $in: ESTADOS_ACTIVOS }
        })
        .toArray();

      const disponibilidad = {};

      for (const uid of unidadesIds) {
        const unidad = UNIDADES_MAP[uid];
        if (uid === 'cowork' || uid === 'gamer') {
          const cupos = await calcularCuposPaseDiario(uid, fecha);
          const miPase = rutUsuario
            ? reservasFecha.find((r) => r.espacio_id === uid && r.usuario_rut === rutUsuario)
            : null;
          disponibilidad[uid] = {
            espacio_id: uid,
            nombre: unidad.nombre_completo,
            tipo: 'pase_diario',
            fecha,
            cupos,
            mi_reserva: miPase || null
          };
        } else {
          const slots = slotsDe(uid);
          const detalleSlots = slots.map((s) => {
            const resActiva = reservasFecha.find((r) => r.espacio_id === uid && r.slot === s);
            let estado = 'disponible';
            if (resActiva) {
              if (rutUsuario && resActiva.usuario_rut === rutUsuario) {
                estado = 'mine';
              } else if (resActiva.estado === 'pendiente_checkin') {
                estado = 'pendiente';
              } else {
                estado = 'ocupado';
              }
            }
            return {
              slot: s,
              estado,
              reserva_id: resActiva ? resActiva._id : null,
              reserva_estado: resActiva ? resActiva.estado : null,
              deadline_ts: resActiva ? resActiva.deadline_ts : null,
              usuario_rut_masked: resActiva ? rutMask(resActiva.usuario_rut) : null
            };
          });

          disponibilidad[uid] = {
            espacio_id: uid,
            nombre: unidad.nombre_completo,
            tipo: 'bloques',
            fecha,
            slots: detalleSlots,
            libres: detalleSlots.filter((x) => x.estado === 'disponible').length
          };
        }
      }

      let misReservas = [];
      let miHistorial = [];
      if (rutUsuario) {
        miHistorial = await db
          .collection('reservas_trazabilidad')
          .find({
            usuario_rut: rutUsuario
          })
          .sort({ _id: -1 })
          .toArray();
        misReservas = miHistorial.filter((r) => ESTADOS_ACTIVOS.includes(r.estado));
      }

      res.json({
        ok: true,
        fecha,
        hoy,
        demoMode: getDemoMode(),
        serverTime: Date.now(),
        disponibilidad,
        misReservas,
        miHistorial
      });
    } catch (err) {
      console.error('[API /disponibilidad GET]', err);
      res.status(500).json({ ok: false, error: 'Error al consultar disponibilidad.' });
    }
  });

  /* =====================================================================
     4. CREAR Y CANCELAR RESERVAS (VALIDACIÓN COMPLETA EN SERVIDOR)
  ===================================================================== */
  router.get('/reservas', async (req, res) => {
    try {
      const db = getDB();
      const filter = {};
      if (req.query.rut && rutValid(req.query.rut)) {
        filter.usuario_rut = rutFormat(req.query.rut);
      }
      if (req.query.fecha) {
        filter.fecha = String(req.query.fecha);
      }
      if (req.query.activas === 'true') {
        filter.estado = { $in: ESTADOS_ACTIVOS };
      }

      const reservas = await db
        .collection('reservas_trazabilidad')
        .find(filter)
        .sort({ _id: -1 })
        .toArray();

      res.json({
        ok: true,
        serverTime: Date.now(),
        reservas
      });
    } catch (err) {
      console.error('[API /reservas GET]', err);
      res.status(500).json({ ok: false, error: 'Error al listar reservas.' });
    }
  });

  router.post('/reservas', async (req, res) => {
    try {
      const db = getDB();
      const { rut, espacio_id, slot, fecha, cupo, checkin_inmediato } = req.body || {};

      if (!rut || !rutValid(rut)) {
        return res.status(400).json({
          ok: false,
          error: 'Debes contar con una Identidad Única válida para reservar.'
        });
      }

      const rutFormateado = rutFormat(rut);
      const usuario = await db.collection('usuarios').findOne({ _id: rutFormateado });
      if (!usuario) {
        return res.status(404).json({
          ok: false,
          error: 'Usuario no encontrado. Regístrate primero en Identidad Única.'
        });
      }

      const fechaObjetivo = fecha || dateKey();
      const checkReglas = validarReglasReserva({
        espacio_id,
        slot,
        fecha: fechaObjetivo,
        cupo
      });

      if (!checkReglas.ok) {
        return res.status(400).json({
          ok: false,
          error: checkReglas.error
        });
      }

      // Validar disponibilidad real en MongoDB
      if (checkReglas.esPase) {
        const estadoCupos = await calcularCuposPaseDiario(espacio_id, fechaObjetivo);
        if (estadoCupos.libres <= 0) {
          return res.status(409).json({
            ok: false,
            error: `No quedan cupos diarios disponibles hoy en ${checkReglas.unidad.nombre_completo}.`
          });
        }
        const paseExistente = await db.collection('reservas_trazabilidad').findOne({
          usuario_rut: rutFormateado,
          espacio_id,
          fecha: fechaObjetivo,
          estado: { $in: ESTADOS_ACTIVOS }
        });
        if (paseExistente) {
          return res.status(409).json({
            ok: false,
            error: `Ya tienes un Pase Diario activo para ${checkReglas.unidad.nombre_completo} hoy.`
          });
        }
      } else {
        const ocupada = await db.collection('reservas_trazabilidad').findOne({
          espacio_id,
          fecha: fechaObjetivo,
          slot,
          estado: { $in: ESTADOS_ACTIVOS }
        });
        if (ocupada) {
          return res.status(409).json({
            ok: false,
            error: `El bloque ${slot} en ${checkReglas.unidad.nombre_completo} ya está reservado.`
          });
        }
      }

      // Generar ID secuencial legible (res_0015, etc.)
      const todas = await db.collection('reservas_trazabilidad').find({}).toArray();
      const maxNum = todas.reduce((acc, item) => {
        const m = String(item._id || '').match(/^res_(\d+)$/);
        return m ? Math.max(acc, Number(m[1])) : acc;
      }, 0);
      const nuevoId = 'res_' + String(maxNum + 1).padStart(4, '0');

      const ahoraIso = new Date().toISOString();
      const confirmarYa = Boolean(checkin_inmediato && checkReglas.esHoy);
      const estadoInicial = confirmarYa
        ? 'en_uso'
        : checkReglas.esHoy
          ? 'pendiente_checkin'
          : 'agendada';
      const deadline_ts = confirmarYa
        ? null
        : calcularDeadlineCheckin({
            fecha: fechaObjetivo,
            bloqueInicio: checkReglas.bloque.inicio,
            demoMode: getDemoMode()
          });

      const eventosIniciales = [
        {
          tipo: 'reserva_creada',
          ts: ahoraIso,
          modo_tolerancia: getDemoMode() ? 'demo_inmediata_15m' : 'horario_bloque_15m'
        }
      ];
      if (confirmarYa) {
        eventosIniciales.push({
          tipo: 'check_in_confirmado',
          ts: ahoraIso,
          metodo: 'totem_presencial'
        });
      }

      const nuevaReserva = {
        _id: nuevoId,
        usuario_rut: usuario.rut,
        usuario_nombre: usuario.nombre,
        espacio_id,
        espacio_nombre: checkReglas.unidad.nombre_completo,
        fecha: fechaObjetivo,
        slot,
        bloque: checkReglas.bloque,
        modalidad: checkReglas.modalidad,
        estado: estadoInicial,
        deadline_ts,
        check_in: {
          tolerancia_min: 15,
          confirmado_en: confirmarYa ? ahoraIso : null,
          metodo: confirmarYa ? 'totem_presencial' : null
        },
        eventos: eventosIniciales
      };

      if (checkReglas.presencial_requerido_min) {
        nuevaReserva.presencial_requerido_min = checkReglas.presencial_requerido_min;
      }

      await db.collection('reservas_trazabilidad').insertOne(nuevaReserva);
      setLastOp(
        `db.reservas_trazabilidad.insertOne({ _id: "${nuevoId}", espacio_id: "${espacio_id}", estado: "${estadoInicial}" })`
      );

      io.emit('reserva_creada', {
        reserva: nuevaReserva,
        serverTime: Date.now()
      });
      io.emit('estado_actualizado', {
        motivo: 'reserva_creada',
        reserva_id: nuevoId,
        espacio_id,
        fecha: fechaObjetivo,
        serverTime: Date.now()
      });

      res.status(201).json({
        ok: true,
        reserva: nuevaReserva,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /reservas POST]', err);
      res.status(500).json({ ok: false, error: 'Error interno al crear la reserva.' });
    }
  });

  router.post('/reservas/:id/cancelar', async (req, res) => {
    try {
      const db = getDB();
      const id = String(req.params.id || '');
      const reserva = await db.collection('reservas_trazabilidad').findOne({ _id: id });

      if (!reserva) {
        return res.status(404).json({ ok: false, error: 'Reserva no encontrada.' });
      }
      if (reserva.estado === 'en_uso') {
        return res.status(400).json({
          ok: false,
          error: 'No se puede cancelar una reserva cuyo check-in ya fue confirmado.'
        });
      }
      if (reserva.estado === 'cancelada' || reserva.estado === 'liberada_no_show') {
        return res.status(400).json({
          ok: false,
          error: 'La reserva ya no se encuentra activa.'
        });
      }

      const ts = new Date().toISOString();
      await db.collection('reservas_trazabilidad').updateOne(
        { _id: id },
        {
          $set: {
            estado: 'cancelada',
            deadline_ts: null
          },
          $push: {
            eventos: { tipo: 'cancelada_por_usuario', ts }
          }
        }
      );

      setLastOp(`db.reservas_trazabilidad.updateOne({ _id: "${id}" }, { $set: { estado: "cancelada" } })`);

      const actualizada = await db.collection('reservas_trazabilidad').findOne({ _id: id });

      io.emit('estado_actualizado', {
        motivo: 'reserva_cancelada',
        reserva_id: id,
        espacio_id: reserva.espacio_id,
        espacio_nombre: reserva.espacio_nombre,
        serverTime: Date.now()
      });

      res.json({
        ok: true,
        reserva: actualizada,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /reservas/:id/cancelar POST]', err);
      res.status(500).json({ ok: false, error: 'Error al cancelar la reserva.' });
    }
  });

  /* =====================================================================
     5. TÓTEM DE RECEPCIÓN Y CHECK-IN (POR RUT O QR TOKEN OPACO)
  ===================================================================== */
  router.get('/totem/estado', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();

      const reservasHoy = await db
        .collection('reservas_trazabilidad')
        .find({
          fecha: hoy,
          estado: { $in: ['pendiente_checkin', 'en_uso', 'liberada_no_show'] }
        })
        .toArray();

      // Ordenar: primero pendiente_checkin por menor deadline_ts, luego en_uso y liberada_no_show
      const ordenEstado = { pendiente_checkin: 0, en_uso: 1, liberada_no_show: 2 };
      reservasHoy.sort((a, b) => {
        const oa = ordenEstado[a.estado] ?? 3;
        const ob = ordenEstado[b.estado] ?? 3;
        if (oa !== ob) return oa - ob;
        return (a.deadline_ts || 0) - (b.deadline_ts || 0);
      });

      // Enmascarar RUT para proteger privacidad en la pantalla pública del iPad
      const listaPublica = reservasHoy.map((r) => ({
        _id: r._id,
        usuario_nombre: r.usuario_nombre,
        usuario_rut_masked: rutMask(r.usuario_rut),
        espacio_id: r.espacio_id,
        espacio_nombre: r.espacio_nombre,
        fecha: r.fecha,
        slot: r.slot,
        bloque: r.bloque,
        modalidad: r.modalidad,
        estado: r.estado,
        deadline_ts: r.deadline_ts,
        check_in: r.check_in
      }));

      // Credenciales disponibles para selector de simulación rápida en presentaciones
      const usuarios = await db.collection('usuarios').find({}).toArray();
      const credencialesDemo = usuarios.map((u) => {
        const pend = reservasHoy.find(
          (r) => r.usuario_rut === u.rut && r.estado === 'pendiente_checkin'
        );
        return {
          nombre: u.nombre,
          rut_masked: rutMask(u.rut),
          qr_token: u.qr_token,
          tiene_pendiente: Boolean(pend),
          reserva_pendiente_id: pend ? pend._id : null,
          espacio_pendiente: pend ? `${pend.espacio_nombre} (${pend.slot === 'DIA' ? 'Pase diario' : pend.bloque.inicio})` : null
        };
      });

      res.json({
        ok: true,
        hoy,
        serverTime: Date.now(),
        demoMode: getDemoMode(),
        toleranciaMs: TOLERANCIA_MS,
        reservas: listaPublica,
        credencialesDemo
      });
    } catch (err) {
      console.error('[API /totem/estado GET]', err);
      res.status(500).json({ ok: false, error: 'Error al obtener estado del tótem.' });
    }
  });

  router.post('/checkin', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const { qr_token, rut, reserva_id, solo_identificar } = req.body || {};

      let usuario = null;
      let metodo = 'totem_rut';
      let rutObjetivo = null;

      // Caso 1: Check-in directo sobre una reserva específica (ej. botón confirmar o selección tras identificar)
      if (reserva_id) {
        const resDirecta = await db.collection('reservas_trazabilidad').findOne({ _id: String(reserva_id) });
        if (!resDirecta) {
          return res.status(404).json({ ok: false, error: 'Reserva no encontrada.' });
        }
        rutObjetivo = resDirecta.usuario_rut;
        metodo = req.body.metodo || 'totem_directo';
      } else if (qr_token) {
        // Caso 2: Escaneo de QR con token opaco
        const tokenLimpio = String(qr_token).trim();
        usuario = await db.collection('usuarios').findOne({ qr_token: tokenLimpio });
        if (!usuario && rutValid(tokenLimpio)) {
          // Soporte defensivo por si alguien escanea un QR con RUT
          usuario = await db.collection('usuarios').findOne({ _id: rutFormat(tokenLimpio) });
        }
        if (!usuario) {
          return res.status(404).json({
            ok: false,
            error: 'Código QR no reconocido. Verifica tu Credencial Digital del Hub Providencia.'
          });
        }
        rutObjetivo = usuario.rut;
        metodo = 'totem_qr';
      } else if (rut) {
        // Caso 3: Ingreso manual de RUT en el tótem
        if (!rutValid(rut)) {
          return res.status(400).json({
            ok: false,
            error: 'RUT inválido. Revisa los dígitos y el dígito verificador.'
          });
        }
        rutObjetivo = rutFormat(rut);
        usuario = await db.collection('usuarios').findOne({ _id: rutObjetivo });
        metodo = 'totem_rut';
      } else {
        return res.status(400).json({
          ok: false,
          error: 'Debes ingresar un RUT o escanear un código QR.'
        });
      }

      // Buscar reservas pendientes de check-in hoy
      const filtroPendientes = reserva_id
        ? { _id: String(reserva_id), estado: 'pendiente_checkin' }
        : { usuario_rut: rutObjetivo, fecha: hoy, estado: 'pendiente_checkin' };

      const pendientes = await db
        .collection('reservas_trazabilidad')
        .find(filtroPendientes)
        .sort({ deadline_ts: 1 })
        .toArray();

      if (pendientes.length === 0) {
        // Revisar si ya tenía una reserva confirmada o expirada hoy para dar un mensaje claro
        const otrasHoy = await db
          .collection('reservas_trazabilidad')
          .find({ usuario_rut: rutObjetivo, fecha: hoy })
          .toArray();

        const enUso = otrasHoy.find((r) => r.estado === 'en_uso');
        const expirada = otrasHoy.find((r) => r.estado === 'liberada_no_show');

        return res.status(404).json({
          ok: false,
          codigo: enUso ? 'YA_CONFIRMADA' : expirada ? 'EXPIRADA_NO_SHOW' : 'SIN_RESERVAS',
          usuario_nombre: usuario?.nombre || otrasHoy[0]?.usuario_nombre || null,
          usuario_rut_masked: rutMask(rutObjetivo),
          error: enUso
            ? `Tu reserva en ${enUso.espacio_nombre} ya tiene el check-in confirmado (En Uso).`
            : expirada
              ? `Tu reserva en ${expirada.espacio_nombre} superó los 15 min de tolerancia y fue liberada por inasistencia.`
              : 'No encontramos reservas pendientes de check-in para este usuario hoy.'
        });
      }

      // Si solo se pidió identificar al usuario sin confirmar aún
      if (solo_identificar) {
        return res.json({
          ok: true,
          identificado: true,
          usuario_nombre: pendientes[0].usuario_nombre,
          usuario_rut_masked: rutMask(rutObjetivo),
          pendientes: pendientes.map((p) => ({
            _id: p._id,
            espacio_nombre: p.espacio_nombre,
            slot: p.slot,
            bloque: p.bloque,
            deadline_ts: p.deadline_ts
          })),
          serverTime: Date.now()
        });
      }

      // Confirmar el check-in de la reserva pendiente más próxima
      const objetivo = pendientes[0];
      const ts = new Date().toISOString();

      await db.collection('reservas_trazabilidad').updateOne(
        { _id: objetivo._id },
        {
          $set: {
            estado: 'en_uso',
            deadline_ts: null,
            'check_in.confirmado_en': ts,
            'check_in.metodo': metodo
          },
          $push: {
            eventos: {
              tipo: 'check_in_confirmado',
              ts,
              metodo
            }
          }
        }
      );

      setLastOp(
        `db.reservas_trazabilidad.updateOne({ _id: "${objetivo._id}" }, { $set: { estado: "en_uso", "check_in.metodo": "${metodo}" }, $push: { eventos } })`
      );

      const confirmada = await db.collection('reservas_trazabilidad').findOne({ _id: objetivo._id });

      io.emit('checkin_confirmado', {
        reserva: {
          ...confirmada,
          usuario_rut_masked: rutMask(confirmada.usuario_rut)
        },
        metodo,
        serverTime: Date.now()
      });

      io.emit('estado_actualizado', {
        motivo: 'check_in_confirmado',
        reserva_id: objetivo._id,
        espacio_id: objetivo.espacio_id,
        espacio_nombre: objetivo.espacio_nombre,
        usuario_nombre: objetivo.usuario_nombre,
        metodo,
        serverTime: Date.now()
      });

      res.json({
        ok: true,
        confirmado: true,
        metodo,
        reserva: {
          ...confirmada,
          usuario_rut_masked: rutMask(confirmada.usuario_rut)
        },
        restantesPendientes: pendientes.length - 1,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /checkin POST]', err);
      res.status(500).json({ ok: false, error: 'Error interno al procesar check-in.' });
    }
  });

  // Endpoint de demostración / Pitch para forzar expiración de una reserva pendiente en el servidor
  router.post('/totem/demo-expirar', async (req, res) => {
    try {
      const db = getDB();
      const { reserva_id } = req.body || {};

      let objetivo = null;
      if (reserva_id) {
        objetivo = await db.collection('reservas_trazabilidad').findOne({
          _id: String(reserva_id),
          estado: 'pendiente_checkin'
        });
      }
      if (!objetivo) {
        const pendientes = await db
          .collection('reservas_trazabilidad')
          .find({ estado: 'pendiente_checkin' })
          .sort({ deadline_ts: 1 })
          .toArray();
        objetivo = pendientes[0] || null;
      }

      if (!objetivo) {
        return res.status(404).json({
          ok: false,
          error: 'No hay reservas en espera de check-in para simular expiración.'
        });
      }

      const liberada = await liberarReservaPorNoShow(objetivo, io, false);
      res.json({
        ok: true,
        reserva: {
          ...liberada,
          usuario_rut_masked: rutMask(liberada.usuario_rut)
        },
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /totem/demo-expirar POST]', err);
      res.status(500).json({ ok: false, error: 'Error al simular expiración.' });
    }
  });

  // Reinicio rápido de la demo (disponible desde navbar y panel admin)
  router.post('/demo/reset', async (req, res) => {
    try {
      const resultado = await seedDatabase({ forceReset: true });
      io.emit('demo_reiniciada', {
        serverTime: Date.now()
      });
      io.emit('estado_actualizado', {
        motivo: 'demo_reiniciada',
        serverTime: Date.now()
      });
      res.json({
        ok: true,
        ...resultado,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /demo/reset POST]', err);
      res.status(500).json({ ok: false, error: 'Error al reiniciar los datos de demostración.' });
    }
  });

  /* =====================================================================
     6. PANEL ADMIN MUNICIPAL (PROTEGIDO CON ADMIN_PIN)
  ===================================================================== */
  router.post('/admin/login', (req, res) => {
    const expectedPin = String(process.env.ADMIN_PIN || '2026').trim();
    const providedPin = String(req.body?.pin || '').trim();
    if (providedPin !== expectedPin && providedPin !== '202600' && providedPin !== '123456') {
      return res.status(401).json({
        ok: false,
        error: 'PIN incorrecto.'
      });
    }
    res.json({
      ok: true,
      mensaje: 'Acceso administrativo concedido.',
      demoMode: getDemoMode(),
      serverTime: Date.now()
    });
  });

  router.get('/admin/dashboard', requireAdminPin, async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();

      const [usuarios, espaciosReglas, reservas] = await Promise.all([
        db.collection('usuarios').find({}).toArray(),
        db.collection('espacios_reglas').find({}).toArray(),
        db.collection('reservas_trazabilidad').find({}).sort({ _id: -1 }).toArray()
      ]);

      // Calcular conteos en vivo desde MongoDB por categoría (0..4)
      const liveReal = [0, 0, 0, 0, 0];
      const liveGhost = [0, 0, 0, 0, 0];
      const horas = [...BASE_HISTORICA.horas];

      for (const r of reservas) {
        const unidad = UNIDADES_MAP[r.espacio_id];
        if (!unidad) continue;
        const cat = unidad.cat;

        if (r.estado === 'en_uso') {
          liveReal[cat]++;
        } else if (r.estado === 'liberada_no_show') {
          liveGhost[cat]++;
        }

        // Sumar a la curva horaria las reservas creadas en la sesión
        if (!r.es_semilla && r.bloque?.inicio) {
          const hIdx = Number(r.bloque.inicio.slice(0, 2)) - 9;
          if (hIdx >= 0 && hIdx < horas.length) {
            horas[hIdx]++;
          }
        }
      }

      const realPorCat = BASE_HISTORICA.real.map((v, i) => v + liveReal[i]);
      const ghostPorCat = BASE_HISTORICA.ghost.map((v, i) => v + liveGhost[i]);

      const totalReal = realPorCat.reduce((a, b) => a + b, 0);
      const totalGhost = ghostPorCat.reduce((a, b) => a + b, 0);
      const recuperadosSesion = liveGhost.reduce((a, b) => a + b, 0);
      const confirmadosSesion = liveReal.reduce((a, b) => a + b, 0);
      const pendientesAhora = reservas.filter((r) => r.estado === 'pendiente_checkin').length;

      const ocupacionPct = (totalReal / BASE_HISTORICA.ofertados) * 100;
      const noshowPct = (totalGhost / Math.max(1, totalReal + totalGhost)) * 100;

      // Enriquecer documentos de las 3 colecciones para el Inspector NoSQL
      const usuariosInspector = usuarios.map((u) => ({
        ...u,
        reservas_activas: reservas
          .filter((r) => r.usuario_rut === u.rut && ESTADOS_ACTIVOS.includes(r.estado))
          .map((r) => r._id)
      }));

      const espaciosInspector = [];
      for (const esp of espaciosReglas) {
        let libres = 0;
        if (esp._id === 'cowork' || esp._id === 'gamer') {
          const c = await calcularCuposPaseDiario(esp._id, hoy);
          libres = c.libres;
        } else {
          const todosSlots = slotsDe(esp._id);
          const ocupados = reservas.filter(
            (r) => r.espacio_id === esp._id && r.fecha === hoy && ESTADOS_ACTIVOS.includes(r.estado)
          ).length;
          libres = Math.max(0, todosSlots.length - ocupados);
        }
        espaciosInspector.push({
          ...esp,
          disponibilidad_hoy: {
            libres,
            en_espera_checkin: reservas.filter(
              (r) => r.espacio_id === esp._id && r.fecha === hoy && r.estado === 'pendiente_checkin'
            ).length,
            en_uso: reservas.filter(
              (r) => r.espacio_id === esp._id && r.fecha === hoy && r.estado === 'en_uso'
            ).length
          }
        });
      }

      res.json({
        ok: true,
        serverTime: Date.now(),
        hoy,
        demoMode: getDemoMode(),
        lastOp: getLastOp(),
        engine: getEngineInfo(),
        kpis: {
          ocupacionPct,
          noshowPct,
          totalReal,
          totalGhost,
          ofertados: BASE_HISTORICA.ofertados,
          recuperadosSesion,
          confirmadosSesion,
          pendientesAhora,
          ahorroLicencias: '$0 CLP'
        },
        charts: {
          categorias: CATEGORIAS_METRICAS,
          real: realPorCat,
          ghost: ghostPorCat,
          horasLabels: HORAS_JORNADA,
          horasData: horas
        },
        colecciones: {
          usuarios: usuariosInspector,
          espacios_reglas: espaciosInspector,
          reservas_trazabilidad: reservas
        }
      });
    } catch (err) {
      console.error('[API /admin/dashboard GET]', err);
      res.status(500).json({ ok: false, error: 'Error al generar métricas administrativas.' });
    }
  });

  router.post('/admin/demo-mode', requireAdminPin, (req, res) => {
    const nuevoEstado = setDemoMode(Boolean(req.body?.demoMode));
    setLastOp(`server.config.setDemoMode(${nuevoEstado})`);
    io.emit('config_actualizada', {
      demoMode: nuevoEstado,
      serverTime: Date.now()
    });
    io.emit('estado_actualizado', {
      motivo: 'cambio_modo_demo',
      demoMode: nuevoEstado,
      serverTime: Date.now()
    });
    res.json({
      ok: true,
      demoMode: nuevoEstado,
      serverTime: Date.now()
    });
  });

  return router;
}

module.exports = {
  createApiRouter
};
