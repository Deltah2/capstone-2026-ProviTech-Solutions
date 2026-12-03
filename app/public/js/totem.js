/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador del Tótem iPad (/totem)
   - Solo 2 accesos en pantalla inicial: RUT y Clave (6 dígitos) | Cámara QR
   - Sin Crear Cuenta, sin Reservar y sin Mi QR (todo eso vive en el Portal Web móvil)
   - Teclado numérico propio 100% táctil (NUNCA levanta el teclado nativo del iPad)
   - Cronómetro de autodeslogueo: 60 segundos (1 minuto)
   - Check-in 15 min prominente + Liberar Reserva + Zona Cowork Libre + Historial 30d
===================================================================== */

const INACTIVIDAD_MAX_SEG = 60; // 1 minuto exacto

const TotemState = {
  vista: 'inicio', // 'inicio' | 'rut' | 'qr' | 'personal'
  campoActivo: 'rut', // 'rut' | 'pass'
  rutCleanVal: '',
  pinVal: '',
  verPin: false,
  sessionToken: null,
  usuario: null,
  reservasHoy: [],
  reservasFuturas: [],
  historial30d: [],
  visitaCoworkActiva: null,
  coworkCupos: { total: 40, dentroAhora: 0, libres: 40, porcentaje: 0 },
  feedback: null,
  inactividadRestante: 0,
  qrScanner: null,
  camaraActiva: false,
  facingMode: 'environment',
  procesandoQr: false,
  recIdentificador: ''
};

function registrarActividadTotem(activar = true) {
  if (activar && TotemState.vista !== 'inicio') {
    TotemState.inactividadRestante = INACTIVIDAD_MAX_SEG;
  } else if (TotemState.vista === 'inicio') {
    TotemState.inactividadRestante = 0;
  }
  actualizarBadgeInactividad();
}

function actualizarBadgeInactividad() {
  const badge = $('inactivityBadge');
  const secEl = $('inactivitySec');
  if (!badge || !secEl) return;
  if (TotemState.inactividadRestante > 0 && TotemState.vista !== 'inicio') {
    badge.classList.remove('hidden');
    badge.classList.add('inline-flex');
    secEl.textContent = String(TotemState.inactividadRestante);
  } else {
    badge.classList.add('hidden');
    badge.classList.remove('inline-flex');
  }
}

function abrirVistaTotem(vista) {
  TotemState.vista = vista;
  const vistas = {
    inicio: 'vistaInicio',
    rut: 'vistaRut',
    qr: 'vistaQr',
    personal: 'vistaPersonal'
  };

  Object.entries(vistas).forEach(([key, elId]) => {
    $(elId)?.classList.toggle('hidden', key !== vista);
  });

  const btnSalir = $('btnTotemSalirHeader');
  if (btnSalir) {
    const showSalir = vista === 'personal';
    btnSalir.classList.toggle('hidden', !showSalir);
    btnSalir.classList.toggle('inline-flex', showSalir);
  }

  if (vista !== 'qr') {
    detenerCamaraQr();
  }

  if (vista === 'inicio') {
    TotemState.inactividadRestante = 0;
    actualizarBadgeInactividad();
  } else {
    registrarActividadTotem(true);
  }

  if (vista === 'rut') {
    TotemState.campoActivo = 'rut';
    TotemState.rutCleanVal = '';
    TotemState.pinVal = '';
    TotemState.verPin = false;
    if ($('totemRutAlert')) $('totemRutAlert').innerHTML = '';
    renderCamposTecladoPropio();
  } else if (vista === 'qr') {
    iniciarCamaraQr();
  }

  if (window.lucide) window.lucide.createIcons();
}

function irPantallaInicioTotem() {
  if (TotemState.vista === 'personal') {
    cerrarSesionTotem();
    return;
  }
  TotemState.rutCleanVal = '';
  TotemState.pinVal = '';
  if ($('totemRutAlert')) $('totemRutAlert').innerHTML = '';
  abrirVistaTotem('inicio');
}

function cerrarSesionTotem() {
  detenerCamaraQr();
  TotemState.sessionToken = null;
  TotemState.usuario = null;
  TotemState.reservasHoy = [];
  TotemState.reservasFuturas = [];
  TotemState.historial30d = [];
  TotemState.visitaCoworkActiva = null;
  TotemState.feedback = null;
  TotemState.rutCleanVal = '';
  TotemState.pinVal = '';
  setStoredRut('');
  abrirVistaTotem('inicio');
}

/* ---- QR del Portal Web (para crear cuenta o reservar desde celular) ---- */
async function abrirModalQrPortalTotem() {
  try {
    const res = await apiFetch('/api/qr-portal');
    if ($('qrPortalTotemSvg')) $('qrPortalTotemSvg').innerHTML = res.qr_svg || '';
    if ($('qrPortalTotemUrl')) $('qrPortalTotemUrl').textContent = res.url || window.location.origin;
    $('modalQrPortalTotem')?.classList.remove('hidden');
    if (window.lucide) window.lucide.createIcons();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

/* ---- Teclado Propio 100% Táctil (Cero Teclado Nativo de iPadOS) ---- */
function seleccionarCampoTotem(campo) {
  TotemState.campoActivo = campo;
  registrarActividadTotem(true);
  renderCamposTecladoPropio();
}

function cambiarCampoActivoTeclado() {
  TotemState.campoActivo = TotemState.campoActivo === 'rut' ? 'pass' : 'rut';
  registrarActividadTotem(true);
  renderCamposTecladoPropio();
}

function toggleVerPinTotem() {
  TotemState.verPin = !TotemState.verPin;
  registrarActividadTotem(true);
  renderCamposTecladoPropio();
}

function renderCamposTecladoPropio() {
  const isRut = TotemState.campoActivo === 'rut';
  const boxRut = $('boxCampoRut');
  const boxPass = $('boxCampoPass');
  const badgeRut = $('badgeCampoRut');
  const badgePass = $('badgeCampoPass');
  const dispRut = $('displayRutVal');
  const dispPin = $('displayPinBoxes');
  const btnK = $('btnTeclaK');
  const txtNext = $('txtBtnSiguienteCampo');

  if (boxRut) {
    boxRut.className = `touch-btn w-full rounded-2xl bg-white text-navy-900 text-3xl sm:text-4xl font-black tabular tracking-wider px-5 py-4 min-h-[72px] flex items-center justify-between border-4 cursor-pointer transition ${
      isRut ? 'border-provi-400 ring-4 ring-provi-400/30 shadow-lg' : 'border-transparent opacity-90'
    }`;
  }
  if (boxPass) {
    boxPass.className = `touch-btn w-full rounded-2xl bg-white text-navy-900 px-4 py-4 min-h-[72px] flex items-center justify-between gap-2 border-4 cursor-pointer transition ${
      !isRut ? 'border-provi-400 ring-4 ring-provi-400/30 shadow-lg' : 'border-transparent opacity-90'
    }`;
  }

  badgeRut?.classList.toggle('hidden', !isRut);
  badgePass?.classList.toggle('hidden', isRut);

  if (dispRut) {
    if (TotemState.rutCleanVal) {
      dispRut.textContent = TotemState.rutCleanVal.length >= 2 ? rutFormat(TotemState.rutCleanVal) : TotemState.rutCleanVal;
      dispRut.className = 'text-navy-900';
    } else {
      dispRut.textContent = '12.345.678-5';
      dispRut.className = 'text-slate-300';
    }
  }

  if (dispPin) {
    const boxes = [];
    for (let i = 0; i < 6; i++) {
      const ch = TotemState.pinVal[i];
      const filled = ch !== undefined;
      boxes.push(`
        <div class="h-12 rounded-xl border-2 grid place-items-center text-2xl font-black tabular ${
          filled ? 'border-provi-500 bg-provi-50 text-navy-900' : 'border-slate-200 bg-slate-50 text-slate-300'
        }">
          ${filled ? (TotemState.verPin ? esc(ch) : '●') : '•'}
        </div>`);
    }
    dispPin.innerHTML = boxes.join('');
  }

  if (btnK) {
    btnK.disabled = !isRut;
  }
  if (txtNext) {
    txtNext.textContent = isRut ? 'Ir a Clave' : 'Ir a RUT';
  }
  const ic = $('tPassEye');
  if (ic) {
    ic.setAttribute('data-lucide', TotemState.verPin ? 'eye-off' : 'eye');
    if (window.lucide) window.lucide.createIcons();
  }
}

function teclaTotem(key) {
  registrarActividadTotem(true);

  if (TotemState.campoActivo === 'pass') {
    if (key === 'CLEAR') TotemState.pinVal = '';
    else if (key === 'BACK') TotemState.pinVal = TotemState.pinVal.slice(0, -1);
    else if (/^\d$/.test(key) && TotemState.pinVal.length < 6) {
      TotemState.pinVal += key;
    }
    renderCamposTecladoPropio();
    return;
  }

  // Campo RUT
  if (key === 'CLEAR') TotemState.rutCleanVal = '';
  else if (key === 'BACK') TotemState.rutCleanVal = TotemState.rutCleanVal.slice(0, -1);
  else if (/^[0-9K]$/.test(key) && TotemState.rutCleanVal.length < 9) {
    TotemState.rutCleanVal += key;
  }
  renderCamposTecladoPropio();
}

/* ---- Aplicar sesión personal privada ---- */
function aplicarPayloadPersonal(data, banner = null) {
  TotemState.usuario = data.usuario;
  TotemState.sessionToken = data.usuario?.qr_token || null;
  TotemState.reservasHoy = data.reservasHoy || [];
  TotemState.reservasFuturas = data.reservasFuturas || [];
  TotemState.historial30d = data.historial30d || [];
  TotemState.visitaCoworkActiva = data.visitaCoworkActiva || null;
  TotemState.coworkCupos = data.coworkCupos || { total: 40, dentroAhora: 0, libres: 40, porcentaje: 0 };
  if (banner) TotemState.feedback = banner;

  if ($('personalNombre')) $('personalNombre').textContent = data.usuario.nombre;
  if ($('personalSub')) {
    $('personalSub').textContent = `${data.usuario.rut_masked || rutMask(data.usuario.rut)} · ${data.usuario.tipo_usuario}`;
  }

  abrirVistaTotem('personal');
  renderVistaPersonal();
}

async function refrescarSesionPersonal() {
  if (!TotemState.sessionToken || TotemState.vista !== 'personal') return;
  try {
    const data = await apiFetch('/api/totem/session/refresh', {
      method: 'POST',
      body: JSON.stringify({ qr_token: TotemState.sessionToken })
    });
    TotemState.usuario = data.usuario;
    TotemState.reservasHoy = data.reservasHoy || [];
    TotemState.reservasFuturas = data.reservasFuturas || [];
    TotemState.historial30d = data.historial30d || [];
    TotemState.visitaCoworkActiva = data.visitaCoworkActiva || null;
    TotemState.coworkCupos = data.coworkCupos || TotemState.coworkCupos;
    renderVistaPersonal();
  } catch {
    // silencioso
  }
}

/* ---- Flujo 1: Login por RUT + Clave Numérica 6 dígitos ---- */
async function autenticarRutTotem() {
  registrarActividadTotem(true);
  const rut = rutFormat(TotemState.rutCleanVal);
  const password = TotemState.pinVal;
  const alertEl = $('totemRutAlert');

  const showErr = (msg) => {
    if (alertEl) {
      alertEl.innerHTML = `<div class="rounded-2xl bg-rose-500/20 border border-rose-400/40 text-rose-100 px-5 py-3.5 font-bold flex items-center gap-3">
        <i data-lucide="alert-circle" class="w-5 h-5 shrink-0 text-rose-300"></i>
        <span>${esc(msg)}</span>
      </div>`;
      if (window.lucide) window.lucide.createIcons();
    }
  };

  if (!rutValid(rut)) {
    showErr('RUT inválido. Revisa los números y el dígito verificador.');
    seleccionarCampoTotem('rut');
    return;
  }
  if (!/^\d{6}$/.test(password)) {
    showErr('Ingresa tu clave numérica de 6 dígitos.');
    seleccionarCampoTotem('pass');
    return;
  }

  try {
    const data = await apiFetch('/api/totem/auth/rut', {
      method: 'POST',
      body: JSON.stringify({ rut, password })
    });

    if (data.rol === 'admin') {
      try {
        sessionStorage.setItem('provitech_admin_pin', password);
      } catch {}
      window.location.href = '/admin';
      return;
    }

    aplicarPayloadPersonal(data, {
      tipo: 'ok',
      t: `¡Hola, ${data.usuario.nombre.split(' ')[0]}!`,
      d: 'Confirma tu Check-in, libera tu sala o ingresa al Cowork.'
    });
  } catch (err) {
    showErr(err.message);
  }
}

/* ---- Flujo 2: Escaneo Instantáneo con Cámara QR ---- */
async function iniciarCamaraQr() {
  const statusEl = $('qrCameraStatus');
  if (!window.Html5Qrcode) {
    if (statusEl) statusEl.textContent = 'Escáner no cargado.';
    return;
  }
  try {
    if (TotemState.qrScanner && TotemState.camaraActiva) {
      await detenerCamaraQr();
    }
    $('qrCameraPrompt')?.classList.add('hidden');
    TotemState.qrScanner = new window.Html5Qrcode('qrReader');
    TotemState.camaraActiva = true;

    await TotemState.qrScanner.start(
      { facingMode: TotemState.facingMode },
      { fps: 12, qrbox: { width: 230, height: 230 } },
      async (decodedText) => {
        if (TotemState.procesandoQr) return;
        TotemState.procesandoQr = true;
        registrarActividadTotem(true);
        await autenticarQrToken(decodedText.trim());
        setTimeout(() => {
          TotemState.procesandoQr = false;
        }, 2000);
      },
      () => {}
    );
  } catch {
    TotemState.camaraActiva = false;
    $('qrCameraPrompt')?.classList.remove('hidden');
    if (statusEl) {
      statusEl.textContent = 'La cámara requiere HTTPS o app Xcode en el iPad.';
    }
  }
}

async function detenerCamaraQr() {
  if (TotemState.qrScanner && TotemState.camaraActiva) {
    try {
      await TotemState.qrScanner.stop();
      await TotemState.qrScanner.clear();
    } catch {}
  }
  TotemState.camaraActiva = false;
  $('qrCameraPrompt')?.classList.remove('hidden');
}

async function alternarCamaraQr() {
  TotemState.facingMode = TotemState.facingMode === 'environment' ? 'user' : 'environment';
  await iniciarCamaraQr();
}

async function autenticarQrToken(qrToken) {
  if (!qrToken) return;
  try {
    const data = await apiFetch('/api/totem/auth/qr', {
      method: 'POST',
      body: JSON.stringify({ qr_token: qrToken })
    });
    await detenerCamaraQr();
    aplicarPayloadPersonal(data, {
      tipo: 'ok',
      t: `¡QR verificado! · ${data.usuario.nombre.split(' ')[0]}`,
      d: 'Ingreso instantáneo a tus reservas.'
    });
  } catch (err) {
    toast('QR no válido', err.message, 'bad');
  }
}

async function toggleQrDemoFallback() {
  const box = $('qrManualFallback');
  if (!box) return;
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) {
    try {
      const res = await apiFetch('/api/totem/qr-demo-list');
      const list = $('qrDemoQuickList');
      if (list) {
        list.innerHTML = (res.credenciales || [])
          .slice(0, 6)
          .map(
            (c) => `<button type="button" onclick="autenticarQrToken('${esc(c.qr_token)}')"
              class="touch-btn rounded-xl bg-white/10 hover:bg-provi-500 hover:text-white border border-white/15 px-3 py-2 text-xs font-bold transition">
              ${esc(c.nombre.split(' ').slice(0, 2).join(' '))}
            </button>`
          )
          .join('');
      }
    } catch {}
  }
}

async function ingresarQrManual() {
  const token = ($('qrManualToken')?.value || '').trim();
  if (!token) return;
  await autenticarQrToken(token);
}

/* ---- Flujo 3: Vista Personal Privada (Check-in / Liberar + Cowork + Historial 30d) ---- */
function renderVistaPersonal() {
  const fbEl = $('totemFeedbackBanner');
  const cwEl = $('totemCoworkCard');
  const resEl = $('misReservasTotemLista');
  const histEl = $('miHistorial30dLista');

  // 1. Banner feedback
  if (fbEl) {
    const f = TotemState.feedback;
    fbEl.innerHTML = f
      ? `<div class="rounded-2xl border-2 p-4 flex items-center gap-3 ${
          f.tipo === 'ok'
            ? 'bg-emerald-400/15 border-emerald-300/40'
            : f.tipo === 'bad'
              ? 'bg-rose-500/20 border-rose-400/40'
              : 'bg-white/10 border-white/20'
        }">
          <i data-lucide="${f.tipo === 'ok' ? 'circle-check-big' : f.tipo === 'bad' ? 'alert-triangle' : 'info'}"
            class="w-7 h-7 shrink-0 ${f.tipo === 'ok' ? 'text-emerald-300' : f.tipo === 'bad' ? 'text-rose-300' : 'text-provi-300'}"></i>
          <div class="min-w-0">
            <div class="font-black text-lg leading-tight">${esc(f.t)}</div>
            <div class="text-sm text-white/80 font-semibold">${esc(f.d)}</div>
          </div>
        </div>`
      : '';
  }

  // 2. Mis Reservas (CHECK-IN 15 MIN / LIBERAR RESERVA) — SIEMPRE PRIMERO
  if (resEl) {
    const now = serverNow();
    const hoyStr = dateKey();
    const visibles = [
      ...TotemState.reservasHoy.filter((r) => ['pendiente_checkin', 'en_uso', 'agendada'].includes(r.estado)),
      ...TotemState.reservasFuturas
    ];

    if (!visibles.length) {
      resEl.innerHTML = `
        <div class="rounded-3xl border-2 border-dashed border-white/15 bg-white/[0.03] p-7 text-center space-y-2">
          <i data-lucide="calendar-check" class="w-11 h-11 text-white/30 mx-auto"></i>
          <div class="text-xl font-extrabold text-white/85">No tienes reservas de salas pendientes hoy</div>
          <div class="text-sm font-semibold text-white/55">Reserva salas o laboratorios desde el Portal Web en tu celular.</div>
        </div>`;
    } else {
      resEl.innerHTML = visibles
        .map((r) => {
          const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
          const esPend = r.estado === 'pendiente_checkin';
          const esUso = r.estado === 'en_uso';
          const esImp3d = r.espacio_id === 'imp3d';
          const puedeCheckin = !esUso && esImp3d;
          const rem = esPend && r.deadline_ts ? Math.max(0, r.deadline_ts - now) : 0;
          const horario = r.slot === 'DIA' ? '09:00 – 18:00' : `${r.bloque?.inicio} – ${r.bloque?.fin}`;

          return `
            <div class="rounded-3xl border-2 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 ${
              esUso
                ? 'bg-emerald-400/10 border-emerald-400/50'
                : puedeCheckin
                  ? 'bg-amber-400/15 border-amber-300/60 shadow-lg'
                  : 'bg-white/5 border-white/15'
            }">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2.5">
                  <span class="text-2xl sm:text-3xl font-black text-white">${esc(r.espacio_nombre)}</span>
                  <span class="inline-flex items-center gap-1.5 text-xs font-extrabold border rounded-full px-3 py-1 ${e.dark}">
                    <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>
                    ${esc(e.txt)}
                  </span>
                </div>
                <div class="text-base sm:text-lg font-bold text-provi-200 tabular mt-1">
                  ${r.fecha === hoyStr ? 'Hoy' : fechaCorta(r.fecha)} · ${esc(horario)}
                </div>
                ${
                  esUso
                    ? `<div class="text-xs sm:text-sm font-bold text-emerald-200/90 mt-1">
                        Check-in confirmado y enviado en vivo al Panel de la Municipalidad.
                      </div>`
                    : puedeCheckin
                      ? `<div class="text-xs sm:text-sm font-bold text-amber-200/90 mt-1">
                          Check-in habilitado · Tolerancia de 15 min antes de liberación automática.
                        </div>`
                      : `<div class="text-xs sm:text-sm font-semibold text-white/55 mt-1 flex items-center gap-1.5">
                          <i data-lucide="clock" class="w-3.5 h-3.5 text-provi-300 shrink-0"></i>
                          <span>El Check-in se habilita automáticamente 15 min antes del inicio del bloque.</span>
                        </div>`
                }
              </div>

              <div class="flex flex-wrap items-center gap-3">
                ${
                  esUso
                    ? `<button type="button" onclick="liberarMiReservaTotem('${r._id}', true)"
                        class="touch-btn rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 font-black px-6 py-4 text-lg flex items-center gap-2 shadow">
                        <i data-lucide="log-out" class="w-5 h-5"></i>
                        <span>Liberar / Registrar Salida</span>
                      </button>`
                    : puedeCheckin
                      ? `${
                          esPend && r.deadline_ts
                            ? `<div class="text-right pr-2">
                                <div class="text-[11px] font-extrabold text-amber-200/80 uppercase">Tiempo restante</div>
                                <div class="text-3xl sm:text-4xl font-black tabular ${rem < 3 * 60000 ? 'text-rose-300' : 'text-amber-200'}"
                                  data-totem-timer="${r._id}" data-deadline-ts="${r.deadline_ts}">${fmtTimer(rem)}</div>
                              </div>`
                            : ''
                        }
                        <button type="button" onclick="confirmarMiReservaTotem('${r._id}')"
                          class="touch-btn rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-black px-7 py-4 text-xl flex items-center gap-2.5 shadow-lg">
                          <i data-lucide="circle-check-big" class="w-7 h-7"></i>
                          <span>Hacer Check-in</span>
                        </button>
                        <button type="button" onclick="liberarMiReservaTotem('${r._id}')"
                          class="touch-btn rounded-2xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-extrabold px-5 py-4 text-lg flex items-center gap-2">
                          <i data-lucide="x" class="w-5 h-5"></i>
                          <span>Liberar Reserva</span>
                        </button>`
                      : `<button type="button" disabled aria-disabled="true" title="Disponible 15 minutos antes del bloque"
                          class="rounded-2xl bg-white/10 border border-white/15 text-white/45 font-extrabold px-5 py-3.5 text-base flex items-center gap-2.5 cursor-not-allowed select-none opacity-65">
                          <i data-lucide="lock" class="w-5 h-5 shrink-0"></i>
                          <span class="text-left leading-tight">
                            <span class="block">Hacer Check-in</span>
                            <span class="block text-[10px] font-bold text-white/45 uppercase tracking-wide">Se activa 15 min antes</span>
                          </span>
                        </button>
                        <button type="button" onclick="liberarMiReservaTotem('${r._id}')"
                          class="touch-btn rounded-2xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-extrabold px-5 py-4 text-base flex items-center gap-2">
                          <i data-lucide="trash-2" class="w-5 h-5"></i>
                          <span>Liberar Reserva</span>
                        </button>`
                }
              </div>
            </div>`;
        })
        .join('');
    }
  }

  // 3. Zona Cowork Libre (1 toque)
  if (cwEl) {
    const act = TotemState.visitaCoworkActiva;
    const cupos = TotemState.coworkCupos;
    if (act) {
      const mins = minutosDesde(act.hora_entrada);
      cwEl.innerHTML = `
        <div class="rounded-3xl bg-gradient-to-r from-emerald-500/20 to-provi-500/15 border-2 border-emerald-400/50 p-5 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <div class="w-16 h-16 rounded-2xl bg-emerald-400/25 grid place-items-center shrink-0">
              <i data-lucide="laptop" class="w-9 h-9 text-emerald-200"></i>
            </div>
            <div>
              <div class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-200">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Estás en Cowork
              </div>
              <div class="text-2xl font-black text-white mt-0.5 tabular">
                Ingreso ${fmtHoraIso(act.hora_entrada)} · <span data-cowork-elapsed="${esc(act.hora_entrada)}">${fmtDuracion(mins)}</span>
              </div>
            </div>
          </div>
          <button type="button" onclick="registrarSalidaCoworkTotem()"
            class="touch-btn rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 font-black px-7 py-4 text-xl flex items-center gap-2.5 shadow-lg">
            <i data-lucide="log-out" class="w-6 h-6"></i>
            <span>Registrar Salida</span>
          </button>
        </div>`;
    } else {
      cwEl.innerHTML = `
        <div class="rounded-3xl bg-white/[0.06] border border-white/15 p-5 flex flex-wrap items-center justify-between gap-4">
          <div class="flex items-center gap-4">
            <div class="w-16 h-16 rounded-2xl bg-provi-500/20 border border-provi-400/30 grid place-items-center shrink-0">
              <i data-lucide="laptop" class="w-9 h-9 text-provi-300"></i>
            </div>
            <div>
              <div class="text-xl sm:text-2xl font-black text-white">Zona Cowork Libre</div>
              <div class="text-sm font-bold text-provi-200 tabular mt-0.5">
                ${cupos.libres} cupos libres · Sin reserva previa
              </div>
            </div>
          </div>
          <button type="button" onclick="registrarEntradaCoworkTotem()" ${cupos.libres <= 0 ? 'disabled' : ''}
            class="touch-btn rounded-2xl bg-provi-500 hover:bg-provi-400 disabled:opacity-40 text-white font-black px-7 py-4 text-xl flex items-center gap-2.5 shadow-lg">
            <i data-lucide="log-in" class="w-6 h-6"></i>
            <span>Entrar al Cowork</span>
          </button>
        </div>`;
    }
  }

  // 4. Historial 30 días
  if (histEl) {
    const cerradas = TotemState.historial30d.filter((r) => !['pendiente_checkin', 'en_uso', 'agendada'].includes(r.estado));
    if (!cerradas.length) {
      histEl.innerHTML = `<div class="text-sm text-white/45 font-semibold py-2">Sin movimientos anteriores en los últimos 30 días.</div>`;
    } else {
      histEl.innerHTML = cerradas
        .map((r) => {
          const e = ESTADO_UI[r.estado] || ESTADO_UI.completada;
          return `<div class="rounded-2xl bg-white/[0.04] border border-white/10 px-4 py-3 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="font-bold text-base truncate">${esc(r.espacio_nombre)}</div>
              <div class="text-xs text-white/60 tabular">${fechaCorta(r.fecha)} · ${
            r.slot === 'DIA' ? 'Pase Diario' : `${r.bloque?.inicio}–${r.bloque?.fin}`
          }${r.duracion_min ? ` · ${fmtDuracion(r.duracion_min)}` : ''}</div>
            </div>
            <span class="shrink-0 inline-flex items-center gap-1 text-xs font-extrabold border rounded-full px-3 py-1 ${e.dark}">
              <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>${esc(e.txt)}
            </span>
          </div>`;
        })
        .join('');
    }
  }

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Acciones: Check-in / Liberar / Cowork ---- */
async function confirmarMiReservaTotem(reservaId) {
  registrarActividadTotem(true);
  try {
    const res = await apiFetch('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: reservaId, metodo: 'totem_usuario' })
    });
    TotemState.feedback = {
      tipo: 'ok',
      t: '¡Check-in realizado!',
      d: `${res.reserva.espacio_nombre} ya está confirmada y en uso.`
    };
    await refrescarSesionPersonal();
  } catch (err) {
    toast('No se pudo confirmar', err.message, 'bad');
  }
}

async function liberarMiReservaTotem(reservaId, esSalida = false) {
  registrarActividadTotem(true);
  try {
    const res = await apiFetch(`/api/reservas/${encodeURIComponent(reservaId)}/liberar`, {
      method: 'POST',
      body: JSON.stringify({ metodo: esSalida ? 'totem_usuario_salida' : 'totem_usuario_liberar' })
    });
    TotemState.feedback = {
      tipo: 'info',
      t: esSalida ? '¡Salida registrada!' : 'Reserva liberada',
      d: `${res.reserva.espacio_nombre} quedó disponible para otros vecinos.`
    };
    await refrescarSesionPersonal();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function registrarEntradaCoworkTotem() {
  if (!TotemState.usuario) return;
  registrarActividadTotem(true);
  try {
    await apiFetch('/api/cowork/entrada', {
      method: 'POST',
      body: JSON.stringify({ qr_token: TotemState.sessionToken, metodo: 'totem_cowork' })
    });
    TotemState.feedback = {
      tipo: 'ok',
      t: '¡Ingreso al Cowork registrado!',
      d: 'Recuerda marcar tu salida al retirarte.'
    };
    await refrescarSesionPersonal();
  } catch (err) {
    toast('Cowork', err.message, 'warn');
  }
}

async function registrarSalidaCoworkTotem() {
  if (!TotemState.visitaCoworkActiva) return;
  registrarActividadTotem(true);
  try {
    const res = await apiFetch('/api/cowork/salida', {
      method: 'POST',
      body: JSON.stringify({ visita_id: TotemState.visitaCoworkActiva._id, metodo: 'totem_salida' })
    });
    TotemState.feedback = {
      tipo: 'info',
      t: '¡Gracias por tu visita!',
      d: `Salida de Cowork registrada (${fmtDuracion(res.visita.duracion_min)}).`
    };
    await refrescarSesionPersonal();
  } catch (err) {
    toast('Error al registrar salida', err.message, 'bad');
  }
}

/* ---- Recuperación Real de Clave Numérica ---- */
function abrirModalRecuperarTotem() {
  registrarActividadTotem(true);
  $('modalRecuperarTotem')?.classList.remove('hidden');
  $('recTotemStep1')?.classList.remove('hidden');
  $('recTotemStep2')?.classList.add('hidden');
  if ($('recTotemId')) $('recTotemId').value = TotemState.rutCleanVal ? rutFormat(TotemState.rutCleanVal) : '';
  if ($('recTotemCodigo')) $('recTotemCodigo').value = '';
  if ($('recTotemNuevaPass')) $('recTotemNuevaPass').value = '';
  if (window.lucide) window.lucide.createIcons();
}

function cerrarModalRecuperarTotem() {
  $('modalRecuperarTotem')?.classList.add('hidden');
}

async function solicitarCodigoTotem(ev) {
  if (ev) ev.preventDefault();
  registrarActividadTotem(true);
  const identificador = ($('recTotemId')?.value || '').trim();
  if (!identificador) return;

  const btn = $('btnRecTotemEnviar');
  if (btn) btn.disabled = true;

  try {
    const res = await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ identificador })
    });
    TotemState.recIdentificador = identificador;
    $('recTotemStep1')?.classList.add('hidden');
    $('recTotemStep2')?.classList.remove('hidden');

    const info = $('recTotemInfoCorreo');
    if (info) {
      if (res.email?.entregadoSmtpReal) {
        info.innerHTML = `Enviamos un código de 6 dígitos a tu correo <strong>${esc(res.correo_enmascarado)}</strong>. Revisa tu bandeja o spam.`;
      } else {
        info.innerHTML = `<strong>Modo pruebas (SMTP aún no configurado):</strong> El correo no se envía a Gmail/Hotmail hasta configurar SMTP en Admin → Sistema.
          ${
            res.email?.previewUrl
              ? `<br><a href="${esc(res.email.previewUrl)}" target="_blank" rel="noopener" class="inline-block mt-1.5 underline text-provi-700 font-black">Abrir correo de prueba para ver tu código ↗</a>`
              : ''
          }`;
      }
    }
    toast('Código generado', res.email?.entregadoSmtpReal ? `Enviado a ${res.correo_enmascarado}` : 'Abre el correo de prueba para ver el código', 'ok', res.email?.previewUrl || null, 'Ver código');
  } catch (err) {
    toast('No se pudo enviar', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function confirmarResetTotem(ev) {
  if (ev) ev.preventDefault();
  registrarActividadTotem(true);
  const codigo = ($('recTotemCodigo')?.value || '').trim();
  const nueva_clave = ($('recTotemNuevaPass')?.value || '').trim();

  if (!/^\d{6}$/.test(nueva_clave)) {
    toast('Clave inválida', 'La nueva clave debe ser numérica de 6 dígitos.', 'warn');
    return;
  }

  const btn = $('btnRecTotemGuardar');
  if (btn) btn.disabled = true;

  try {
    const res = await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        identificador: TotemState.recIdentificador,
        codigo,
        nueva_clave
      })
    });
    toast('¡Clave actualizada!', res.mensaje, 'ok');
    cerrarModalRecuperarTotem();
    TotemState.pinVal = '';
    renderCamposTecladoPropio();
  } catch (err) {
    toast('Error de verificación', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---- Reloj + Temporizadores + Inactividad (60s) ---- */
function tickTotem() {
  const now = serverNow();
  const d = new Date(now);
  if ($('reloj')) {
    $('reloj').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  document.querySelectorAll('[data-totem-timer]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline-ts'));
    if (!dl) return;
    el.textContent = fmtTimer(Math.max(0, dl - now));
  });

  document.querySelectorAll('[data-cowork-elapsed]').forEach((el) => {
    const iso = el.getAttribute('data-cowork-elapsed');
    if (iso) el.textContent = fmtDuracion(minutosDesde(iso, now));
  });

  if (TotemState.vista !== 'inicio' && TotemState.inactividadRestante > 0) {
    TotemState.inactividadRestante--;
    if (TotemState.inactividadRestante <= 0) {
      cerrarSesionTotem();
    } else {
      actualizarBadgeInactividad();
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  ['recTotemCodigo', 'recTotemNuevaPass'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
      });
    }
  });

  // Soporte de teclado físico (Mac/Bluetooth) en pantalla RUT sin usar <input> que levanten teclado de iPad
  document.addEventListener('keydown', (e) => {
    if (TotemState.vista !== 'rut') return;
    if (!$('modalRecuperarTotem')?.classList.contains('hidden')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      teclaTotem(e.key);
    } else if ((e.key === 'k' || e.key === 'K') && TotemState.campoActivo === 'rut') {
      e.preventDefault();
      teclaTotem('K');
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      teclaTotem('BACK');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      cambiarCampoActivoTeclado();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (TotemState.campoActivo === 'rut') seleccionarCampoTotem('pass');
      else autenticarRutTotem();
    }
  });

  ['pointerdown', 'keydown'].forEach((evt) => {
    document.addEventListener(evt, () => {
      if (TotemState.vista !== 'inicio') registrarActividadTotem(true);
    });
  });

  abrirVistaTotem('inicio');
  tickTotem();
  setInterval(tickTotem, 1000);

  initRealtimeSocket({
    onStateChange: () => {
      if (TotemState.vista === 'personal') refrescarSesionPersonal();
    },
    onDemoReset: () => {
      cerrarSesionTotem();
    }
  });
});
