/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador del Tótem iPad (/totem)
   - Lector de cámara QR real (html5-qrcode) para tokens opacos (prov_qr_...)
   - Teclado numérico táctil con máscara de privacidad de RUT (12.***.678-5)
   - Cuenta regresiva sincronizada con el reloj del servidor (serverNow)
   - Retorno automático a pantalla inicial tras 15s de inactividad
   - Detección de desconexión y reconexión automática por Socket.IO
===================================================================== */

const INACTIVIDAD_MAX_SEG = 15;

const TotemState = {
  metodo: 'rut', // 'rut' | 'qr'
  reservas: [],
  credencialesDemo: [],
  totemSel: null,
  totemMsg: null,
  mascaraInput: true,
  inactividadRestante: 0,
  qrScanner: null,
  camaraActiva: false,
  facingMode: 'environment', // 'environment' (trasera) | 'user' (frontal iPad)
  procesandoQr: false
};

/* ---- Gestión de Inactividad (Auto-retorno a pantalla inicial) ---- */
function registrarActividadTotem(iniciarCuenta = false) {
  if (iniciarCuenta || $('tRut')?.value || TotemState.totemMsg) {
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
  if ($('tRut')) $('tRut').value = '';
  actualizarDisplayRutEnmascarado();
  actualizarBadgeInactividad();
  renderTotemUI();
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

/* ---- Cambio entre Teclado RUT y Cámara QR ---- */
function cambiarMetodoTotem(metodo) {
  TotemState.metodo = metodo;
  const tabRut = $('tabMetodoRut');
  const tabQr = $('tabMetodoQr');
  const panelRut = $('panelRut');
  const panelQr = $('panelQr');

  if (metodo === 'qr') {
    tabQr.className =
      'touch-btn px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-provi-500 text-navy-950 shadow';
    tabRut.className =
      'touch-btn px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition text-navy-100 hover:text-white';
    panelRut.classList.add('hidden');
    panelQr.classList.remove('hidden');
  } else {
    tabRut.className =
      'touch-btn px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition bg-provi-500 text-navy-950 shadow';
    tabQr.className =
      'touch-btn px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 transition text-navy-100 hover:text-white';
    panelQr.classList.add('hidden');
    panelRut.classList.remove('hidden');
    detenerCamaraQr();
  }
  registrarActividadTotem(false);
}

/* ---- Escáner de Cámara Real en iPad (html5-qrcode) ---- */
async function iniciarCamaraQr() {
  if (!window.Html5Qrcode) {
    toast('Librería QR no disponible', 'Usa el botón de simulación o digita tu RUT.', 'warn');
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
      {
        fps: 10,
        qrbox: { width: 210, height: 210 }
      },
      async (decodedText) => {
        if (TotemState.procesandoQr) return;
        TotemState.procesandoQr = true;
        registrarActividadTotem(true);
        await procesarCheckinServidor({ qr_token: decodedText.trim() });
        setTimeout(() => {
          TotemState.procesandoQr = false;
        }, 2500);
      },
      () => {
        // Ignorar frames sin QR detectado
      }
    );
  } catch (err) {
    TotemState.camaraActiva = false;
    $('qrCameraPrompt')?.classList.remove('hidden');
    $('btnSwitchCam')?.classList.add('hidden');
    $('btnStopCam')?.classList.add('hidden');

    const requiereHttps = window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
    TotemState.totemMsg = {
      tipo: 'info',
      t: requiereHttps ? 'La cámara en iPadOS requiere conexión HTTPS' : 'No se pudo acceder a la cámara',
      d: requiereHttps
        ? 'Safari en iPad exige HTTPS (Cloudflare Tunnel o ngrok) para abrir la cámara. Mientras estás en HTTP local, puedes usar el teclado RUT o el botón "Simular Lectura de QR Personal".'
        : `Detalle: ${err.message || err}. Verifica los permisos de cámara del navegador o utiliza el ingreso por RUT.`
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
      // ignore stop errors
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

    const modoPill = $('totemModoPill');
    if (modoPill) {
      modoPill.textContent = data.demoMode ? 'Modo Demo Activo (15m desde creación)' : 'Modo Horario Oficial';
    }

    const pendCount = TotemState.reservas.filter((r) => r.estado === 'pendiente_checkin').length;
    renderAppHeader({ activePage: 'totem', pendingCount: pendCount });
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
            class="touch-btn rounded-xl border p-3.5 cursor-pointer transition ${
              sel
                ? 'border-provi-300 bg-white/15 ring-2 ring-provi-400/50'
                : 'border-white/10 bg-white/5 hover:bg-white/10'
            }">
            <div class="flex items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="font-bold text-base truncate flex items-center gap-1.5">
                  ${esc(r.usuario_nombre)}
                </div>
                <div class="text-xs text-navy-100/75 tabular truncate mt-0.5">
                  <span class="font-mono text-provi-200">${esc(r.usuario_rut_masked)}</span> · ${esc(r.espacio_nombre)} · ${
            r.slot === 'DIA' ? 'Pase diario' : r.bloque?.inicio
          }
                </div>
              </div>
              ${
                pen
                  ? `<div class="shrink-0 text-right">
                      <div class="text-2xl font-extrabold tabular leading-none ${
                        rem < 3 * 60000 ? 'text-rose-300' : 'text-amber-200'
                      }" data-totem-timer="${r._id}" data-deadline-ts="${r.deadline_ts}">
                        ${fmtTimer(rem)}
                      </div>
                      <div class="text-[10px] uppercase tracking-wide text-navy-100/60 mt-0.5">restante</div>
                    </div>`
                  : ''
              }
            </div>
            <div class="mt-2.5 flex items-center gap-2">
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
    ? `<div class="rounded-2xl border p-4 flex gap-3.5 items-start shadow-lg ${
        m.tipo === 'ok'
          ? 'bg-emerald-400/15 border-emerald-300/40'
          : m.tipo === 'bad'
            ? 'bg-rose-500/20 border-rose-300/40'
            : 'bg-white/10 border-white/20'
      }">
        <i data-lucide="${
          m.tipo === 'ok' ? 'circle-check-big' : m.tipo === 'bad' ? 'ghost' : 'info'
        }" class="w-7 h-7 shrink-0 mt-0.5 ${
        m.tipo === 'ok' ? 'text-emerald-300' : m.tipo === 'bad' ? 'text-rose-300' : 'text-provi-300'
      }"></i>
        <div class="min-w-0 flex-1">
          <div class="font-bold text-base sm:text-lg leading-snug">${esc(m.t)}</div>
          <div class="text-sm text-navy-100/85 mt-0.5">${esc(m.d)}</div>
        </div>
      </div>`
    : '';

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Operaciones de Check-in contra el Servidor (/api/checkin) ---- */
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
      d: `${r.espacio_nombre} (${r.slot === 'DIA' ? 'Pase diario' : r.bloque?.inicio}): estado cambiado a “En Uso (Confirmado)”.`
    };
    if ($('tRut')) $('tRut').value = '';
    actualizarDisplayRutEnmascarado();
    registrarActividadTotem(true);
    toast('Check-in confirmado en servidor', `${r.usuario_nombre} · ${r.espacio_nombre} → En Uso`, 'ok');
    await cargarEstadoTotem();
  } catch (err) {
    TotemState.totemMsg = {
      tipo: err.payload?.codigo === 'EXPIRADA_NO_SHOW' ? 'bad' : 'info',
      t: err.payload?.usuario_nombre
        ? `${err.payload.usuario_nombre} (${err.payload.usuario_rut_masked || ''})`
        : 'No se pudo completar el Check-in',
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
      d: 'Por favor revisa los números y el dígito verificador (Módulo 11).'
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
  // Busca primero una credencial que coincida con la reserva seleccionada, o la sesión activa del navegador, o la primera pendiente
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
    toast('No hay credenciales para escanear', 'Crea una reserva para hoy en el Catálogo.', 'warn');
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
  }, 650);
}

/* ---- Controles de Demostración (Pitch) ---- */
function obtenerReservaObjetivoDemo() {
  let r = TotemState.reservas.find((x) => x._id === TotemState.totemSel && x.estado === 'pendiente_checkin');
  if (!r) {
    r = TotemState.reservas.find((x) => x.estado === 'pendiente_checkin');
  }
  if (!r) {
    toast('No hay reservas en espera de check-in', 'Crea una reserva para hoy en el Catálogo (/catalogo).', 'warn');
  }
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
      t: 'Reserva fantasma detectada y liberada',
      d: `${exp.espacio_nombre} (${exp.slot === 'DIA' ? 'Pase diario' : exp.bloque?.inicio}) de ${exp.usuario_nombre}: liberada automáticamente y disponible otra vez en el catálogo.`
    };
    registrarActividadTotem(true);
    await cargarEstadoTotem();
  } catch (err) {
    toast('No se pudo expirar la reserva', err.message, 'bad');
  }
}

/* ---- Modo Kiosco Pantalla Completa ---- */
function toggleFullscreenKiosk() {
  const topNav = $('topNavWrapper');
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
    if (topNav) topNav.classList.add('hidden');
  } else {
    if (document.exitFullscreen && document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (topNav) topNav.classList.toggle('hidden');
  }
}

/* ---- Actualización de Estado de Conexión Visual del Tótem ---- */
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
      label.textContent = 'Conectado en vivo';
    } else {
      pill.className =
        'inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-3 py-1 bg-rose-500/25 text-rose-200 border border-rose-400/40';
      dot.className = 'inline-flex rounded-full h-2 w-2 bg-rose-400 animate-ping';
      label.textContent = 'Sin conexión · Reconectando…';
    }
  }
}

/* ---- Reloj del Servidor + Tick de Cuentas Regresivas + Inactividad ---- */
function tickTotem() {
  const now = serverNow();
  const d = new Date(now);
  if ($('reloj')) {
    $('reloj').textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  // Actualizar cuentas regresivas y barras de progreso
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

  // Cuenta regresiva de inactividad para volver a la pantalla inicial limpia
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
  const inp = $('tRut');
  if (inp) {
    inp.addEventListener('input', (e) => {
      e.target.value = rutFormat(e.target.value);
      actualizarDisplayRutEnmascarado();
      registrarActividadTotem(Boolean(e.target.value));
    });
  }

  await cargarEstadoTotem();
  tickTotem();
  setInterval(tickTotem, 1000);

  window.onDemoReset = () => {
    resetearPantallaTotem();
    cargarEstadoTotem();
  };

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
    },
    onReservaExpirada: (payload) => {
      const r = payload?.reserva;
      if (r) {
        TotemState.totemSel = r._id;
        TotemState.totemMsg = {
          tipo: 'bad',
          t: 'Reserva fantasma detectada (Tolerancia > 15 min)',
          d: `${r.espacio_nombre} ${r.slot === 'DIA' ? '' : r.bloque?.inicio} de ${r.usuario_nombre}: liberada por el servidor y disponible en el catálogo.`
        };
        registrarActividadTotem(true);
        toast(
          'Liberada por Inasistencia (No-Show)',
          `${r.espacio_nombre} volvió al catálogo · +1 bloque recuperado`,
          'bad'
        );
      }
      cargarEstadoTotem();
    },
    onDemoReset: () => {
      resetearPantallaTotem();
      cargarEstadoTotem();
    }
  });
});
