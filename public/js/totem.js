/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador del Tótem iPad (/totem)
   - Tipografía grande y minimalista
   - Login con RUT + PIN de 6 dígitos (Usuario o Admin)
===================================================================== */

const INACTIVIDAD_MAX_SEG = 20;

const TotemState = {
  flujo: 'checkin',
  metodo: 'rut',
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

function cambiarFlujoTotem(flujo) {
  TotemState.flujo = flujo;
  CatalogoState.modoTotem = true;

  const btnCheckin = $('btnModoCheckin');
  const btnLogin = $('btnModoLogin');
  const btnReg = $('btnModoRegistro');

  const clsOn =
    'touch-btn py-4 px-5 rounded-2xl text-base sm:text-lg font-extrabold flex items-center justify-center gap-2.5 transition bg-provi-500 text-navy-950 shadow-md';
  const clsOff =
    'touch-btn py-4 px-5 rounded-2xl text-base sm:text-lg font-extrabold flex items-center justify-center gap-2.5 transition bg-white/10 text-white hover:bg-white/15';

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
    $('totemActiveUserName').textContent = currentUser.nombre;
    cargarDisponibilidadCatalogo();
  }
}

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
  if ($('totemPortalPinInput')) $('totemPortalPinInput').value = '';
  if ($('totemRegForm')) $('totemRegForm').reset();
  actualizarDisplayRutEnmascarado();
  actualizarBadgeInactividad();
  actualizarVistaPortalEnTotem();
  cambiarFlujoTotem('checkin');
  renderTotemUI();
}

async function loginPortalDesdeTotem(rutDirecto, pinDirecto) {
  const rut = rutDirecto || $('totemPortalRutInput')?.value || '';
  const pin = pinDirecto || $('totemPortalPinInput')?.value || '';

  if (!rutValid(rut)) {
    toast('RUT inválido', '', 'warn');
    return;
  }
  if (!/^\d{6}$/.test(pin)) {
    toast('PIN inválido', 'Ingresa 6 números.', 'warn');
    return;
  }

  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ rut, pin })
    });

    if (res.rol === 'admin') {
      try {
        sessionStorage.setItem('provitech_admin_pin', pin);
      } catch {}
      window.location.href = '/admin';
      return;
    }

    currentUser = res.usuario;
    CatalogoState.user = currentUser;
    registrarActividadTotem(true);
    actualizarVistaPortalEnTotem();
    toast('Bienvenido/a', currentUser.nombre, 'ok');
  } catch (err) {
    toast('Error de acceso', err.message, 'bad');
  }
}

function autocompletarRegistroTotem() {
  if ($('trRut')) $('trRut').value = '12.345.678-5';
  if ($('trPin')) $('trPin').value = '123456';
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
    pin: $('trPin')?.value.trim() || '',
    nombre: $('trNombre')?.value.trim() || '',
    correo: $('trCorreo')?.value.trim() || '',
    tipo_usuario: $('trTipo')?.value || '',
    comuna: $('trComuna')?.value || '',
    rubro: $('trRubro')?.value || ''
  };

  if (!rutValid(payload.rut)) {
    toast('RUT inválido', '', 'warn');
    return;
  }
  if (!/^\d{6}$/.test(payload.pin)) {
    toast('PIN inválido', 'Debe tener 6 números.', 'warn');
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
    toast('¡Cuenta creada!', currentUser.nombre, 'ok');
    cambiarFlujoTotem('login');
  } catch (err) {
    toast('No se pudo crear', err.message, 'bad');
  }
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
  if (key === 'CLEAR') clean = '';
  else if (key === 'BACK') clean = clean.slice(0, -1);
  else if (clean.length < 9) clean += key;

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
    tabQr.className = 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition bg-provi-500 text-navy-950';
    tabRut.className = 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition text-white';
    panelRut.classList.add('hidden');
    panelQr.classList.remove('hidden');
  } else {
    tabRut.className = 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition bg-provi-500 text-navy-950';
    tabQr.className = 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition text-white';
    panelQr.classList.add('hidden');
    panelRut.classList.remove('hidden');
    detenerCamaraQr();
  }
  registrarActividadTotem(false);
}

async function iniciarCamaraQr() {
  if (!window.Html5Qrcode) return;
  try {
    if (TotemState.qrScanner && TotemState.camaraActiva) await detenerCamaraQr();
    $('qrCameraPrompt')?.classList.add('hidden');
    TotemState.qrScanner = new window.Html5Qrcode('qrReader');
    TotemState.camaraActiva = true;

    await TotemState.qrScanner.start(
      { facingMode: TotemState.facingMode },
      { fps: 10, qrbox: { width: 220, height: 220 } },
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
  } catch {
    TotemState.camaraActiva = false;
    $('qrCameraPrompt')?.classList.remove('hidden');
    TotemState.totemMsg = {
      tipo: 'info',
      t: 'Cámara requiere HTTPS en iPad',
      d: 'Usa el teclado RUT o el botón Escanear QR.'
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
    } catch {}
  }
  TotemState.camaraActiva = false;
  $('qrCameraPrompt')?.classList.remove('hidden');
}

async function cargarEstadoTotem() {
  try {
    const data = await apiFetch('/api/totem/estado');
    TotemState.reservas = data.reservas || [];
    TotemState.credencialesDemo = data.credencialesDemo || [];
    renderTotemUI();
  } catch {}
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
            class="touch-btn rounded-2xl border-2 p-4 cursor-pointer transition ${
              sel
                ? 'border-provi-300 bg-white/15'
                : 'border-white/10 bg-white/5 hover:bg-white/10'
            }">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="font-extrabold text-lg sm:text-xl truncate">${esc(r.usuario_nombre)}</div>
                <div class="text-sm sm:text-base text-navy-100/80 font-bold tabular truncate mt-0.5">
                  <span class="font-mono text-provi-200">${esc(r.usuario_rut_masked)}</span> · ${esc(r.espacio_nombre)} · ${
            r.slot === 'DIA' ? '09:00–18:00' : r.bloque?.inicio
          }
                </div>
              </div>
              ${
                pen
                  ? `<div class="shrink-0 text-right">
                      <div class="text-2xl sm:text-3xl font-extrabold tabular leading-none ${
                        rem < 3 * 60000 ? 'text-rose-300' : 'text-amber-200'
                      }" data-totem-timer="${r._id}" data-deadline-ts="${r.deadline_ts}">
                        ${fmtTimer(rem)}
                      </div>
                    </div>`
                  : `<span class="inline-flex items-center gap-1.5 text-sm font-extrabold border rounded-full px-3 py-1 ${e.dark}">
                      <i data-lucide="${e.icon}" class="w-4 h-4"></i>${esc(e.txt)}
                    </span>`
              }
            </div>
          </div>`;
        })
        .join('')
    : `<div class="text-base text-navy-100/60 rounded-2xl border border-dashed border-white/15 p-6 text-center font-bold">
        Sin reservas hoy
      </div>`;

  const m = TotemState.totemMsg;
  msgEl.innerHTML = m
    ? `<div class="rounded-2xl border-2 p-4 flex gap-3.5 items-center shadow-lg ${
        m.tipo === 'ok'
          ? 'bg-emerald-400/15 border-emerald-300/40'
          : m.tipo === 'bad'
            ? 'bg-rose-500/20 border-rose-300/40'
            : 'bg-white/10 border-white/20'
      }">
        <i data-lucide="${
          m.tipo === 'ok' ? 'circle-check-big' : m.tipo === 'bad' ? 'ghost' : 'info'
        }" class="w-8 h-8 shrink-0 ${
        m.tipo === 'ok' ? 'text-emerald-300' : m.tipo === 'bad' ? 'text-rose-300' : 'text-provi-300'
      }"></i>
        <div class="min-w-0 flex-1">
          <div class="font-extrabold text-xl leading-snug">${esc(m.t)}</div>
          <div class="text-base text-navy-100/90 font-semibold">${esc(m.d)}</div>
        </div>
      </div>`
    : '';

  if (window.lucide) window.lucide.createIcons();
}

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
      t: `¡Check-in confirmado! · ${r.usuario_nombre}`,
      d: `${r.espacio_nombre} (${r.slot === 'DIA' ? '09:00–18:00' : r.bloque?.inicio})`
    };
    if ($('tRut')) $('tRut').value = '';
    actualizarDisplayRutEnmascarado();
    registrarActividadTotem(true);
    await cargarEstadoTotem();
  } catch (err) {
    TotemState.totemMsg = {
      tipo: err.payload?.codigo === 'EXPIRADA_NO_SHOW' ? 'bad' : 'info',
      t: 'Sin reservas pendientes',
      d: err.message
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
      d: 'Verifica los dígitos.'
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
  let credencial = null;
  if (reservaSel) {
    credencial = TotemState.credencialesDemo.find((c) => c.reserva_pendiente_id === reservaSel._id);
  }
  if (!credencial) {
    credencial = TotemState.credencialesDemo.find((c) => c.tiene_pendiente) || TotemState.credencialesDemo[0];
  }
  if (!credencial || !credencial.qr_token) {
    toast('No hay reservas en espera', '', 'warn');
    return;
  }
  await procesarCheckinServidor({ qr_token: credencial.qr_token });
}

function obtenerReservaObjetivoDemo() {
  let r = TotemState.reservas.find((x) => x._id === TotemState.totemSel && x.estado === 'pendiente_checkin');
  if (!r) r = TotemState.reservas.find((x) => x.estado === 'pendiente_checkin');
  if (!r) toast('Sin reservas en espera', '', 'warn');
  return r;
}

async function demoConfirmarSeleccionada() {
  const r = obtenerReservaObjetivoDemo();
  if (r) await procesarCheckinServidor({ reserva_id: r._id, metodo: 'totem_demo' });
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
      t: 'Bloque liberado (No-Show)',
      d: `${exp.espacio_nombre} · ${exp.usuario_nombre}`
    };
    registrarActividadTotem(true);
    await cargarEstadoTotem();
  } catch (err) {
    toast('Error', err.message, 'bad');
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
  });

  if (TotemState.inactividadRestante > 0) {
    TotemState.inactividadRestante--;
    if (TotemState.inactividadRestante <= 0) resetearPantallaTotem();
    else actualizarBadgeInactividad();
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

  ['trPin', 'totemPortalPinInput'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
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
    onStateChange: () => {
      cargarEstadoTotem();
      if (TotemState.flujo === 'login' && currentUser) cargarDisponibilidadCatalogo();
    },
    onDemoReset: () => {
      resetearPantallaTotem();
      cargarEstadoTotem();
    }
  });
});
