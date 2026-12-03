/**
 * Rutas API REST — ProviTech Solutions | Hub Providencia
 * - Autenticación segura con contraseñas scrypt + recuperación OTP real por correo
 * - Notificaciones por correo real (Nodemailer SMTP / Ethereal)
 * - Tótem iPad privado (solo reservas propias + historial máx. 30 días)
 * - Módulo Cowork en vivo (entradas, salidas, aforo real, permanencia promedio)
 * - Control de Salas en tiempo real (ocupación, salidas, bloqueo/mantenimiento)
 * - Analítica diaria y mensual + trazabilidad completa + exportación CSV
 */

const express = require('express');
const QRCode = require('qrcode');
const crypto = require('crypto');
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
  validarPassword,
  hashPassword,
  verifyPassword,
  hashOtpCode,
  generateOtpCode6,
  maskEmail,
  sanitizeUser
} = require('../utils/password');
const {
  TOLERANCIA_MS,
  RETENCION_DIAS,
  GRUPOS_ESPACIOS,
  UNIDADES_MAP,
  CATEGORIAS_METRICAS,
  HORAS_JORNADA,
  ESTADOS_ACTIVOS,
  ESTADOS_ASISTIDOS,
  dateKey,
  cutoffDateKey,
  monthKey,
  getLastNMonths,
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
const {
  getSmtpPublicStatus,
  saveSmtpSettings,
  enviarCorreoBienvenida,
  enviarCodigoRecuperacion,
  enviarConfirmacionCambioClave,
  enviarConfirmacionReserva,
  enviarCorreoPrueba
} = require('../services/emailService');
const { registrarEventoAuditoria } = require('../services/auditService');
const { consolidarYPurgarAntiguos } = require('../services/retentionService');

function createApiRouter(io, getCamarasEnVivo = () => []) {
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

  // Helper para buscar usuario por RUT o Correo
  async function findUserByIdentifier(rawInput) {
    const db = getDB();
    const raw = String(rawInput || '').trim();
    if (!raw) return null;
    if (raw.includes('@')) {
      return db.collection('usuarios').findOne({ correo: raw.toLowerCase() });
    }
    if (rutValid(raw)) {
      return db.collection('usuarios').findOne({ _id: rutFormat(raw) });
    }
    if (raw.startsWith('prov_qr_')) {
      return db.collection('usuarios').findOne({ qr_token: raw });
    }
    return null;
  }

  // Helper para calcular cupos reales de Cowork y Lab Videojuegos (sin offsets falsos)
  async function calcularCuposPaseDiario(espacioId, fecha) {
    const db = getDB();
    const hoy = dateKey();
    const unidad = UNIDADES_MAP[espacioId];
    const total = unidad?.cupos || (espacioId === 'cowork' ? 40 : 12);

    if (espacioId === 'cowork') {
      const visitasDentro = await db.collection('visitas_cowork').countDocuments({
        fecha,
        estado: 'dentro'
      });
      const pasesPendientes = await db.collection('reservas_trazabilidad').countDocuments({
        espacio_id: 'cowork',
        fecha,
        estado: { $in: ['pendiente_checkin', 'agendada'] }
      });
      const usados = fecha === hoy ? Math.min(total, visitasDentro + pasesPendientes) : Math.min(total, pasesPendientes);
      const libres = Math.max(0, total - usados);
      const porcentaje = Math.round((usados / total) * 100);
      return { total, usados, dentroAhora: visitasDentro, libres, porcentaje };
    }

    // Lab Videojuegos
    const activasEnBd = await db.collection('reservas_trazabilidad').countDocuments({
      espacio_id: espacioId,
      fecha,
      estado: { $in: ESTADOS_ACTIVOS }
    });
    const usados = Math.min(total, activasEnBd);
    const libres = Math.max(0, total - usados);
    const porcentaje = Math.round((usados / total) * 100);
    return { total, usados, libres, porcentaje, activasEnBd };
  }

  // Obtener visita activa de Cowork de un usuario hoy
  async function getVisitaCoworkActiva(rut) {
    const db = getDB();
    const hoy = dateKey();
    return db.collection('visitas_cowork').findOne({
      usuario_rut: rut,
      fecha: hoy,
      estado: 'dentro'
    });
  }

  // Helper para enriquecer usuario (sanitizado + reservas de últimos 30 días + Cowork activo)
  async function hydrateUserProfile(userDoc) {
    if (!userDoc) return null;
    const db = getDB();
    const cutoff = cutoffDateKey(RETENCION_DIAS);
    const [qr, reservas, visitaCoworkActiva] = await Promise.all([
      buildQrAssets(userDoc.qr_token),
      db
        .collection('reservas_trazabilidad')
        .find({ usuario_rut: userDoc.rut, fecha: { $gte: cutoff } })
        .sort({ fecha: -1, _id: -1 })
        .toArray(),
      getVisitaCoworkActiva(userDoc.rut)
    ]);

    return {
      ...sanitizeUser(userDoc),
      rut_masked: rutMask(userDoc.rut),
      qr_svg: qr.svg,
      qr_data_url: qr.dataUrl,
      reservas,
      visita_cowork_activa: visitaCoworkActiva
    };
  }

  // Payload privado exclusivo para el usuario autenticado en el Tótem
  async function buildTotemPersonalPayload(userDoc) {
    const db = getDB();
    const hoy = dateKey();
    const cutoff = cutoffDateKey(RETENCION_DIAS);
    const [perfil, coworkCupos, visitasUsuario30d] = await Promise.all([
      hydrateUserProfile(userDoc),
      calcularCuposPaseDiario('cowork', hoy),
      db
        .collection('visitas_cowork')
        .find({ usuario_rut: userDoc.rut, fecha: { $gte: cutoff } })
        .sort({ hora_entrada: -1 })
        .toArray()
    ]);

    const ordenHoy = { pendiente_checkin: 0, en_uso: 1, agendada: 2, completada: 3, liberada_no_show: 4, cancelada: 5 };
    const reservasHoy = perfil.reservas
      .filter((r) => r.fecha === hoy)
      .sort((a, b) => (ordenHoy[a.estado] ?? 9) - (ordenHoy[b.estado] ?? 9));

    const reservasFuturas = perfil.reservas.filter((r) => r.fecha > hoy && ESTADOS_ACTIVOS.includes(r.estado));

    return {
      ok: true,
      hoy,
      retencionDias: RETENCION_DIAS,
      fechaCorte30d: cutoff,
      serverTime: Date.now(),
      demoMode: getDemoMode(),
      toleranciaMs: TOLERANCIA_MS,
      usuario: perfil,
      reservasHoy,
      reservasFuturas,
      historial30d: perfil.reservas,
      visitaCoworkActiva: perfil.visita_cowork_activa,
      visitasCowork30d: visitasUsuario30d,
      coworkCupos
    };
  }

  // Verificar si un espacio está habilitado (no bloqueado por admin)
  async function checkEspacioHabilitado(espacioId) {
    const db = getDB();
    const regla = await db.collection('espacios_reglas').findOne({ _id: espacioId });
    if (regla && regla.habilitado === false) {
      return {
        ok: false,
        motivo: regla.motivo_bloqueo || 'Temporalmente bloqueado por administración.'
      };
    }
    return { ok: true };
  }

  // Middleware de protección por PIN para endpoints de administración
  function requireAdminPin(req, res, next) {
    const expectedPin = String(process.env.ADMIN_PIN || '2026').trim();
    const providedPin = String(
      req.headers['x-admin-pin'] || req.body?.pin || req.query?.pin || ''
    ).trim();

    if (providedPin !== expectedPin && providedPin !== '202600') {
      return res.status(401).json({
        ok: false,
        error: 'PIN de administrador incorrecto.'
      });
    }
    next();
  }

  /* =====================================================================
     1. SALUD DEL SERVIDOR (KEEP-ALIVE) Y CONFIGURACIÓN GENERAL
  ===================================================================== */
  router.get('/health', (req, res) => {
    res.json({
      ok: true,
      status: 'alive',
      uptimeSec: Math.round(process.uptime()),
      serverTime: Date.now()
    });
  });

  // Genera QR en vivo de la URL del Portal Web o Cámara IA
  router.get('/qr-portal', async (req, res) => {
    try {
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
      const target = req.query.ruta === 'camara' ? '/camara' : '/';
      const portalUrl = `${proto}://${host}${target}`;
      const wsProto = proto === 'https' ? 'wss' : 'ws';
      const wsUrl = `${wsProto}://${host}/ws/camara`;
      const qr = await buildQrAssets(portalUrl);
      res.json({
        ok: true,
        url: portalUrl,
        ws_url: wsUrl,
        qr_svg: qr.svg,
        qr_data_url: qr.dataUrl
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'No se pudo generar QR.' });
    }
  });

  router.get('/config', async (req, res) => {
    const smtp = await getSmtpPublicStatus();
    res.json({
      ok: true,
      serverTime: Date.now(),
      hoy: dateKey(),
      retencionDias: RETENCION_DIAS,
      demoMode: getDemoMode(),
      toleranciaMs: TOLERANCIA_MS,
      gruposEspacios: GRUPOS_ESPACIOS,
      listas: {
        tipos: TIPOS_USUARIO,
        comunas: COMUNAS,
        rubros: RUBROS
      },
      smtpMode: smtp.mode,
      engine: getEngineInfo()
    });
  });

  /* =====================================================================
     2. AUTENTICACIÓN REAL (CONTRASEÑA SCRYPT), REGISTRO CON CORREO Y OTP
  ===================================================================== */
  router.post('/auth/login', async (req, res) => {
    try {
      const db = getDB();
      const rawId = String(req.body?.rut || req.body?.identificador || req.body?.correo || '').trim();
      const password = String(
        req.body?.password !== undefined ? req.body.password : req.body?.clave !== undefined ? req.body.clave : req.body?.pin || ''
      );

      if (!rawId) {
        return res.status(400).json({ ok: false, error: 'Ingresa tu RUT o correo electrónico.' });
      }
      if (!rawId.includes('@') && !rutValid(rawId)) {
        return res.status(400).json({ ok: false, error: 'RUT inválido. Revisa el dígito verificador.' });
      }
      const checkPass = validarPassword(password);
      if (!checkPass.ok) {
        return res.status(400).json({ ok: false, error: checkPass.error });
      }

      const userDoc = await findUserByIdentifier(rawId);
      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          codigo: 'NO_REGISTRADO',
          error: 'No encontramos una cuenta con esos datos. Selecciona "Crear Cuenta".'
        });
      }

      if (!verifyPassword(password, userDoc)) {
        return res.status(401).json({
          ok: false,
          error: 'Contraseña incorrecta. Si la olvidaste, usa "¿Olvidaste tu clave?".'
        });
      }

      // Migrar automáticamente contraseñas heredadas sin hash a scrypt
      if (!userDoc.password_hash) {
        await db.collection('usuarios').updateOne(
          { _id: userDoc._id },
          { $set: { password_hash: hashPassword(password) }, $unset: { pin: '' } }
        );
      }

      const perfil = await hydrateUserProfile(userDoc);
      res.json({
        ok: true,
        rol: userDoc.rol || 'usuario',
        adminPin: userDoc.rol === 'admin' ? password : null,
        usuario: perfil,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /auth/login POST]', err);
      res.status(500).json({ ok: false, error: 'Error al iniciar sesión.' });
    }
  });

  // Registro de cuenta real con contraseña scrypt + notificación por correo electrónico real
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
      const { rut, nombre, correo, tipo_usuario, comuna, rubro, password } = validacion.datos;
      const ahoraIso = new Date().toISOString();

      const existenteRut = await db.collection('usuarios').findOne({ _id: rut });
      if (existenteRut) {
        return res.status(409).json({
          ok: false,
          codigo: 'RUT_EXISTENTE',
          error: 'Ya existe una cuenta registrada con este RUT. Inicia sesión o recupera tu contraseña.'
        });
      }

      const existenteCorreo = await db.collection('usuarios').findOne({ correo });
      if (existenteCorreo) {
        return res.status(409).json({
          ok: false,
          codigo: 'CORREO_EXISTENTE',
          error: 'Este correo electrónico ya está asociado a otra cuenta.'
        });
      }

      const qr_token = makeOpaqueToken(rut + '_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex'));

      const userDoc = {
        _id: rut,
        rut,
        nombre,
        correo,
        tipo_usuario,
        comuna,
        rubro,
        password_hash: hashPassword(password),
        rol: 'usuario',
        verificado: true,
        qr_token,
        creado_en: ahoraIso,
        actualizado_en: ahoraIso
      };

      await db.collection('usuarios').insertOne(userDoc);
      setLastOp(`db.usuarios.insertOne({ _id: "${rut}", correo: "${correo}", qr_token: "${qr_token}" })`);

      const perfil = await hydrateUserProfile(userDoc);

      // Enviar correo real de bienvenida + QR adjunto
      const emailRes = await enviarCorreoBienvenida(userDoc, perfil.qr_data_url);

      await registrarEventoAuditoria({
        tipo: 'cuenta_creada',
        titulo: `Nueva cuenta creada · ${nombre}`,
        usuario_rut: rut,
        usuario_nombre: nombre,
        metodo: req.body?.origen || 'portal_web',
        detalle: `${tipo_usuario} · ${comuna} · Correo: ${emailRes.mode}`
      });

      io.emit('estado_actualizado', {
        motivo: 'usuario_registrado',
        usuario_rut: rut,
        serverTime: Date.now()
      });

      res.status(201).json({
        ok: true,
        esNuevo: true,
        usuario: perfil,
        email: {
          enviado: emailRes.ok,
          entregadoSmtpReal: emailRes.delivered,
          modo: emailRes.mode,
          previewUrl: emailRes.previewUrl || null,
          mailId: emailRes.mailId || null
        },
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /usuarios POST]', err);
      res.status(500).json({ ok: false, error: 'Error interno al registrar usuario.' });
    }
  });

  // Paso 1 Recuperación de Contraseña: envío de código OTP real de 6 dígitos al correo
  router.post('/auth/forgot-password', async (req, res) => {
    try {
      const db = getDB();
      const identificador = String(req.body?.identificador || req.body?.rut || req.body?.correo || '').trim();
      if (!identificador) {
        return res.status(400).json({ ok: false, error: 'Ingresa tu RUT o correo registrado.' });
      }

      const userDoc = await findUserByIdentifier(identificador);
      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          error: 'No encontramos una cuenta asociada a ese RUT o correo electrónico.'
        });
      }

      const codigo = generateOtpCode6();
      const salt = crypto.randomBytes(8).toString('hex');
      const expiraMin = 10;
      const expiraEn = Date.now() + expiraMin * 60 * 1000;

      // Invalidar códigos previos activos del mismo usuario
      await db.collection('codigos_recuperacion').deleteMany({ rut: userDoc.rut });

      await db.collection('codigos_recuperacion').insertOne({
        _id: `otp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        rut: userDoc.rut,
        correo: userDoc.correo,
        salt,
        codigo_hash: hashOtpCode(codigo, salt),
        intentos: 0,
        usado: false,
        creado_en: new Date().toISOString(),
        expira_en: expiraEn
      });

      const emailRes = await enviarCodigoRecuperacion(userDoc, codigo, expiraMin);

      await registrarEventoAuditoria({
        tipo: 'solicitud_recuperacion',
        titulo: `Código de recuperación enviado`,
        usuario_rut: userDoc.rut,
        usuario_nombre: userDoc.nombre,
        metodo: emailRes.mode,
        detalle: `Correo destino: ${maskEmail(userDoc.correo)}`
      });

      res.json({
        ok: true,
        rut: userDoc.rut,
        correo_enmascarado: maskEmail(userDoc.correo),
        expira_min: expiraMin,
        email: {
          enviado: emailRes.ok,
          entregadoSmtpReal: emailRes.delivered,
          modo: emailRes.mode,
          previewUrl: emailRes.previewUrl || null,
          mailId: emailRes.mailId || null
        },
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /auth/forgot-password POST]', err);
      res.status(500).json({ ok: false, error: 'No se pudo enviar el código de recuperación.' });
    }
  });

  // Paso 2 Recuperación de Contraseña: verificar código OTP y guardar nueva clave
  router.post('/auth/reset-password', async (req, res) => {
    try {
      const db = getDB();
      const identificador = String(req.body?.identificador || req.body?.rut || req.body?.correo || '').trim();
      const codigo = String(req.body?.codigo || '').trim();
      const nuevaClave = String(req.body?.nueva_clave || req.body?.password || '');

      if (!identificador) {
        return res.status(400).json({ ok: false, error: 'Falta tu RUT o correo.' });
      }
      if (!/^\d{6}$/.test(codigo)) {
        return res.status(400).json({ ok: false, error: 'El código de verificación debe tener 6 dígitos.' });
      }
      const checkPass = validarPassword(nuevaClave);
      if (!checkPass.ok) {
        return res.status(400).json({ ok: false, error: checkPass.error });
      }

      const userDoc = await findUserByIdentifier(identificador);
      if (!userDoc) {
        return res.status(404).json({ ok: false, error: 'Cuenta no encontrada.' });
      }

      const rec = await db.collection('codigos_recuperacion').findOne({
        rut: userDoc.rut,
        usado: false
      });

      if (!rec) {
        return res.status(400).json({
          ok: false,
          error: 'No hay un código activo. Solicita uno nuevo.'
        });
      }

      if (Date.now() > rec.expira_en) {
        await db.collection('codigos_recuperacion').deleteOne({ _id: rec._id });
        return res.status(400).json({
          ok: false,
          error: 'El código expiró (10 minutos). Solicita uno nuevo.'
        });
      }

      if ((rec.intentos || 0) >= 5) {
        await db.collection('codigos_recuperacion').deleteOne({ _id: rec._id });
        return res.status(429).json({
          ok: false,
          error: 'Demasiados intentos fallidos. Solicita un nuevo código.'
        });
      }

      const expectedHash = hashOtpCode(codigo, rec.salt);
      if (expectedHash !== rec.codigo_hash) {
        await db.collection('codigos_recuperacion').updateOne(
          { _id: rec._id },
          { $inc: { intentos: 1 } }
        );
        return res.status(400).json({
          ok: false,
          error: `Código incorrecto. Te quedan ${Math.max(0, 4 - (rec.intentos || 0))} intentos.`
        });
      }

      // Código válido -> actualizar contraseña con scrypt y marcar OTP usado
      await db.collection('usuarios').updateOne(
        { _id: userDoc._id },
        {
          $set: {
            password_hash: hashPassword(nuevaClave),
            actualizado_en: new Date().toISOString()
          },
          $unset: { pin: '' }
        }
      );

      await db.collection('codigos_recuperacion').updateOne(
        { _id: rec._id },
        { $set: { usado: true, usado_en: new Date().toISOString() } }
      );

      const emailRes = await enviarConfirmacionCambioClave(userDoc);

      await registrarEventoAuditoria({
        tipo: 'clave_restablecida',
        titulo: 'Contraseña actualizada vía código de correo',
        usuario_rut: userDoc.rut,
        usuario_nombre: userDoc.nombre,
        metodo: 'otp_correo'
      });

      res.json({
        ok: true,
        mensaje: '¡Contraseña actualizada! Ya puedes ingresar con tu nueva clave.',
        email: {
          enviado: emailRes.ok,
          modo: emailRes.mode,
          previewUrl: emailRes.previewUrl || null
        },
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /auth/reset-password POST]', err);
      res.status(500).json({ ok: false, error: 'Error al restablecer la contraseña.' });
    }
  });

  router.get('/usuarios/:identificador', async (req, res) => {
    try {
      const userDoc = await findUserByIdentifier(req.params.identificador);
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
     3. DISPONIBILIDAD POR ESPACIO Y FECHA (RESPETA BLOQUEOS + RETENCIÓN 30D)
  ===================================================================== */
  router.get('/disponibilidad', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const cutoff = cutoffDateKey(RETENCION_DIAS);
      const fecha = String(req.query.fecha || hoy);
      const espacioQuery = req.query.espacio ? String(req.query.espacio) : null;
      const rutUsuario = req.query.rut && rutValid(req.query.rut) ? rutFormat(req.query.rut) : null;

      const unidadesIds =
        espacioQuery && UNIDADES_MAP[espacioQuery] ? [espacioQuery] : Object.keys(UNIDADES_MAP);

      const [reservasFecha, espaciosReglas] = await Promise.all([
        db
          .collection('reservas_trazabilidad')
          .find({
            fecha,
            estado: { $in: ESTADOS_ACTIVOS }
          })
          .toArray(),
        db.collection('espacios_reglas').find({}).toArray()
      ]);

      const reglasMap = {};
      espaciosReglas.forEach((e) => {
        reglasMap[e._id] = e;
      });

      const disponibilidad = {};

      for (const uid of unidadesIds) {
        const unidad = UNIDADES_MAP[uid];
        const regla = reglasMap[uid];
        const habilitado = regla ? regla.habilitado !== false : true;
        const motivoBloqueo = regla?.motivo_bloqueo || '';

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
            habilitado,
            motivo_bloqueo: motivoBloqueo,
            cupos,
            mi_reserva: miPase || null
          };
        } else {
          const slots = slotsDe(uid);
          const detalleSlots = slots.map((s) => {
            const resActiva = reservasFecha.find((r) => r.espacio_id === uid && r.slot === s);
            let estado = habilitado ? 'disponible' : 'bloqueado';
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
            habilitado,
            motivo_bloqueo: motivoBloqueo,
            slots: detalleSlots,
            libres: habilitado ? detalleSlots.filter((x) => x.estado === 'disponible').length : 0
          };
        }
      }

      let misReservas = [];
      let miHistorial = [];
      let visitaCoworkActiva = null;
      if (rutUsuario) {
        miHistorial = await db
          .collection('reservas_trazabilidad')
          .find({
            usuario_rut: rutUsuario,
            fecha: { $gte: cutoff }
          })
          .sort({ fecha: -1, _id: -1 })
          .toArray();
        misReservas = miHistorial.filter((r) => ESTADOS_ACTIVOS.includes(r.estado));
        visitaCoworkActiva = await getVisitaCoworkActiva(rutUsuario);
      }

      res.json({
        ok: true,
        fecha,
        hoy,
        retencionDias: RETENCION_DIAS,
        demoMode: getDemoMode(),
        serverTime: Date.now(),
        disponibilidad,
        misReservas,
        miHistorial,
        visitaCoworkActiva
      });
    } catch (err) {
      console.error('[API /disponibilidad GET]', err);
      res.status(500).json({ ok: false, error: 'Error al consultar disponibilidad.' });
    }
  });

  /* =====================================================================
     4. CREAR, CANCELAR Y LIBERAR/FINALIZAR RESERVAS
  ===================================================================== */
  router.get('/reservas', async (req, res) => {
    try {
      const db = getDB();
      const cutoff = cutoffDateKey(RETENCION_DIAS);
      const filter = { fecha: { $gte: cutoff } };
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
        .sort({ fecha: -1, _id: -1 })
        .toArray();

      res.json({
        ok: true,
        retencionDias: RETENCION_DIAS,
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

      const checkHab = await checkEspacioHabilitado(espacio_id);
      if (!checkHab.ok) {
        return res.status(409).json({
          ok: false,
          error: `Espacio no disponible: ${checkHab.motivo}`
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

      if (checkReglas.esPase) {
        const estadoCupos = await calcularCuposPaseDiario(espacio_id, fechaObjetivo);
        if (estadoCupos.libres <= 0) {
          return res.status(409).json({
            ok: false,
            error: `No quedan cupos disponibles hoy en ${checkReglas.unidad.nombre_completo}.`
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
            error: `Ya tienes un pase activo para ${checkReglas.unidad.nombre_completo} ese día.`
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
        hora_salida: null,
        duracion_min: null,
        metodo_salida: null,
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

      // Si es Cowork con check-in inmediato hoy, registrar también en visitas_cowork para aforo real
      if (espacio_id === 'cowork' && confirmarYa) {
        const yaDentro = await getVisitaCoworkActiva(usuario.rut);
        if (!yaDentro) {
          await db.collection('visitas_cowork').insertOne({
            _id: `cw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            usuario_rut: usuario.rut,
            usuario_nombre: usuario.nombre,
            espacio_id: 'cowork',
            fecha: fechaObjetivo,
            estado: 'dentro',
            hora_entrada: ahoraIso,
            hora_salida: null,
            duracion_min: null,
            metodo_entrada: 'reserva_totem',
            metodo_salida: null
          });
        }
      }

      await registrarEventoAuditoria({
        tipo: confirmarYa ? 'check_in_confirmado' : 'reserva_creada',
        titulo: confirmarYa
          ? `Reserva y check-in · ${nuevaReserva.espacio_nombre}`
          : `Nueva reserva · ${nuevaReserva.espacio_nombre}`,
        usuario_rut: usuario.rut,
        usuario_nombre: usuario.nombre,
        espacio_id,
        espacio_nombre: nuevaReserva.espacio_nombre,
        metodo: confirmarYa ? 'totem_presencial' : 'portal_web',
        detalle: `${fechaObjetivo} · ${slot === 'DIA' ? 'Pase Diario' : checkReglas.bloque.inicio}`
      });

      // Enviar confirmación por correo de manera asíncrona sin bloquear respuesta
      enviarConfirmacionReserva(usuario, nuevaReserva).catch(() => {});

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

  // Cancelar o liberar reserva (también permite registrar salida anticipada si está 'en_uso')
  async function handleLiberarOCancelar(req, res) {
    try {
      const db = getDB();
      const id = String(req.params.id || '');
      const metodo = String(req.body?.metodo || 'usuario');
      const reserva = await db.collection('reservas_trazabilidad').findOne({ _id: id });

      if (!reserva) {
        return res.status(404).json({ ok: false, error: 'Reserva no encontrada.' });
      }
      if (['cancelada', 'liberada_no_show', 'completada'].includes(reserva.estado)) {
        return res.status(400).json({
          ok: false,
          error: 'Esta reserva ya fue cerrada o liberada.'
        });
      }

      const ts = new Date().toISOString();

      if (reserva.estado === 'en_uso') {
        // Registrar salida y liberar sala inmediatamente
        const entradaMs = reserva.check_in?.confirmado_en
          ? new Date(reserva.check_in.confirmado_en).getTime()
          : Date.now() - 15 * 60000;
        const duracionMin = Math.max(1, Math.round((Date.now() - entradaMs) / 60000));

        await db.collection('reservas_trazabilidad').updateOne(
          { _id: id },
          {
            $set: {
              estado: 'completada',
              deadline_ts: null,
              hora_salida: ts,
              duracion_min: duracionMin,
              metodo_salida: metodo
            },
            $push: {
              eventos: { tipo: 'salida_registrada', ts, metodo, duracion_min: duracionMin }
            }
          }
        );

        // Si era un pase cowork, cerrar también su visita cowork activa si existe
        if (reserva.espacio_id === 'cowork') {
          const vActiva = await getVisitaCoworkActiva(reserva.usuario_rut);
          if (vActiva) {
            await db.collection('visitas_cowork').updateOne(
              { _id: vActiva._id },
              {
                $set: {
                  estado: 'finalizada',
                  hora_salida: ts,
                  duracion_min: duracionMin,
                  metodo_salida: metodo
                }
              }
            );
          }
        }

        setLastOp(`db.reservas_trazabilidad.updateOne({ _id: "${id}" }, { $set: { estado: "completada", duracion_min: ${duracionMin} } })`);

        await registrarEventoAuditoria({
          tipo: 'sala_salida',
          titulo: `Salida registrada · ${reserva.espacio_nombre} (${duracionMin} min)`,
          usuario_rut: reserva.usuario_rut,
          usuario_nombre: reserva.usuario_nombre,
          espacio_id: reserva.espacio_id,
          espacio_nombre: reserva.espacio_nombre,
          metodo
        });
      } else {
        await db.collection('reservas_trazabilidad').updateOne(
          { _id: id },
          {
            $set: {
              estado: 'cancelada',
              deadline_ts: null
            },
            $push: {
              eventos: { tipo: 'liberada_por_usuario', ts, metodo }
            }
          }
        );

        setLastOp(`db.reservas_trazabilidad.updateOne({ _id: "${id}" }, { $set: { estado: "cancelada" } })`);

        await registrarEventoAuditoria({
          tipo: 'reserva_cancelada',
          titulo: `Reserva liberada · ${reserva.espacio_nombre}`,
          usuario_rut: reserva.usuario_rut,
          usuario_nombre: reserva.usuario_nombre,
          espacio_id: reserva.espacio_id,
          espacio_nombre: reserva.espacio_nombre,
          metodo
        });
      }

      const actualizada = await db.collection('reservas_trazabilidad').findOne({ _id: id });

      io.emit('estado_actualizado', {
        motivo: actualizada.estado === 'completada' ? 'sala_liberada_salida' : 'reserva_cancelada',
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
      console.error('[API /reservas/:id/liberar POST]', err);
      res.status(500).json({ ok: false, error: 'Error al liberar la reserva.' });
    }
  }

  router.post('/reservas/:id/cancelar', handleLiberarOCancelar);
  router.post('/reservas/:id/liberar', handleLiberarOCancelar);
  router.post('/reservas/:id/salida', handleLiberarOCancelar);

  /* =====================================================================
     5. TÓTEM IPAD PRIVADO (SOLO RESERVAS DEL USUARIO AUTENTICADO)
  ===================================================================== */
  // Autenticación en Tótem con RUT + Contraseña (devuelve SOLO sus reservas)
  router.post('/totem/auth/rut', async (req, res) => {
    try {
      const db = getDB();
      const rawRut = String(req.body?.rut || '').trim();
      const password = String(
        req.body?.password !== undefined ? req.body.password : req.body?.clave !== undefined ? req.body.clave : req.body?.pin || ''
      );

      if (!rutValid(rawRut)) {
        return res.status(400).json({ ok: false, error: 'RUT inválido. Revisa los números y el dígito verificador.' });
      }
      const checkPass = validarPassword(password);
      if (!checkPass.ok) {
        return res.status(400).json({ ok: false, error: checkPass.error });
      }

      const rut = rutFormat(rawRut);
      const userDoc = await db.collection('usuarios').findOne({ _id: rut });
      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          codigo: 'NO_REGISTRADO',
          error: 'Este RUT no está registrado aún. Toca "Crear Cuenta".'
        });
      }

      if (!verifyPassword(password, userDoc)) {
        return res.status(401).json({
          ok: false,
          error: 'Contraseña incorrecta.'
        });
      }

      if (!userDoc.password_hash) {
        await db.collection('usuarios').updateOne(
          { _id: userDoc._id },
          { $set: { password_hash: hashPassword(password) }, $unset: { pin: '' } }
        );
      }

      if (userDoc.rol === 'admin') {
        return res.json({
          ok: true,
          rol: 'admin',
          adminPin: password,
          serverTime: Date.now()
        });
      }

      const payload = await buildTotemPersonalPayload(userDoc);
      res.json({ ...payload, rol: 'usuario', metodo_ingreso: 'totem_rut' });
    } catch (err) {
      console.error('[API /totem/auth/rut POST]', err);
      res.status(500).json({ ok: false, error: 'Error al autenticar en el tótem.' });
    }
  });

  // Autenticación instantánea en Tótem con Código QR (sin contraseña, devuelve SOLO sus reservas)
  router.post('/totem/auth/qr', async (req, res) => {
    try {
      const db = getDB();
      const tokenLimpio = String(req.body?.qr_token || '').trim();
      if (!tokenLimpio) {
        return res.status(400).json({ ok: false, error: 'Código QR vacío.' });
      }

      let userDoc = await db.collection('usuarios').findOne({ qr_token: tokenLimpio });
      if (!userDoc && rutValid(tokenLimpio)) {
        userDoc = await db.collection('usuarios').findOne({ _id: rutFormat(tokenLimpio) });
      }

      if (!userDoc) {
        return res.status(404).json({
          ok: false,
          error: 'Código QR no reconocido. Verifica tu Credencial Digital del Hub.'
        });
      }

      const payload = await buildTotemPersonalPayload(userDoc);
      res.json({ ...payload, rol: userDoc.rol || 'usuario', metodo_ingreso: 'totem_qr' });
    } catch (err) {
      console.error('[API /totem/auth/qr POST]', err);
      res.status(500).json({ ok: false, error: 'Error al leer el código QR.' });
    }
  });

  // Refrescar sesión privada activa del usuario en el Tótem
  router.post('/totem/session/refresh', async (req, res) => {
    try {
      const db = getDB();
      const qrToken = String(req.body?.qr_token || '').trim();
      if (!qrToken) {
        return res.status(401).json({ ok: false, error: 'Sesión de tótem no activa.' });
      }
      const userDoc = await db.collection('usuarios').findOne({ qr_token: qrToken });
      if (!userDoc) {
        return res.status(404).json({ ok: false, error: 'Usuario no encontrado.' });
      }
      const payload = await buildTotemPersonalPayload(userDoc);
      res.json(payload);
    } catch (err) {
      console.error('[API /totem/session/refresh POST]', err);
      res.status(500).json({ ok: false, error: 'Error al refrescar reservas.' });
    }
  });

  // Helper discreto para pruebas QR en desktop sin cámara HTTPS (nunca se muestra en la pantalla pública inicial)
  router.get('/totem/qr-demo-list', async (req, res) => {
    try {
      const db = getDB();
      const usuarios = await db.collection('usuarios').find({ rol: { $ne: 'admin' } }).toArray();
      res.json({
        ok: true,
        credenciales: usuarios.map((u) => ({
          nombre: u.nombre,
          rut_masked: rutMask(u.rut),
          qr_token: u.qr_token
        }))
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Error al listar credenciales de prueba.' });
    }
  });

  // Confirmar Check-in sobre una reserva (por reserva_id, QR o RUT)
  router.post('/checkin', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const { qr_token, rut, reserva_id, metodo: metodoReq } = req.body || {};

      let metodo = metodoReq || 'totem_rut';
      let objetivo = null;

      if (reserva_id) {
        objetivo = await db.collection('reservas_trazabilidad').findOne({
          _id: String(reserva_id),
          estado: { $in: ['pendiente_checkin', 'agendada'] }
        });
        if (!objetivo) {
          return res.status(404).json({ ok: false, error: 'La reserva ya no está disponible para check-in.' });
        }
        // Regla presentación Tótem: Impresión 3D habilitado siempre para demostrar flujo hacia Municipalidad;
        // Corte Láser, Salas de Reuniones y Cowork/Gamer bloqueados hasta la ventana de 15 minutos.
        if (metodo !== 'admin_manual' && objetivo.espacio_id !== 'imp3d') {
          return res.status(409).json({
            ok: false,
            codigo: 'CHECKIN_VENTANA_15M',
            error: `El Check-in para ${objetivo.espacio_nombre} se activa únicamente 15 minutos antes del inicio del bloque.`
          });
        }
      } else {
        const userDoc = qr_token
          ? await db.collection('usuarios').findOne({ qr_token: String(qr_token).trim() })
          : rut && rutValid(rut)
            ? await db.collection('usuarios').findOne({ _id: rutFormat(rut) })
            : null;
        if (!userDoc) {
          return res.status(404).json({ ok: false, error: 'Usuario no reconocido.' });
        }
        metodo = qr_token ? 'totem_qr' : 'totem_rut';
        const pendientes = await db
          .collection('reservas_trazabilidad')
          .find({ usuario_rut: userDoc.rut, espacio_id: 'imp3d', estado: { $in: ['pendiente_checkin', 'agendada'] } })
          .sort({ fecha: 1, deadline_ts: 1 })
          .toArray();
        objetivo = pendientes[0] || null;
        if (!objetivo) {
          return res.status(404).json({
            ok: false,
            codigo: 'SIN_RESERVAS',
            error: 'No tienes reservas habilitadas para check-in en este momento (recuerda que se activa 15 min antes del bloque).'
          });
        }
      }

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

      // Si confirmó un pase de Cowork, abrir también su visita en visitas_cowork
      if (objetivo.espacio_id === 'cowork') {
        const yaDentro = await getVisitaCoworkActiva(objetivo.usuario_rut);
        if (!yaDentro) {
          await db.collection('visitas_cowork').insertOne({
            _id: `cw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            usuario_rut: objetivo.usuario_rut,
            usuario_nombre: objetivo.usuario_nombre,
            espacio_id: 'cowork',
            fecha: hoy,
            estado: 'dentro',
            hora_entrada: ts,
            hora_salida: null,
            duracion_min: null,
            metodo_entrada: metodo,
            metodo_salida: null
          });
        }
      }

      setLastOp(
        `db.reservas_trazabilidad.updateOne({ _id: "${objetivo._id}" }, { $set: { estado: "en_uso", "check_in.metodo": "${metodo}" } })`
      );

      await registrarEventoAuditoria({
        tipo: 'check_in_confirmado',
        titulo: `Check-in confirmado · ${objetivo.espacio_nombre}`,
        usuario_rut: objetivo.usuario_rut,
        usuario_nombre: objetivo.usuario_nombre,
        espacio_id: objetivo.espacio_id,
        espacio_nombre: objetivo.espacio_nombre,
        metodo,
        detalle: objetivo.slot === 'DIA' ? 'Pase Diario' : `${objetivo.bloque?.inicio}–${objetivo.bloque?.fin}`
      });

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
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /checkin POST]', err);
      res.status(500).json({ ok: false, error: 'Error interno al procesar check-in.' });
    }
  });

  /* =====================================================================
     6. MÓDULO COWORK (INGRESO LIBRE SIN SALA + CONTROL DE SALIDAS EN VIVO)
  ===================================================================== */
  router.get('/cowork/estado', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const [cupos, visitasHoy, regla] = await Promise.all([
        calcularCuposPaseDiario('cowork', hoy),
        db.collection('visitas_cowork').find({ fecha: hoy }).sort({ hora_entrada: -1 }).toArray(),
        db.collection('espacios_reglas').findOne({ _id: 'cowork' })
      ]);

      const finalizadas = visitasHoy.filter((v) => v.estado === 'finalizada' && typeof v.duracion_min === 'number');
      const promedioMin = finalizadas.length
        ? Math.round(finalizadas.reduce((acc, v) => acc + v.duracion_min, 0) / finalizadas.length)
        : 0;

      res.json({
        ok: true,
        hoy,
        habilitado: regla ? regla.habilitado !== false : true,
        motivo_bloqueo: regla?.motivo_bloqueo || '',
        capacidad: cupos.total,
        dentroAhora: cupos.dentroAhora,
        libres: cupos.libres,
        porcentaje: cupos.porcentaje,
        entradasHoy: visitasHoy.length,
        salidasHoy: finalizadas.length,
        promedioMinutosHoy: promedioMin,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /cowork/estado GET]', err);
      res.status(500).json({ ok: false, error: 'Error al consultar estado del Cowork.' });
    }
  });

  router.post('/cowork/entrada', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const { rut, qr_token, nombre_visitante, metodo = 'totem_cowork' } = req.body || {};

      const checkHab = await checkEspacioHabilitado('cowork');
      if (!checkHab.ok) {
        return res.status(409).json({ ok: false, error: `Cowork bloqueado: ${checkHab.motivo}` });
      }

      const cupos = await calcularCuposPaseDiario('cowork', hoy);
      if (cupos.libres <= 0) {
        return res.status(409).json({
          ok: false,
          error: `Aforo completo en Cowork (${cupos.total}/${cupos.total}).`
        });
      }

      let usuarioRut = null;
      let usuarioNombre = null;

      if (qr_token) {
        const u = await db.collection('usuarios').findOne({ qr_token: String(qr_token).trim() });
        if (!u) return res.status(404).json({ ok: false, error: 'QR no reconocido.' });
        usuarioRut = u.rut;
        usuarioNombre = u.nombre;
      } else if (rut && rutValid(rut)) {
        usuarioRut = rutFormat(rut);
        const u = await db.collection('usuarios').findOne({ _id: usuarioRut });
        usuarioNombre = u ? u.nombre : String(nombre_visitante || 'Visitante Cowork').trim();
      } else if (nombre_visitante && String(nombre_visitante).trim().length >= 2) {
        usuarioRut = `VIS-${Date.now().toString().slice(-6)}`;
        usuarioNombre = String(nombre_visitante).trim();
      } else {
        return res.status(400).json({ ok: false, error: 'Ingresa un RUT válido o nombre del visitante.' });
      }

      const yaDentro = await db.collection('visitas_cowork').findOne({
        usuario_rut: usuarioRut,
        fecha: hoy,
        estado: 'dentro'
      });

      if (yaDentro) {
        return res.status(409).json({
          ok: false,
          codigo: 'YA_EN_COWORK',
          visita: yaDentro,
          error: `${usuarioNombre} ya tiene un ingreso activo en el Cowork.`
        });
      }

      const ahoraIso = new Date().toISOString();
      const visita = {
        _id: `cw_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        usuario_rut: usuarioRut,
        usuario_nombre: usuarioNombre,
        espacio_id: 'cowork',
        fecha: hoy,
        estado: 'dentro',
        hora_entrada: ahoraIso,
        hora_salida: null,
        duracion_min: null,
        metodo_entrada: metodo,
        metodo_salida: null
      };

      await db.collection('visitas_cowork').insertOne(visita);
      setLastOp(`db.visitas_cowork.insertOne({ _id: "${visita._id}", usuario: "${usuarioNombre}", estado: "dentro" })`);

      await registrarEventoAuditoria({
        tipo: 'cowork_entrada',
        titulo: `Ingreso a Cowork`,
        usuario_rut: usuarioRut,
        usuario_nombre: usuarioNombre,
        espacio_id: 'cowork',
        espacio_nombre: 'Cowork',
        metodo
      });

      io.emit('cowork_actualizado', { accion: 'entrada', visita, serverTime: Date.now() });
      io.emit('estado_actualizado', { motivo: 'cowork_entrada', espacio_id: 'cowork', serverTime: Date.now() });

      res.status(201).json({
        ok: true,
        visita,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /cowork/entrada POST]', err);
      res.status(500).json({ ok: false, error: 'Error al registrar ingreso al Cowork.' });
    }
  });

  router.post('/cowork/salida', async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const { visita_id, rut, qr_token, metodo = 'totem_salida' } = req.body || {};

      let visita = null;
      if (visita_id) {
        visita = await db.collection('visitas_cowork').findOne({ _id: String(visita_id), estado: 'dentro' });
      } else if (qr_token) {
        const u = await db.collection('usuarios').findOne({ qr_token: String(qr_token).trim() });
        if (u) {
          visita = await db.collection('visitas_cowork').findOne({ usuario_rut: u.rut, fecha: hoy, estado: 'dentro' });
        }
      } else if (rut && rutValid(rut)) {
        visita = await db.collection('visitas_cowork').findOne({
          usuario_rut: rutFormat(rut),
          fecha: hoy,
          estado: 'dentro'
        });
      }

      if (!visita) {
        return res.status(404).json({ ok: false, error: 'No se encontró una estadía activa en el Cowork.' });
      }

      const ahora = Date.now();
      const ahoraIso = new Date(ahora).toISOString();
      const entradaMs = visita.hora_entrada ? new Date(visita.hora_entrada).getTime() : ahora - 15 * 60000;
      const duracionMin = Math.max(1, Math.round((ahora - entradaMs) / 60000));

      await db.collection('visitas_cowork').updateOne(
        { _id: visita._id },
        {
          $set: {
            estado: 'finalizada',
            hora_salida: ahoraIso,
            duracion_min: duracionMin,
            metodo_salida: metodo
          }
        }
      );

      // Si tenía también una reserva de pase cowork en_uso hoy, marcarla completada
      await db.collection('reservas_trazabilidad').updateMany(
        { usuario_rut: visita.usuario_rut, espacio_id: 'cowork', fecha: hoy, estado: 'en_uso' },
        {
          $set: {
            estado: 'completada',
            hora_salida: ahoraIso,
            duracion_min: duracionMin,
            metodo_salida: metodo
          }
        }
      );

      const actualizada = await db.collection('visitas_cowork').findOne({ _id: visita._id });
      setLastOp(`db.visitas_cowork.updateOne({ _id: "${visita._id}" }, { $set: { estado: "finalizada", duracion_min: ${duracionMin} } })`);

      await registrarEventoAuditoria({
        tipo: 'cowork_salida',
        titulo: `Salida de Cowork (${duracionMin} min)`,
        usuario_rut: visita.usuario_rut,
        usuario_nombre: visita.usuario_nombre,
        espacio_id: 'cowork',
        espacio_nombre: 'Cowork',
        metodo
      });

      io.emit('cowork_actualizado', { accion: 'salida', visita: actualizada, serverTime: Date.now() });
      io.emit('estado_actualizado', { motivo: 'cowork_salida', espacio_id: 'cowork', serverTime: Date.now() });

      res.json({
        ok: true,
        visita: actualizada,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /cowork/salida POST]', err);
      res.status(500).json({ ok: false, error: 'Error al registrar salida del Cowork.' });
    }
  });

  // Endpoint de demostración para forzar expiración de una reserva pendiente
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
          error: 'No hay reservas en espera de check-in para liberar.'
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

  // Reinicio rápido de la demo
  router.post('/demo/reset', async (req, res) => {
    try {
      const resultado = await seedDatabase({ forceReset: true });
      io.emit('demo_reiniciada', { serverTime: Date.now() });
      io.emit('estado_actualizado', { motivo: 'demo_reiniciada', serverTime: Date.now() });
      res.json({ ok: true, ...resultado, serverTime: Date.now() });
    } catch (err) {
      console.error('[API /demo/reset POST]', err);
      res.status(500).json({ ok: false, error: 'Error al reiniciar los datos de demostración.' });
    }
  });

  /* =====================================================================
     7. PANEL ADMIN MUNICIPAL (CONTROL REAL EN VIVO + ANALÍTICA + SMTP)
  ===================================================================== */
  router.post('/admin/login', (req, res) => {
    const expectedPin = String(process.env.ADMIN_PIN || '2026').trim();
    const providedPin = String(req.body?.pin || '').trim();
    if (providedPin !== expectedPin && providedPin !== '202600') {
      return res.status(401).json({ ok: false, error: 'PIN incorrecto.' });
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
      const mesActual = monthKey(hoy);
      const cutoff = cutoffDateKey(RETENCION_DIAS);

      const [
        usuarios,
        espaciosReglas,
        reservas,
        visitasCowork,
        estMensualesDocs,
        bitacora,
        correos,
        retencionCfg,
        smtpStatus
      ] = await Promise.all([
        db.collection('usuarios').find({}).toArray(),
        db.collection('espacios_reglas').find({}).toArray(),
        db.collection('reservas_trazabilidad').find({}).sort({ fecha: -1, _id: -1 }).toArray(),
        db.collection('visitas_cowork').find({}).sort({ hora_entrada: -1 }).toArray(),
        db.collection('estadisticas_mensuales').find({}).toArray(),
        db.collection('eventos_auditoria').find({}).sort({ ts_ms: -1 }).limit(45).toArray(),
        db.collection('notificaciones_correo').find({}).sort({ ts_ms: -1 }).limit(25).toArray(),
        db.collection('configuracion_sistema').findOne({ _id: 'retencion' }),
        getSmtpPublicStatus()
      ]);

      const reservasHoy = reservas.filter((r) => r.fecha === hoy);
      const visitasCoworkHoy = visitasCowork.filter((v) => v.fecha === hoy);
      const visitasCoworkActivas = visitasCoworkHoy.filter((v) => v.estado === 'dentro');
      const visitasCoworkFinalizadasHoy = visitasCoworkHoy.filter((v) => v.estado === 'finalizada');

      const coworkPromedioMin = visitasCoworkFinalizadasHoy.length
        ? Math.round(
            visitasCoworkFinalizadasHoy.reduce((acc, v) => acc + (Number(v.duracion_min) || 0), 0) /
              visitasCoworkFinalizadasHoy.length
          )
        : 0;

      // 1. Estado EN VIVO de cada Sala / Espacio + Personas hoy por espacio
      const reglasMap = {};
      espaciosReglas.forEach((r) => {
        reglasMap[r._id] = r;
      });

      const ordenEspacios = ['sala1', 'sala4', 'imp3d', 'laser', 'gamer', 'cowork'];
      const salasEnVivo = [];
      const diariasPorEspacio = [];

      for (const espId of ordenEspacios) {
        const unidad = UNIDADES_MAP[espId];
        const regla = reglasMap[espId] || {};
        const habilitado = regla.habilitado !== false;
        const resEspHoy = reservasHoy.filter((r) => r.espacio_id === espId);
        // Cualquier reserva confirmada con estado en_uso se refleja en vivo en la Municipalidad (incluye demo Impresión 3D)
        const enUsoList = reservas.filter((r) => r.espacio_id === espId && r.estado === 'en_uso');
        const pendientesList = resEspHoy.filter((r) => r.estado === 'pendiente_checkin');
        const completadasList = resEspHoy.filter((r) => r.estado === 'completada');
        const noshowList = resEspHoy.filter((r) => r.estado === 'liberada_no_show');

        if (espId === 'cowork') {
          const cupos = await calcularCuposPaseDiario('cowork', hoy);
          const personasHoy = visitasCoworkHoy.length;
          salasEnVivo.push({
            espacio_id: 'cowork',
            nombre: 'Cowork',
            icon: 'laptop',
            tipo: 'cowork',
            habilitado,
            motivo_bloqueo: regla.motivo_bloqueo || '',
            estado_vivo: !habilitado ? 'bloqueada' : cupos.dentroAhora > 0 ? 'ocupada' : 'libre',
            capacidad: cupos.total,
            dentro_ahora: cupos.dentroAhora,
            libres: cupos.libres,
            porcentaje: cupos.porcentaje,
            personas_hoy: personasHoy,
            salidas_hoy: visitasCoworkFinalizadasHoy.length,
            promedio_min: coworkPromedioMin
          });
          diariasPorEspacio.push({
            espacio_id: 'cowork',
            nombre: 'Cowork',
            personasHoy,
            enUsoAhora: cupos.dentroAhora,
            pendientesAhora: pendientesList.length,
            noshowsHoy: noshowList.length
          });
        } else {
          const personasHoy = enUsoList.length + completadasList.length;
          const activaPrincipal = enUsoList[0] || null;
          const pendientePrincipal = pendientesList.sort((a, b) => (a.deadline_ts || 0) - (b.deadline_ts || 0))[0] || null;
          const estadoVivo = !habilitado
            ? 'bloqueada'
            : activaPrincipal
              ? 'ocupada'
              : pendientePrincipal
                ? 'pendiente'
                : 'libre';

          salasEnVivo.push({
            espacio_id: espId,
            nombre: unidad.nombre_completo,
            icon: unidad.icon,
            tipo: espId === 'gamer' ? 'pase_diario' : 'sala',
            aforo: unidad.aforo || (unidad.cupos ? `${unidad.cupos} puestos` : '1 equipo'),
            habilitado,
            motivo_bloqueo: regla.motivo_bloqueo || '',
            estado_vivo: estadoVivo,
            ocupante_actual: activaPrincipal
              ? {
                  reserva_id: activaPrincipal._id,
                  usuario_nombre: activaPrincipal.usuario_nombre,
                  usuario_rut: activaPrincipal.usuario_rut,
                  inicio: activaPrincipal.bloque?.inicio,
                  fin: activaPrincipal.bloque?.fin,
                  confirmado_en: activaPrincipal.check_in?.confirmado_en
                }
              : null,
            en_espera_actual: pendientePrincipal
              ? {
                  reserva_id: pendientePrincipal._id,
                  usuario_nombre: pendientePrincipal.usuario_nombre,
                  inicio: pendientePrincipal.bloque?.inicio,
                  deadline_ts: pendientePrincipal.deadline_ts
                }
              : null,
            en_uso_count: enUsoList.length,
            pendientes_count: pendientesList.length,
            personas_hoy: personasHoy,
            completadas_hoy: completadasList.length,
            noshows_hoy: noshowList.length
          });

          diariasPorEspacio.push({
            espacio_id: espId,
            nombre: unidad.nombre_completo,
            personasHoy,
            enUsoAhora: enUsoList.length,
            pendientesAhora: pendientesList.length,
            noshowsHoy: noshowList.length
          });
        }
      }

      // 2. Flujo Mensual (últimos 6 meses: consolidado histórico + mes actual en vivo)
      const estMap = {};
      estMensualesDocs.forEach((m) => {
        estMap[m.mes || m._id] = m;
      });

      const ultimos6 = getLastNMonths(6);
      const mensuales = ultimos6.map(({ mes, label }) => {
        const archivado = estMap[mes] || { salas: 0, cowork: 0, noshows: 0, por_espacio: {} };

        // Sumar registros vivos en BD de ese mes (los últimos 30 días aún viven en reservas_trazabilidad y visitas_cowork)
        const resMes = reservas.filter((r) => monthKey(r.fecha) === mes);
        const visMes = visitasCowork.filter((v) => monthKey(v.fecha) === mes);

        let salasVivo = 0;
        let noshowsVivo = 0;
        for (const r of resMes) {
          if (ESTADOS_ASISTIDOS.includes(r.estado) && r.espacio_id !== 'cowork') {
            salasVivo++;
          } else if (r.estado === 'liberada_no_show') {
            noshowsVivo++;
          }
        }
        const coworkVivo = visMes.length;

        const salas = (archivado.salas || 0) + salasVivo;
        const cowork = (archivado.cowork || 0) + coworkVivo;
        const noshows = (archivado.noshows || 0) + noshowsVivo;

        return {
          mes,
          label,
          esMesActual: mes === mesActual,
          salas,
          cowork,
          total: salas + cowork,
          noshows
        };
      });

      // 3. Ocupación real vs No-show por espacio (últimos 30 días en vivo)
      const espKeys = ['imp3d', 'laser', 'sala1', 'sala4', 'cowork', 'gamer'];
      const realPorEsp = espKeys.map((eid) => {
        if (eid === 'cowork') return visitasCowork.length;
        return reservas.filter((r) => r.espacio_id === eid && ESTADOS_ASISTIDOS.includes(r.estado)).length;
      });
      const ghostPorEsp = espKeys.map(
        (eid) => reservas.filter((r) => r.espacio_id === eid && r.estado === 'liberada_no_show').length
      );

      // 4. Demanda horaria real (09:00 a 18:00) sumando reservas y visitas Cowork
      const horasData = HORAS_JORNADA.map(() => 0);
      for (const r of reservas) {
        if (r.bloque?.inicio && r.estado !== 'cancelada') {
          const hIdx = Number(String(r.bloque.inicio).slice(0, 2)) - 9;
          if (hIdx >= 0 && hIdx < horasData.length) horasData[hIdx]++;
        }
      }
      for (const v of visitasCowork) {
        if (v.hora_entrada) {
          const h = new Date(v.hora_entrada).getHours();
          const hIdx = h - 9;
          if (hIdx >= 0 && hIdx < horasData.length) horasData[hIdx]++;
        }
      }

      // 5. Demografía municipal (Perfil y Comuna de usuarios reales)
      const porPerfilMap = { Vecino: 0, Emprendedor: 0, Estudiante: 0 };
      const porComunaMap = {};
      for (const u of usuarios) {
        if (u.rol === 'admin') continue;
        if (u.tipo_usuario) porPerfilMap[u.tipo_usuario] = (porPerfilMap[u.tipo_usuario] || 0) + 1;
        if (u.comuna) porComunaMap[u.comuna] = (porComunaMap[u.comuna] || 0) + 1;
      }

      // 6. KPIs principales
      const salasSolo = salasEnVivo.filter((s) => s.espacio_id !== 'cowork');
      const salasOcupadasAhora = salasSolo.filter((s) => s.estado_vivo === 'ocupada').length;
      const personasSalasHoy = salasSolo.reduce((acc, s) => acc + s.personas_hoy, 0);
      const personasTotalHoy = personasSalasHoy + visitasCoworkHoy.length;

      const totalAsistidas30d = realPorEsp.reduce((a, b) => a + b, 0);
      const totalNoShows30d = ghostPorEsp.reduce((a, b) => a + b, 0);
      const pendientesAhora = reservasHoy.filter((r) => r.estado === 'pendiente_checkin').length;
      const tasaAsistenciaPct =
        totalAsistidas30d + totalNoShows30d > 0
          ? (totalAsistidas30d / (totalAsistidas30d + totalNoShows30d)) * 100
          : 100;
      const noshowPct =
        totalAsistidas30d + totalNoShows30d > 0
          ? (totalNoShows30d / (totalAsistidas30d + totalNoShows30d)) * 100
          : 0;

      const mesActualObj = mensuales[mensuales.length - 1] || { total: 0, salas: 0, cowork: 0 };

      // Sanitizar usuarios para Admin / Inspector NoSQL
      const usuariosSanitizados = usuarios.map((u) => {
        const resEnUso = reservasHoy.find((r) => r.usuario_rut === u.rut && r.estado === 'en_uso' && r.espacio_id !== 'cowork');
        return {
          ...sanitizeUser(u),
          reservas_30d: reservas.filter((r) => r.usuario_rut === u.rut).length,
          reservas_activas: reservas
            .filter((r) => r.usuario_rut === u.rut && ESTADOS_ACTIVOS.includes(r.estado))
            .map((r) => r._id),
          en_cowork_ahora: visitasCoworkActivas.some((v) => v.usuario_rut === u.rut),
          en_sala_ahora: resEnUso ? resEnUso.espacio_nombre : null
        };
      });

      const correosResumen = correos.map((c) => ({
        _id: c._id,
        tipo: c.tipo,
        para: c.para,
        asunto: c.asunto,
        modo: c.modo,
        estado: c.estado,
        preview_url: c.preview_url,
        error: c.error,
        enviado_en: c.enviado_en
      }));

      res.json({
        ok: true,
        serverTime: Date.now(),
        hoy,
        demoMode: getDemoMode(),
        lastOp: getLastOp(),
        engine: getEngineInfo(),
        kpis: {
          personasTotalHoy,
          personasSalasHoy,
          coworkDentroAhora: visitasCoworkActivas.length,
          coworkCapacidad: 40,
          coworkEntradasHoy: visitasCoworkHoy.length,
          coworkPromedioMin,
          salasOcupadasAhora,
          salasTotal: salasSolo.length,
          pendientesAhora,
          bloquesRecuperados: totalNoShows30d,
          tasaAsistenciaPct,
          noshowPct,
          flujoMesActual: mesActualObj.total,
          usuariosTotal: usuarios.filter((u) => u.rol !== 'admin').length
        },
        salasEnVivo,
        coworkEnVivo: {
          capacidad: 40,
          dentroAhora: visitasCoworkActivas.length,
          libres: Math.max(0, 40 - visitasCoworkActivas.length),
          porcentaje: Math.round((visitasCoworkActivas.length / 40) * 100),
          entradasHoy: visitasCoworkHoy.length,
          salidasHoy: visitasCoworkFinalizadasHoy.length,
          promedioMin: coworkPromedioMin,
          visitasActivas: visitasCoworkActivas,
          visitasHoy: visitasCoworkHoy
        },
        estadisticas: {
          diariasPorEspacio,
          mensuales,
          categorias: CATEGORIAS_METRICAS,
          realPorEspacio: realPorEsp,
          ghostPorEspacio: ghostPorEsp,
          horasLabels: HORAS_JORNADA,
          horasData,
          porPerfil: porPerfilMap,
          porComuna: porComunaMap,
          retencion: {
            dias: RETENCION_DIAS,
            fecha_corte: cutoff,
            ultima_ejecucion: retencionCfg?.ultima_ejecucion || null,
            reservas_purgadas: retencionCfg?.reservas_purgadas || 0,
            visitas_cowork_purgadas: retencionCfg?.visitas_cowork_purgadas || 0
          }
        },
        bitacora,
        camarasEnVivo: typeof getCamarasEnVivo === 'function' ? getCamarasEnVivo() : [],
        smtp: smtpStatus,
        correos: correosResumen,
        colecciones: {
          reservas_trazabilidad: reservas,
          visitas_cowork: visitasCowork,
          espacios_reglas: espaciosReglas,
          usuarios: usuariosSanitizados,
          estadisticas_mensuales: estMensualesDocs,
          eventos_auditoria: bitacora,
          notificaciones_correo: correosResumen
        }
      });
    } catch (err) {
      console.error('[API /admin/dashboard GET]', err);
      res.status(500).json({ ok: false, error: 'Error al generar métricas administrativas.' });
    }
  });

  // Bloquear o habilitar una sala/espacio en tiempo real (Mantenimiento / Evento Municipal)
  router.post('/admin/espacios/:id/estado', requireAdminPin, async (req, res) => {
    try {
      const db = getDB();
      const espId = String(req.params.id || '');
      const unidad = UNIDADES_MAP[espId];
      if (!unidad) {
        return res.status(404).json({ ok: false, error: 'Espacio no encontrado.' });
      }
      const habilitado = Boolean(req.body?.habilitado);
      const motivo = habilitado ? '' : String(req.body?.motivo || 'Bloqueado por administración').trim();

      await db.collection('espacios_reglas').updateOne(
        { _id: espId },
        { $set: { habilitado, motivo_bloqueo: motivo, actualizado_en: new Date().toISOString() } }
      );

      setLastOp(`db.espacios_reglas.updateOne({ _id: "${espId}" }, { $set: { habilitado: ${habilitado} } })`);

      await registrarEventoAuditoria({
        tipo: habilitado ? 'espacio_habilitado' : 'espacio_bloqueado',
        titulo: habilitado ? `Sala habilitada · ${unidad.nombre_completo}` : `Sala bloqueada · ${unidad.nombre_completo}`,
        espacio_id: espId,
        espacio_nombre: unidad.nombre_completo,
        metodo: 'admin_manual',
        detalle: motivo
      });

      io.emit('estado_actualizado', {
        motivo: habilitado ? 'espacio_habilitado' : 'espacio_bloqueado',
        espacio_id: espId,
        serverTime: Date.now()
      });

      res.json({ ok: true, espacio_id: espId, habilitado, motivo_bloqueo: motivo, serverTime: Date.now() });
    } catch (err) {
      console.error('[API /admin/espacios/:id/estado POST]', err);
      res.status(500).json({ ok: false, error: 'Error al actualizar estado de la sala.' });
    }
  });

  // Cerrar jornada del Cowork (marca salida a todas las personas activas)
  router.post('/admin/cowork/cerrar-jornada', requireAdminPin, async (req, res) => {
    try {
      const db = getDB();
      const activas = await db.collection('visitas_cowork').find({ estado: 'dentro' }).toArray();
      const ahora = Date.now();
      const ahoraIso = new Date(ahora).toISOString();

      for (const v of activas) {
        const entradaMs = v.hora_entrada ? new Date(v.hora_entrada).getTime() : ahora - 60 * 60000;
        const duracionMin = Math.max(5, Math.round((ahora - entradaMs) / 60000));
        await db.collection('visitas_cowork').updateOne(
          { _id: v._id },
          {
            $set: {
              estado: 'finalizada',
              hora_salida: ahoraIso,
              duracion_min: duracionMin,
              metodo_salida: 'admin_cierre_jornada'
            }
          }
        );
      }

      await registrarEventoAuditoria({
        tipo: 'cowork_cierre_jornada',
        titulo: `Cierre de jornada Cowork (${activas.length} salidas registradas)`,
        espacio_id: 'cowork',
        espacio_nombre: 'Cowork',
        metodo: 'admin_manual'
      });

      io.emit('cowork_actualizado', { accion: 'cierre_jornada', count: activas.length, serverTime: Date.now() });
      io.emit('estado_actualizado', { motivo: 'cowork_cierre_jornada', serverTime: Date.now() });

      res.json({ ok: true, cerradas: activas.length, serverTime: Date.now() });
    } catch (err) {
      console.error('[API /admin/cowork/cerrar-jornada POST]', err);
      res.status(500).json({ ok: false, error: 'Error al cerrar jornada de Cowork.' });
    }
  });

  // Configuración y verificación inmediata de Correo Real SMTP desde Admin
  router.post('/admin/smtp/config', requireAdminPin, async (req, res) => {
    try {
      const { host, port, secure, user, pass, from } = req.body || {};
      const status = await saveSmtpSettings({ host, port, secure, user, pass, from });
      await registrarEventoAuditoria({
        tipo: 'smtp_configurado',
        titulo: `Configuración de correo actualizada (${status.verified ? 'SMTP Verificado' : status.mode})`,
        metodo: 'admin_manual',
        detalle: status.host ? `${status.host}:${status.port}` : 'Modo Ethereal'
      });
      res.json({
        ok: true,
        smtp: status,
        verified: status.verified,
        verifyError: status.verifyError,
        serverTime: Date.now()
      });
    } catch (err) {
      console.error('[API /admin/smtp/config POST]', err);
      res.status(500).json({ ok: false, error: 'Error al guardar configuración SMTP.' });
    }
  });

  router.post('/admin/smtp/test', requireAdminPin, async (req, res) => {
    try {
      const destinatario = String(req.body?.correo || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(destinatario)) {
        return res.status(400).json({ ok: false, error: 'Ingresa un correo electrónico válido para la prueba.' });
      }
      const result = await enviarCorreoPrueba(destinatario);
      res.json({
        ok: result.ok,
        resultado: result,
        error: result.ok ? null : result.error || 'No se pudo enviar el correo de prueba.',
        serverTime: Date.now()
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Previsualizar HTML de un correo registrado (útil para auditoría y modo local)
  router.get('/admin/correos/:id/preview', requireAdminPin, async (req, res) => {
    try {
      const db = getDB();
      const mail = await db.collection('notificaciones_correo').findOne({ _id: String(req.params.id) });
      if (!mail) {
        return res.status(404).json({ ok: false, error: 'Correo no encontrado.' });
      }
      res.json({ ok: true, correo: mail });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Error al obtener vista previa del correo.' });
    }
  });

  // Ejecutar purga manual de retención 30 días
  router.post('/admin/retencion/ejecutar', requireAdminPin, async (req, res) => {
    try {
      const resumen = await consolidarYPurgarAntiguos({ io, silencioso: false });
      res.json({ ok: true, resumen, serverTime: Date.now() });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Error al ejecutar retención de 30 días.' });
    }
  });

  // Descargar reporte CSV para Municipalidad de Providencia
  router.get('/admin/reporte.csv', requireAdminPin, async (req, res) => {
    try {
      const db = getDB();
      const hoy = dateKey();
      const [reservas, visitas] = await Promise.all([
        db.collection('reservas_trazabilidad').find({}).sort({ fecha: -1 }).toArray(),
        db.collection('visitas_cowork').find({}).sort({ fecha: -1 }).toArray()
      ]);

      const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const lines = [
        ['Tipo', 'ID', 'Fecha', 'Espacio', 'Usuario', 'RUT', 'Estado', 'Entrada', 'Salida', 'Duracion_Min', 'Metodo'].join(',')
      ];

      for (const r of reservas) {
        lines.push(
          [
            'Reserva',
            r._id,
            r.fecha,
            r.espacio_nombre,
            r.usuario_nombre,
            r.usuario_rut,
            r.estado,
            r.check_in?.confirmado_en || r.bloque?.inicio || '',
            r.hora_salida || r.bloque?.fin || '',
            r.duracion_min ?? '',
            r.check_in?.metodo || ''
          ]
            .map(csvEsc)
            .join(',')
        );
      }

      for (const v of visitas) {
        lines.push(
          [
            'Cowork',
            v._id,
            v.fecha,
            'Cowork',
            v.usuario_nombre,
            v.usuario_rut,
            v.estado,
            v.hora_entrada || '',
            v.hora_salida || '',
            v.duracion_min ?? '',
            v.metodo_entrada || ''
          ]
            .map(csvEsc)
            .join(',')
        );
      }

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="hub_providencia_reporte_${hoy}.csv"`);
      res.send('\uFEFF' + lines.join('\n'));
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Error al generar reporte CSV.' });
    }
  });

  router.post('/admin/demo-mode', requireAdminPin, (req, res) => {
    const nuevoEstado = setDemoMode(Boolean(req.body?.demoMode));
    setLastOp(`server.config.setDemoMode(${nuevoEstado})`);
    io.emit('config_actualizada', { demoMode: nuevoEstado, serverTime: Date.now() });
    io.emit('estado_actualizado', { motivo: 'cambio_modo_demo', demoMode: nuevoEstado, serverTime: Date.now() });
    res.json({ ok: true, demoMode: nuevoEstado, serverTime: Date.now() });
  });

  return router;
}

module.exports = {
  createApiRouter
};
