/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador Integral del Tótem iPad (/totem)
   Incluye en un solo kiosco táctil:
   1. Check-in Anti-Fantasmas (Teclado RUT táctil + Lector Cámara QR html5-qrcode)
   2. Inicio de Sesión y Reserva Presencial en el Tótem (con Check-in inmediato)
   3. Creación de Cuenta (Identidad Única) directamente en el Tótem de recepción
   4. Cierre y retorno automático por inactividad para privacidad del vecino
===================================================================== */

const INACTIVIDAD_MAX_SEG = 20;

const TotemState = {
  flujo: 'checkin', // 'checkin' | 'login' | 'registro'
  metodo: 'rut', // 'rut' | 'qr'
  reservas: [],
  credencialesDemo: [],
  totemSel: null,
  totemMsg: null,
  mascaraInput: true,
  inactividadRestante: 0,
  qrScanner: null,
  camaraActiva: false,
  facingMode: 'environment',
  procesandoQr: false
};

/* ---- Navegación de Flujos del Tótem ---- */
function cambiarFlujoTotem(flujo) {
  TotemState.flujo = flujo;
  CatalogoState.modoTotem = true;

  const btnCheckin = $('btnModoCheckin');
  const btnLogin = $('btnModoLogin');
  const btnReg = $('btnModoRegistro');

  const clsOn =
    'touch-btn py-3 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition bg-provi-500 text-navy-950 shadow-md';
  const clsOff =
    'touch-btn py-3 px-4 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition bg-white/10 text-navy-100 hover:bg-white/15';

  if (btnCheckin) btnCheckin.className = flujo === 'checkin' ? clsOn : clsOff;
  if (btnLogin) btnLogin.className = flujo === 'login' ? clsOn : clsOff;
  if (btnReg) btnReg.className = flujo === 'registro' ? clsOn : clsOff;

  $('flujoCheckin')?.classList.toggle('hidden', flujo !== 'checkin');
  $('flujoPortalTotem')?.classList.toggle('hidden', flujo !== 'login');
  $('flujoRegistroTotem')?.classList.toggle('hidden', flujo !== 'registro');

  if (flujo !== 'checkin') {
    detenerCamaraQr();
    registrarActividadTotem(true);
  }

  if (flujo === 'login') {
    actualizarVistaPortalEnTotem();
  }

  if (window.lucide) window.lucide.createIcons();
}

function actualizarVistaPortalEnTotem() {
  const tieneUsuario = Boolean(currentUser && currentUser.rut);
  $('totemLoginPrompt')?.classList.toggle('hidden', tieneUsuario);
  $('totemPortalContent')?.classList.toggle('hidden', !tieneUsuario);

  const activeBar = $('totemUserActiveBar');
  if (activeBar) {
    activeBar.classList.toggle('hidden', !tieneUsuario);
    activeBar.classList.toggle('flex', tieneUsuario);
  }
  if (tieneUsuario && $('totemActiveUserName')) {
    $('totemActiveUserName').textContent = `${currentUser.nombre} (${rutMask(currentUser.rut)})`;
    renderCredencialUI();
    cargarDisponibilidadCatalogo();
  }
}

/* ---- Gestión de Inactividad (Retorno automático a pantalla limpia) ---- */
function registrarActividadTotem(iniciarCuenta = false) {
  if (iniciarCuenta || TotemState.flujo !== 'checkin' || $('tRut')?.value || TotemState.totemMsg || currentUser) {
    TotemState.inactividadRestante = INACTIVIDAD_MAX_SEG;
  } else {
    TotemState.inactividadRestante = 0;
  }
  actualizarBadgeInactividad();
}

function actualizarBadgeInactividad() {
  const badge = $('inactivityBadge');
  const secEl = $('inactivitySec');
  if (!badge || !secEl) return;

  if (TotemState.inactividadRestante > 0) {
    badge.classList.remove('hidden');
    badge.classList.add('inline-flex');
    secEl.textContent = String(TotemState.inactividadRestante);
  } else {
    badge.classList.add('hidden');
    badge.classList.remove('inline-flex');
  }
}

function resetearPantallaTotem() {
  TotemState.totemMsg = null;
  TotemState.inactividadRestante = 0;
  currentUser = null;
  CatalogoState.user = null;
  setStoredRut('');
  if ($('tRut')) $('tRut').value = '';
  if ($('totemPortalRutInput')) $('totemPortalRutInput').value = '';
  if ($('totemRegForm')) $('totemRegForm').reset();
  actualizarDisplayRutEnmascarado();
  actualizarBadgeInactividad();
  actualizarVistaPortalEnTotem();
  cambiarFlujoTotem('checkin');
  renderTotemUI();
}

/* ---- Iniciar Sesión o Crear Cuenta desde el Tótem ---- */
async function entrarPortalEnTotemConRut() {
  const val = $('tRut')?.value || '';
  if (rutValid(val)) {
    const user = await cargarSesionPorRut(val, true);
    if (user) {
      cambiarFlujoTotem('login');
      toast('Cuenta abierta en el Tótem', `Hola, ${user.nombre}. Selecciona un espacio para reservar.`, 'ok');
      return;
    }
    // Si el RUT es válido pero no existe aún, llevar a Crear Cuenta en el Tótem con el RUT pre-cargado
    cambiarFlujoTotem('registro');
    if ($('trRut')) $('trRut').value = rutFormat(val);
    toast('RUT nuevo en el Hub', 'Completa tus datos aquí en el Tótem para crear tu Identidad Única.', 'info');
    return;
  }
  cambiarFlujoTotem('login');
}

async function loginPortalDesdeTotem(rutDirecto) {
  const val = rutDirecto || $('totemPortalRutInput')?.value || '';
  if (!rutValid(val)) {
    toast('RUT inválido', 'Ingresa un RUT chileno válido.', 'warn');
    return;
  }
  const user = await cargarSesionPorRut(val, true);
  if (user) {
    registrarActividadTotem(true);
    actualizarVistaPortalEnTotem();
    toast('Sesión activa en Tótem', `Bienvenido/a, ${user.nombre}.`, 'ok');
  } else {
    cambiarFlujoTotem('registro');
    if ($('trRut')) $('trRut').value = rutFormat(val);
    toast('Usuario no registrado aún', 'Crea tu Identidad Única en este formulario.', 'info');
  }
}

function autocompletarRegistroTotem() {
  if ($('trRut')) $('trRut').value = '12.345.678-5';
  if ($('trNombre')) $('trNombre').value = 'Camila Fuentes Rojas';
  if ($('trCorreo')) $('trCorreo').value = 'camila.fuentes@ejemplo.cl';
  if ($('trTipo')) $('trTipo').value = 'Emprendedor';
  if ($('trComuna')) $('trComuna').value = 'Providencia';
  if ($('trRubro')) $('trRubro').value = 'Tecnología y Software';
  registrarActividadTotem(true);
}

async function registrarUsuarioDesdeTotem(ev) {
  if (ev) ev.preventDefault();
  const payload = {
    rut: $('trRut')?.value.trim() || '',
    nombre: $('trNombre')?.value.trim() || '',
    correo: $('trCorreo')?.value.trim() || '',
    tipo_usuario: $('trTipo')?.value || '',
    comuna: $('trComuna')?.value || '',
    rubro: $('trRubro')?.value || ''
  };

  if (!rutValid(payload.rut)) {
    toast('RUT inválido', 'Verifica los números y el dígito verificador.', 'warn');
    return;
  }

  try {
    const data = await apiFetch('/api/usuarios', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    registrarActividadTotem(true);
    toast('¡Identidad Única Creada!', 'Tu credencial QR está lista. Ahora puedes reservar tu espacio aquí.', 'ok');
    cambiarFlujoTotem('login');
  } catch (err) {
    toast('No se pudo crear la cuenta', err.message, 'bad');
  }
}

/* ---- Teclado Táctil y Privacidad de RUT ---- */
function toggleMascaraInput() {
  TotemState.mascaraInput = !TotemState.mascaraInput;
  if ($('txtToggleMask')) {
    $('txtToggleMask').textContent = TotemState.mascaraInput ? 'Modo privado activo' : 'Mostrando RUT completo';
  }
  actualizarDisplayRutEnmascarado();
}

function focusInputRut() {
  $('tRut')?.focus();
}

function actualizarDisplayRutEnmascarado() {
  const inp = $('tRut');
  const overlay = $('tRutMaskedOverlay');
  const textEl = $('tRutMaskedText');
  if (!inp || !overlay || !textEl) return;

  const val = inp.value;
  if (TotemState.mascaraInput && rutClean(val).length >= 5) {
    overlay.classList.remove('hidden');
    textEl.textContent = rutMask(val);
  } else {
    overlay.classList.add('hidden');
  }
}

function teclaRut(key) {
  const inp = $('tRut');
  if (!inp) return;

  let clean = rutClean(inp.value);
  if (key === 'CLEAR') {
    clean = '';
  } else if (key === 'BACK') {
    clean = clean.slice(0, -1);
  } else if (clean.length < 9) {
    clean += key;
  }

  inp.value = clean.length >= 2 ? rutFormat(clean) : clean;
  actualizarDisplayRutEnmascarado();
  registrarActividadTotem(Boolean(inp.value));
}

function cambiarMetodoTotem(metodo) {
  TotemState.metodo = metodo;
  const tabRut = $('tabMetodoRut');
  const tabQr = $('tabMetodoQr');
  const panelRut = $('panelRut');
  const panelQr = $('panelQr');

  if (metodo === 'qr') {
    tabQr.className =
      'touch-btn px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition bg-provi-500 text-navy-950 shadow';
    tabRut.className =
      'touch-btn px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition text-navy-100 hover:text-white';
    panelRut.classList.add('hidden');
    panelQr.classList.remove('hidden');
  } else {
    tabRut.className =
      'touch-btn px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition bg-provi-500 text-navy-950 shadow';
    tabQr.className =
      'touch-btn px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-1.5 transition text-navy-100 hover:text-white';
    panelQr.classList.add('hidden');
    panelRut.classList.remove('hidden');
    detenerCamaraQr();
  }
  registrarActividadTotem(false);
}

/* ---- Escáner de Cámara Real en iPad (html5-qrcode) ---- */
async function iniciarCamaraQr() {
  if (!window.Html5Qrcode) {
    toast('Librería QR no disponible', 'Usa el teclado RUT.', 'warn');
    return;
  }

  try {
    if (TotemState.qrScanner && TotemState.camaraActiva) {
      await detenerCamaraQr();
    }

    $('qrCameraPrompt')?.classList.add('hidden');
    $('btnSwitchCam')?.classList.remove('hidden');
    $('btnStopCam')?.classList.remove('hidden');

    TotemState.qrScanner = new window.Html5Qrcode('qrReader');
    TotemState.camaraActiva = true;

    await TotemState.qrScanner.start(
      { facingMode: TotemState.facingMode },
      { fps: 10, qrbox: { width: 210, height: 210 } },
      async (decodedText) => {
        if (TotemState.procesandoQr) return;
        TotemState.procesandoQr = true;
        registrarActividadTotem(true);
        await procesarCheckinServidor({ qr_token: decodedText.trim() });
        setTimeout(() => {
          TotemState.procesandoQr = false;
        }, 2500);
      },
      () => {}
    );
  } catch (err) {
    TotemState.camaraActiva = false;
    $('qrCameraPrompt')?.classList.remove('hidden');
    $('btnSwitchCam')?.classList.add('hidden');
    $('btnStopCam')?.classList.add('hidden');

    const requiereHttps =
      window.location.protocol !== 'https:' &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1';
    TotemState.totemMsg = {
      tipo: 'info',
      t: requiereHttps ? 'La cámara en iPadOS requiere conexión HTTPS' : 'No se pudo acceder a la cámara',
      d: requiereHttps
        ? 'Safari en iPad exige HTTPS (Cloudflare Tunnel o ngrok) para abrir la cámara. Puedes usar el teclado RUT o el botón "Escanear Credencial QR Digital".'
        : `Verifica los permisos de cámara del navegador o utiliza el teclado RUT.`
    };
    registrarActividadTotem(true);
    renderTotemUI();
  }
}

async function detenerCamaraQr() {
  if (TotemState.qrScanner && TotemState.camaraActiva) {
    try {
      await TotemState.qrScanner.stop();
      await TotemState.qrScanner.clear();
    } catch {
      // ignore
    }
  }
  TotemState.camaraActiva = false;
  $('qrCameraPrompt')?.classList.remove('hidden');
  $('btnSwitchCam')?.classList.add('hidden');
  $('btnStopCam')?.classList.add('hidden');
}

async function cambiarCamaraQr() {
  TotemState.facingMode = TotemState.facingMode === 'environment' ? 'user' : 'environment';
  await iniciarCamaraQr();
}

/* ---- Carga y Renderizado del Estado del Tótem ---- */
async function cargarEstadoTotem() {
  try {
    const data = await apiFetch('/api/totem/estado');
    TotemState.reservas = data.reservas || [];
    TotemState.credencialesDemo = data.credencialesDemo || [];
    renderTotemUI();
  } catch (err) {
    console.error('[Tótem] Error al cargar estado:', err.message);
  }
}

function selTotem(id) {
  TotemState.totemSel = id;
  registrarActividadTotem(true);
  renderTotemUI();
}

function renderTotemUI() {
  const listaEl = $('totemLista');
  const msgEl = $('totemMsg');
  if (!listaEl || !msgEl) return;

  const lista = TotemState.reservas;
  const selActual = lista.find((r) => r._id === TotemState.totemSel);
  if (!selActual) {
    const primeraPend = lista.find((r) => r.estado === 'pendiente_checkin');
    TotemState.totemSel = primeraPend ? primeraPend._id : lista[0]?._id || null;
  }

  const now = serverNow();

  listaEl.innerHTML = lista.length
    ? lista
        .map((r) => {
          const e = ESTADO_UI[r.estado] || ESTADO_UI.pendiente_checkin;
          const sel = r._id === TotemState.totemSel;
          const pen = r.estado === 'pendiente_checkin';
          const rem = pen && r.deadline_ts ? Math.max(0, r.deadline_ts - now) : 0;

          return `<div onclick="selTotem('${r._id}')" role="button" tabindex="0"
            class="touch-btn rounded-xl border p-3 cursor-pointer transition ${
              sel
                ? 'border-provi-300 bg-white/15 ring-2 ring-provi-400/50'
                : 'border-white/10 bg-white/5 hover:bg-white/10'
            }">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="font-bold text-sm sm:text-base truncate">${esc(r.usuario_nombre)}</div>
                <div class="text-xs text-navy-100/75 tabular truncate mt-0.5">
                  <span class="font-mono text-provi-200">${esc(r.usuario_rut_masked)}</span> · ${esc(r.espacio_nombre)} · ${
            r.slot === 'DIA' ? 'Pase diario' : r.bloque?.inicio
          }
                </div>
              </div>
              ${
                pen
                  ? `<div class="shrink-0 text-right">
                      <div class="text-xl sm:text-2xl font-extrabold tabular leading-none ${
                        rem < 3 * 60000 ? 'text-rose-300' : 'text-amber-200'
                      }" data-totem-timer="${r._id}" data-deadline-ts="${r.deadline_ts}">
                        ${fmtTimer(rem)}
                      </div>
                      <div class="text-[10px] uppercase tracking-wide text-navy-100/60 mt-0.5">restante</div>
                    </div>`
                  : ''
              }
            </div>
            <div class="mt-2 flex items-center gap-2">
              <span class="inline-flex items-center gap-1 text-[11px] font-semibold border rounded-full px-2.5 py-0.5 ${e.dark}">
                <i data-lucide="${e.icon}" class="w-3 h-3"></i>${esc(e.txt)}
              </span>
              ${
                pen
                  ? `<div class="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div data-totem-bar="${r._id}" data-deadline-ts="${r.deadline_ts}"
                        class="h-full rounded-full ${rem < 3 * 60000 ? 'bg-rose-400' : 'bg-amber-300'}"
                        style="width:${Math.max(0, Math.min(100, (rem / TOLERANCIA_MS) * 100))}%"></div>
                    </div>`
                  : ''
              }
            </div>
          </div>`;
        })
        .join('')
    : `<div class="text-sm text-navy-100/60 rounded-xl border border-dashed border-white/15 p-6 text-center">
        Sin reservas registradas en el bloque actual.
      </div>`;

  const m = TotemState.totemMsg;
  msgEl.innerHTML = m
    ? `<div class="rounded-2xl border p-4 flex gap-3 items-start shadow-lg ${
        m.tipo === 'ok'
          ? 'bg-emerald-400/15 border-emerald-300/40'
          : m.tipo === 'bad'
            ? 'bg-rose-500/20 border-rose-300/40'
            : 'bg-white/10 border-white/20'
      }">
        <i data-lucide="${
          m.tipo === 'ok' ? 'circle-check-big' : m.tipo === 'bad' ? 'ghost' : 'info'
        }" class="w-6 h-6 shrink-0 mt-0.5 ${
        m.tipo === 'ok' ? 'text-emerald-300' : m.tipo === 'bad' ? 'text-rose-300' : 'text-provi-300'
      }"></i>
        <div class="min-w-0 flex-1">
          <div class="font-bold text-base leading-snug">${esc(m.t)}</div>
          <div class="text-xs sm:text-sm text-navy-100/85 mt-0.5">${esc(m.d)}</div>
          ${
            m.mostrarBotonReservar
              ? `<button type="button" onclick="entrarPortalEnTotemConRut()"
                  class="touch-btn mt-2.5 rounded-xl bg-provi-500 hover:bg-provi-400 text-navy-950 font-bold text-xs px-3.5 py-2 inline-flex items-center gap-1.5">
                  <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i> Reservar un espacio ahora en el Tótem →
                </button>`
              : ''
          }
        </div>
      </div>`
    : '';

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Check-in contra el Servidor ---- */
async function procesarCheckinServidor(payload) {
  try {
    const res = await apiFetch('/api/checkin', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    const r = res.reserva;
    TotemState.totemSel = r._id;
    TotemState.totemMsg = {
      tipo: 'ok',
      t: `¡Check-in confirmado! · ${r.usuario_nombre} (${r.usuario_rut_masked})`,
      d: `${r.espacio_nombre} (${r.slot === 'DIA' ? 'Pase diario' : r.bloque?.inicio}): asistencia validada. ¡Bienvenido/a!`
    };
    if ($('tRut')) $('tRut').value = '';
    actualizarDisplayRutEnmascarado();
    registrarActividadTotem(true);
    toast('Check-in confirmado', `${r.usuario_nombre} · ${r.espacio_nombre} → En Uso`, 'ok');
    await cargarEstadoTotem();
  } catch (err) {
    TotemState.totemMsg = {
      tipo: err.payload?.codigo === 'EXPIRADA_NO_SHOW' ? 'bad' : 'info',
      t: err.payload?.usuario_nombre
        ? `${err.payload.usuario_nombre} (${err.payload.usuario_rut_masked || ''})`
        : 'Sin reservas pendientes de Check-in',
      d: err.message,
      mostrarBotonReservar: err.payload?.codigo === 'SIN_RESERVAS' || err.payload?.codigo === 'EXPIRADA_NO_SHOW'
    };
    registrarActividadTotem(true);
    renderTotemUI();
  }
}

async function confirmarPorRutInput() {
  const val = $('tRut')?.value || '';
  if (!rutValid(val)) {
    TotemState.totemMsg = {
      tipo: 'info',
      t: 'RUT inválido',
      d: 'Revisa los números y el dígito verificador.'
    };
    registrarActividadTotem(true);
    renderTotemUI();
    return;
  }
  const rut = rutFormat(val);
  $('tRut').value = rut;
  actualizarDisplayRutEnmascarado();
  await procesarCheckinServidor({ rut });
}

async function simularEscaneoQrToken() {
  const reservaSel = TotemState.reservas.find(
    (r) => r._id === TotemState.totemSel && r.estado === 'pendiente_checkin'
  );
  const storedRut = getStoredRut();

  let credencial = null;
  if (reservaSel) {
    credencial = TotemState.credencialesDemo.find((c) => c.reserva_pendiente_id === reservaSel._id);
  }
  if (!credencial && storedRut) {
    const maskedStored = rutMask(storedRut);
    credencial = TotemState.credencialesDemo.find((c) => c.rut_masked === maskedStored && c.tiene_pendiente);
  }
  if (!credencial) {
    credencial = TotemState.credencialesDemo.find((c) => c.tiene_pendiente) || TotemState.credencialesDemo[0];
  }

  if (!credencial || !credencial.qr_token) {
    toast('No hay reservas pendientes', 'Usa "Iniciar Sesión / Reservar" en el Tótem para crear una.', 'warn');
    return;
  }

  const z = $('qrZone');
  if (z) {
    z.insertAdjacentHTML(
      'beforeend',
      '<span id="scanL" class="scanline absolute left-1 right-1 h-0.5 bg-provi-300 shadow-[0_0_10px_2px_rgba(95,214,227,.8)]"></span>'
    );
  }

  setTimeout(async () => {
    $('scanL')?.remove();
    await procesarCheckinServidor({ qr_token: credencial.qr_token });
  }, 600);
}

/* ---- Controles de Pitch / Demo ---- */
function obtenerReservaObjetivoDemo() {
  let r = TotemState.reservas.find((x) => x._id === TotemState.totemSel && x.estado === 'pendiente_checkin');
  if (!r) r = TotemState.reservas.find((x) => x.estado === 'pendiente_checkin');
  if (!r) toast('No hay reservas en espera', 'Crea una reserva desde el Tótem o la Web.', 'warn');
  return r;
}

async function demoConfirmarSeleccionada() {
  const r = obtenerReservaObjetivoDemo();
  if (!r) return;
  await procesarCheckinServidor({ reserva_id: r._id, metodo: 'totem_demo' });
}

async function demoExpirarSeleccionada() {
  const r = obtenerReservaObjetivoDemo();
  if (!r) return;
  try {
    const res = await apiFetch('/api/totem/demo-expirar', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: r._id })
    });
    const exp = res.reserva;
    TotemState.totemSel = exp._id;
    TotemState.totemMsg = {
      tipo: 'bad',
      t: 'Reserva liberada por inasistencia (> 15 min)',
      d: `${exp.espacio_nombre} (${exp.slot === 'DIA' ? 'Pase diario' : exp.bloque?.inicio}) de ${exp.usuario_nombre}: el bloque volvió a estar disponible.`
    };
    registrarActividadTotem(true);
    await cargarEstadoTotem();
  } catch (err) {
    toast('No se pudo expirar', err.message, 'bad');
  }
}

function toggleFullscreenKiosk() {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (document.exitFullscreen && document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

function actualizarEstadoConexionTotem(conectado) {
  const overlay = $('totemOfflineOverlay');
  const pill = $('totemConnPill');
  const dot = $('totemConnDot');
  const label = $('totemConnLabel');

  if (overlay) overlay.classList.toggle('hidden', conectado);
  if (pill && dot && label) {
    if (conectado) {
      pill.className =
        'inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-3 py-1 bg-emerald-400/15 text-emerald-200 border border-emerald-300/30';
      dot.className = 'inline-flex rounded-full h-2 w-2 bg-emerald-400 animate-pulse';
      label.textContent = 'En línea';
    } else {
      pill.className =
        'inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-3 py-1 bg-rose-500/25 text-rose-200 border border-rose-400/40';
      dot.className = 'inline-flex rounded-full h-2 w-2 bg-rose-400 animate-ping';
      label.textContent = 'Reconectando…';
    }
  }
}

function tickTotem() {
  const now = serverNow();
  const d = new Date(now);
  if ($('reloj')) {
    $('reloj').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  document.querySelectorAll('[data-totem-timer]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline-ts'));
    if (!dl) return;
    const rem = Math.max(0, dl - now);
    el.textContent = fmtTimer(rem);
    el.classList.toggle('text-rose-300', rem < 3 * 60000);
    el.classList.toggle('text-amber-200', rem >= 3 * 60000);
  });

  document.querySelectorAll('[data-totem-bar]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline-ts'));
    if (!dl) return;
    const rem = Math.max(0, dl - now);
    const pct = Math.max(0, Math.min(100, (rem / TOLERANCIA_MS) * 100));
    el.style.width = `${pct}%`;
    el.classList.toggle('bg-rose-400', rem < 3 * 60000);
    el.classList.toggle('bg-amber-300', rem >= 3 * 60000);
  });

  if (TotemState.inactividadRestante > 0) {
    TotemState.inactividadRestante--;
    if (TotemState.inactividadRestante <= 0) {
      resetearPantallaTotem();
    } else {
      actualizarBadgeInactividad();
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  CatalogoState.modoTotem = true;

  ['tRut', 'trRut', 'totemPortalRutInput'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener('input', (e) => {
        e.target.value = rutFormat(e.target.value);
        if (id === 'tRut') actualizarDisplayRutEnmascarado();
        registrarActividadTotem(true);
      });
    }
  });

  window.onReservaChanged = () => {
    registrarActividadTotem(true);
    cargarEstadoTotem();
  };

  await cargarEstadoTotem();
  tickTotem();
  setInterval(tickTotem, 1000);

  initRealtimeSocket({
    onConnect: () => {
      actualizarEstadoConexionTotem(true);
      cargarEstadoTotem();
    },
    onDisconnect: () => {
      actualizarEstadoConexionTotem(false);
    },
    onStateChange: () => {
      cargarEstadoTotem();
      if (TotemState.flujo === 'login' && currentUser) {
        cargarDisponibilidadCatalogo();
      }
    },
    onReservaExpirada: (payload) => {
      const r = payload?.reserva;
      if (r) {
        TotemState.totemSel = r._id;
        TotemState.totemMsg = {
          tipo: 'bad',
          t: 'Reserva liberada por inasistencia (> 15 min)',
          d: `${r.espacio_nombre} ${r.slot === 'DIA' ? '' : r.bloque?.inicio} de ${r.usuario_nombre}: disponible nuevamente.`
        };
        registrarActividadTotem(true);
      }
      cargarEstadoTotem();
    },
    onDemoReset: () => {
      resetearPantallaTotem();
      cargarEstadoTotem();
    }
  });
});
