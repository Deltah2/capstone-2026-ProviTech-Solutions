/**
 * Servicio Profesional de Correo Electrónico (Nodemailer SMTP Real + Fallback Ethereal)
 * - Soporta configuración SMTP vía .env o directamente desde Panel Admin -> Sistema
 * - Envía correos HTML institucionales de Municipalidad de Providencia · Hub Providencia:
 *   1) Bienvenida y Credencial QR adjunta al crear cuenta
 *   2) Código OTP de 6 dígitos para recuperar contraseña (validez 10 min)
 *   3) Confirmación de cambio de contraseña
 *   4) Confirmación de reserva
 *   5) Correo de prueba desde Admin
 * - Registra auditoría de cada envío en la colección `notificaciones_correo`
 */

const nodemailer = require('nodemailer');
const { getDB } = require('../config/db');
const { rutMask } = require('../utils/rut');

let etherealCache = null;

async function getStoredSmtpConfig() {
  try {
    const db = getDB();
    const cfg = await db.collection('configuracion_sistema').findOne({ _id: 'smtp' });
    return cfg || null;
  } catch {
    return null;
  }
}

async function resolveSmtpSettings() {
  const stored = await getStoredSmtpConfig();

  const host = String(stored?.host || process.env.SMTP_HOST || '').trim();
  const port = Number(stored?.port || process.env.SMTP_PORT || 465);
  const secureRaw = stored?.secure !== undefined ? stored.secure : process.env.SMTP_SECURE;
  const secure =
    secureRaw !== undefined && secureRaw !== ''
      ? String(secureRaw).toLowerCase() === 'true' || secureRaw === true
      : port === 465;
  const user = String(stored?.user || process.env.SMTP_USER || '').trim();
  const pass = String(stored?.pass || process.env.SMTP_PASS || '').trim();
  const from = String(
    stored?.from || process.env.SMTP_FROM || (user ? `Hub Providencia <${user}>` : 'Hub Providencia <no-reply@hubprovidencia.cl>')
  ).trim();

  const configured = Boolean(host && user && pass);
  return { configured, host, port, secure, user, pass, from };
}

async function getSmtpPublicStatus() {
  const cfg = await resolveSmtpSettings();
  return {
    configured: cfg.configured,
    mode: cfg.configured ? 'smtp_real' : 'ethereal_prueba',
    host: cfg.host || '',
    port: cfg.port || 465,
    secure: cfg.secure,
    user: cfg.user || '',
    from: cfg.from || 'Hub Providencia <no-reply@hubprovidencia.cl>'
  };
}

async function saveSmtpSettings({ host, port, secure, user, pass, from }) {
  const db = getDB();
  const existing = await getStoredSmtpConfig();
  const cleanUser = String(user || '').trim();
  let cleanHost = String(host || '').trim();
  let cleanPort = Number(port || 0);
  let cleanSecure = secure;

  // Autodetectar servidor SMTP si el usuario solo ingresó su correo (Gmail / Outlook / Hotmail)
  if (!cleanHost && cleanUser.includes('@')) {
    const dom = cleanUser.split('@')[1].toLowerCase();
    if (dom === 'gmail.com') {
      cleanHost = 'smtp.gmail.com';
      cleanPort = cleanPort || 465;
      cleanSecure = true;
    } else if (dom === 'hotmail.com' || dom === 'outlook.com' || dom === 'live.com') {
      cleanHost = 'smtp-mail.outlook.com';
      cleanPort = cleanPort || 587;
      cleanSecure = false;
    }
  }

  cleanPort = cleanPort || 465;
  cleanSecure = cleanSecure !== undefined ? Boolean(cleanSecure) : cleanPort === 465;

  const doc = {
    _id: 'smtp',
    host: cleanHost,
    port: cleanPort,
    secure: cleanSecure,
    user: cleanUser,
    // Si dejan contraseña en blanco al editar otros campos, conservar la existente
    pass: pass !== undefined && String(pass).trim() !== '' ? String(pass).trim() : existing?.pass || '',
    from: String(from || '').trim(),
    actualizado_en: new Date().toISOString()
  };
  await db.collection('configuracion_sistema').replaceOne({ _id: 'smtp' }, doc, { upsert: true });

  const status = await getSmtpPublicStatus();
  let verified = false;
  let verifyError = null;

  if (status.configured) {
    try {
      const transporter = nodemailer.createTransport({
        host: doc.host,
        port: doc.port,
        secure: doc.secure,
        auth: { user: doc.user, pass: doc.pass },
        connectionTimeout: 8000,
        greetingTimeout: 8000
      });
      await transporter.verify();
      verified = true;
    } catch (err) {
      verified = false;
      verifyError = err.message;
      if (/535|Username and Password not accepted|Invalid login/i.test(verifyError)) {
        verifyError =
          'Autenticación rechazada por el servidor de correo. En Gmail debes usar una "Contraseña de aplicación" de 16 caracteres (no tu clave normal).';
      }
    }
  }

  return { ...status, verified, verifyError };
}

async function getTransporter() {
  const cfg = await resolveSmtpSettings();

  if (cfg.configured) {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.user,
        pass: cfg.pass
      },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000
    });
    return { transporter, mode: 'smtp_real', from: cfg.from };
  }

  // Fallback real SMTP de pruebas (Ethereal) cuando aún no se configuran credenciales de producción
  if (!etherealCache) {
    try {
      const testAccount = await nodemailer.createTestAccount();
      etherealCache = {
        user: testAccount.user,
        pass: testAccount.pass,
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure
      };
      console.log(`✉️  [Email] SMTP sin credenciales en .env; usando buzón SMTP Ethereal de pruebas (${testAccount.user}).`);
    } catch (err) {
      console.warn('[Email] No se pudo crear cuenta Ethereal (sin conexión):', err.message);
      return { transporter: null, mode: 'registro_local', from: cfg.from };
    }
  }

  const transporter = nodemailer.createTransport({
    host: etherealCache.host,
    port: etherealCache.port,
    secure: etherealCache.secure,
    auth: {
      user: etherealCache.user,
      pass: etherealCache.pass
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000
  });

  return { transporter, mode: 'ethereal_prueba', from: cfg.from };
}

function wrapEmailLayout({ titulo, subtitulo, contenidoHtml }) {
  return `<!DOCTYPE html>
<html lang="es-CL">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border-radius:20px;overflow:hidden;border:1px solid #E2E8F0;box-shadow:0 8px 30px rgba(10,31,68,0.08);">
          <tr>
            <td style="background:#339AB9;padding:24px 28px;color:#FFFFFF;">
              <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:#E6F4F8;font-weight:700;">Municipalidad de Providencia · Vida Buena</div>
              <div style="font-size:23px;font-weight:900;margin-top:4px;letter-spacing:0.02em;">HUB PROVIDENCIA</div>
              <div style="font-size:14px;color:#F0F9FC;margin-top:6px;">${subtitulo || ''}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 14px 0;font-size:20px;font-weight:800;color:#1E252B;">${titulo}</h1>
              ${contenidoHtml}
            </td>
          </tr>
          <tr>
            <td style="background:#1E252B;padding:16px 28px;font-size:12px;color:#CBD5E1;">
              Hub Providencia · Municipalidad de Providencia · Proyecto en colaboración con <strong style="color:#FFFFFF;">Universidad Mayor</strong>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function logEmailNotification({ tipo, to, subject, mode, status, messageId, previewUrl, errorMsg, html }) {
  try {
    const db = getDB();
    const doc = {
      _id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tipo,
      para: to,
      asunto: subject,
      modo: mode,
      estado: status,
      message_id: messageId || null,
      preview_url: previewUrl || null,
      error: errorMsg || null,
      html_preview: html ? html.slice(0, 12000) : '',
      enviado_en: new Date().toISOString(),
      ts_ms: Date.now()
    };
    await db.collection('notificaciones_correo').insertOne(doc);

    // Mantener últimos 100 correos en historial
    const all = await db.collection('notificaciones_correo').find({}).sort({ ts_ms: -1 }).toArray();
    if (all.length > 100) {
      const oldIds = all.slice(100).map((x) => x._id);
      await db.collection('notificaciones_correo').deleteMany({ _id: { $in: oldIds } });
    }
    return doc;
  } catch (err) {
    console.warn('[Email] No se pudo registrar log de correo:', err.message);
    return null;
  }
}

async function dispatchEmail({ tipo, to, subject, text, html, attachments = [] }) {
  const { transporter, mode, from } = await getTransporter();

  if (!transporter) {
    const logged = await logEmailNotification({
      tipo,
      to,
      subject,
      mode: 'registro_local',
      status: 'registrado_local',
      html
    });
    return {
      ok: true,
      delivered: false,
      mode: 'registro_local',
      mailId: logged?._id || null,
      previewUrl: null
    };
  }

  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject,
      text,
      html,
      attachments
    });

    const previewUrl = mode === 'ethereal_prueba' ? nodemailer.getTestMessageUrl(info) || null : null;
    const logged = await logEmailNotification({
      tipo,
      to,
      subject,
      mode,
      status: 'enviado',
      messageId: info.messageId,
      previewUrl,
      html
    });

    if (previewUrl) {
      console.log(`✉️  [Email Ethereal] ${tipo} -> ${to} | Vista previa: ${previewUrl}`);
    } else {
      console.log(`✉️  [Email SMTP] ${tipo} -> ${to} | MessageID: ${info.messageId}`);
    }

    return {
      ok: true,
      delivered: mode === 'smtp_real',
      mode,
      messageId: info.messageId,
      mailId: logged?._id || null,
      previewUrl
    };
  } catch (err) {
    console.error(`❌ [Email] Error enviando ${tipo} a ${to}:`, err.message);
    const logged = await logEmailNotification({
      tipo,
      to,
      subject,
      mode,
      status: 'error',
      errorMsg: err.message,
      html
    });
    return {
      ok: false,
      delivered: false,
      mode,
      mailId: logged?._id || null,
      error: err.message,
      previewUrl: null
    };
  }
}

async function enviarCorreoBienvenida(usuario, qrDataUrl) {
  const attachments = [];
  let qrBlock = '';

  if (qrDataUrl && qrDataUrl.startsWith('data:image/png;base64,')) {
    const base64Data = qrDataUrl.replace(/^data:image\/png;base64,/, '');
    attachments.push({
      filename: 'credencial-qr-hub-providencia.png',
      content: Buffer.from(base64Data, 'base64'),
      cid: 'credencial_qr_hub'
    });
    qrBlock = `
      <div style="margin:22px 0;padding:20px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:16px;text-align:center;">
        <div style="font-size:13px;font-weight:700;color:#0A1F44;margin-bottom:10px;">Tu Código QR de Acceso Rápido</div>
        <img src="cid:credencial_qr_hub" alt="Credencial QR Hub Providencia" width="180" height="180" style="display:block;margin:0 auto;border-radius:12px;border:4px solid #FFFFFF;box-shadow:0 4px 12px rgba(10,31,68,0.08);" />
        <div style="font-size:12px;color:#475569;margin-top:10px;">Muestra este código en la <strong>Cámara QR</strong> del Tótem al llegar al Hub.</div>
      </div>`;
  }

  const html = wrapEmailLayout({
    titulo: `¡Bienvenido/a, ${usuario.nombre}!`,
    subtitulo: 'Tu Identidad Única fue creada correctamente',
    contenidoHtml: `
      <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">
        Tu cuenta en <strong>Hub Providencia</strong> ya está activa. Ahora puedes reservar salas, laboratorios y registrar tu ingreso al Cowork desde el portal web o en el tótem presencial.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border-radius:12px;padding:14px 16px;font-size:14px;color:#334155;border:1px solid #E2E8F0;">
        <tr><td style="padding:4px 0;color:#64748B;">RUT</td><td style="padding:4px 0;font-weight:700;text-align:right;">${rutMask(usuario.rut)}</td></tr>
        <tr><td style="padding:4px 0;color:#64748B;">Perfil</td><td style="padding:4px 0;font-weight:700;text-align:right;">${usuario.tipo_usuario}</td></tr>
        <tr><td style="padding:4px 0;color:#64748B;">Comuna</td><td style="padding:4px 0;font-weight:700;text-align:right;">${usuario.comuna}</td></tr>
      </table>
      ${qrBlock}
      <p style="margin:16px 0 0 0;font-size:13px;color:#64748B;">
        También puedes ingresar en cualquier momento con tu <strong>RUT y contraseña</strong>.
      </p>`
  });

  return dispatchEmail({
    tipo: 'bienvenida_cuenta',
    to: usuario.correo,
    subject: '¡Tu cuenta en Hub Providencia está lista! + Credencial QR',
    text: `¡Bienvenido/a ${usuario.nombre}! Tu cuenta en Hub Providencia (${rutMask(usuario.rut)}) fue creada correctamente. Ya puedes ingresar con tu RUT y contraseña o escanear tu código QR en el tótem.`,
    html,
    attachments
  });
}

async function enviarCodigoRecuperacion(usuario, codigo6, expiraMin = 10) {
  const html = wrapEmailLayout({
    titulo: 'Código de recuperación de clave',
    subtitulo: 'Restablecimiento seguro de contraseña',
    contenidoHtml: `
      <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">
        Hola <strong>${usuario.nombre}</strong>, recibimos una solicitud para restablecer tu contraseña en <strong>Hub Providencia</strong>.
      </p>
      <div style="margin:22px 0;padding:22px;background:#0A1F44;border-radius:16px;text-align:center;">
        <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.14em;color:#5FD6E3;font-weight:700;">Tu código de verificación</div>
        <div style="font-size:38px;font-weight:900;letter-spacing:0.28em;color:#FFFFFF;margin-top:8px;font-family:'JetBrains Mono',monospace;">${codigo6}</div>
        <div style="font-size:12px;color:#CBD5E1;margin-top:8px;">Válido por ${expiraMin} minutos · Uso único</div>
      </div>
      <p style="margin:0;font-size:13px;color:#64748B;line-height:1.5;">
        Ingresa este código en el portal web o en el tótem para crear tu nueva contraseña. Nunca compartas este código con terceros.
      </p>`
  });

  return dispatchEmail({
    tipo: 'recuperacion_clave',
    to: usuario.correo,
    subject: `Código ${codigo6} · Recupera tu clave de Hub Providencia`,
    text: `Hola ${usuario.nombre}, tu código para restablecer la contraseña de Hub Providencia es: ${codigo6}. Tiene una validez de ${expiraMin} minutos.`,
    html
  });
}

async function enviarConfirmacionCambioClave(usuario) {
  const html = wrapEmailLayout({
    titulo: 'Contraseña actualizada correctamente',
    subtitulo: 'Aviso de seguridad de tu cuenta',
    contenidoHtml: `
      <p style="margin:0 0 12px 0;font-size:15px;line-height:1.6;color:#334155;">
        Hola <strong>${usuario.nombre}</strong>, te confirmamos que la contraseña de tu cuenta en <strong>Hub Providencia</strong> fue actualizada con éxito.
      </p>
      <p style="margin:0;font-size:13px;color:#64748B;">
        Si no realizaste este cambio, acércate a recepción de Hub Providencia o solicita un nuevo código de recuperación de inmediato.
      </p>`
  });

  return dispatchEmail({
    tipo: 'clave_actualizada',
    to: usuario.correo,
    subject: 'Tu contraseña de Hub Providencia fue actualizada',
    text: `Hola ${usuario.nombre}, te confirmamos que tu contraseña de Hub Providencia fue actualizada correctamente.`,
    html
  });
}

async function enviarConfirmacionReserva(usuario, reserva) {
  const horario = reserva.slot === 'DIA' ? 'Pase Diario (09:00 – 18:00)' : `${reserva.bloque?.inicio} – ${reserva.bloque?.fin}`;
  const html = wrapEmailLayout({
    titulo: 'Reserva confirmada',
    subtitulo: `${reserva.espacio_nombre} · ${reserva.fecha}`,
    contenidoHtml: `
      <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#334155;">
        Hola <strong>${usuario.nombre}</strong>, registramos tu reserva en <strong>Hub Providencia</strong>:
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#F8FAFC;border-radius:12px;padding:14px 16px;font-size:14px;color:#334155;border:1px solid #E2E8F0;">
        <tr><td style="padding:5px 0;color:#64748B;">Espacio</td><td style="padding:5px 0;font-weight:700;text-align:right;">${reserva.espacio_nombre}</td></tr>
        <tr><td style="padding:5px 0;color:#64748B;">Fecha</td><td style="padding:5px 0;font-weight:700;text-align:right;">${reserva.fecha}</td></tr>
        <tr><td style="padding:5px 0;color:#64748B;">Horario</td><td style="padding:5px 0;font-weight:700;text-align:right;">${horario}</td></tr>
        <tr><td style="padding:5px 0;color:#64748B;">Estado</td><td style="padding:5px 0;font-weight:700;text-align:right;">${reserva.estado === 'en_uso' ? 'Check-in confirmado' : 'Pendiente Check-in (15 min tolerancia)'}</td></tr>
      </table>
      <p style="margin:14px 0 0 0;font-size:13px;color:#64748B;">
        Recuerda validar tu llegada en el Tótem escaneando tu QR o ingresando tu RUT y contraseña dentro de los 15 minutos de tolerancia.
      </p>`
  });

  return dispatchEmail({
    tipo: 'reserva_confirmada',
    to: usuario.correo,
    subject: `Reserva ${reserva.espacio_nombre} (${reserva.fecha}) · Hub Providencia`,
    text: `Reserva confirmada: ${reserva.espacio_nombre} el ${reserva.fecha} (${horario}). Recuerda confirmar tu llegada en el tótem.`,
    html
  });
}

async function enviarCorreoPrueba(destinatario) {
  const html = wrapEmailLayout({
    titulo: 'Prueba de correo exitosa',
    subtitulo: 'Verificación de servidor SMTP',
    contenidoHtml: `
      <p style="margin:0;font-size:15px;line-height:1.6;color:#334155;">
        ¡Todo funciona correctamente! El servidor de correos de <strong>Hub Providencia</strong> está configurado y enviando notificaciones reales.
      </p>`
  });

  return dispatchEmail({
    tipo: 'prueba_smtp',
    to: destinatario,
    subject: 'Correo de prueba · Hub Providencia SMTP OK',
    text: 'El sistema de correos de Hub Providencia está funcionando correctamente.',
    html
  });
}

module.exports = {
  getSmtpPublicStatus,
  saveSmtpSettings,
  enviarCorreoBienvenida,
  enviarCodigoRecuperacion,
  enviarConfirmacionCambioClave,
  enviarConfirmacionReserva,
  enviarCorreoPrueba
};
