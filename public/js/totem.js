/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador del Tótem iPad (/totem)
   - Pantalla inicial minimalista con 3 botones gigantes: RUT | Cámara QR | Crear Cuenta
   - Privacidad total: cada usuario ve ÚNICAMENTE sus propias reservas (máx. 30 días)
   - Acceso rápido 1-toque a Cowork (Entrar / Registrar Salida)
   - Recuperación real de clave por correo (código OTP de 6 dígitos)
===================================================================== */

const INACTIVIDAD_MAX_SEG = 35;

const TotemState = {
  vista: 'inicio', // 'inicio' | 'rut' | 'qr' | 'registro' | 'personal'
  tabPersonal: 'reservas', // 'reservas' | 'catalogo' | 'qr'
  campoActivo: 'rut', // 'rut' | 'pass'
  sessionToken: null, // qr_token del usuario autenticado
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

function togglePassVisibility(inputId, iconId) {
  const inp = $(inputId);
  if (!inp) return;
  const isPass = inp.type === 'password';
  inp.type = isPass ? 'text' : 'password';
  const ic = $(iconId);
  if (ic) {
    ic.setAttribute('data-lucide', isPass ? 'eye-off' : 'eye');
    if (window.lucide) window.lucide.createIcons();
  }
}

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
    registro: 'vistaRegistro',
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
    if ($('totemRutAlert')) $('totemRutAlert').innerHTML = '';
    setTimeout(() => $('tRut')?.focus(), 80);
  } else if (vista === 'qr') {
    iniciarCamaraQr();
  } else if (vista === 'registro') {
    setTimeout(() => $('trRut')?.focus(), 80);
  }

  if (window.lucide) window.lucide.createIcons();
}

function irPantallaInicioTotem() {
  if (TotemState.vista === 'personal') {
    cerrarSesionTotem();
    return;
  }
  if ($('tRut')) $('tRut').value = '';
  if ($('tPass')) $('tPass').value = '';
  if ($('totemRegForm')) $('totemRegForm').reset();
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
  currentUser = null;
  CatalogoState.user = null;
  setStoredRut('');
  if ($('tRut')) $('tRut').value = '';
  if ($('tPass')) $('tPass').value = '';
  if ($('totemRegForm')) $('totemRegForm').reset();
  abrirVistaTotem('inicio');
}

/* ---- Teclado táctil RUT / Clave ---- */
function cambiarCampoActivoTeclado() {
  TotemState.campoActivo = TotemState.campoActivo === 'rut' ? 'pass' : 'rut';
  const target = TotemState.campoActivo === 'rut' ? $('tRut') : $('tPass');
  target?.focus();
  registrarActividadTotem(true);
}

function teclaTotem(key) {
  registrarActividadTotem(true);
  if (TotemState.campoActivo === 'pass') {
    const inp = $('tPass');
    if (!inp) return;
    if (key === 'CLEAR') inp.value = '';
    else if (key === 'BACK') inp.value = inp.value.slice(0, -1);
    else if (inp.value.length < 32) inp.value += key;
    return;
  }

  const inp = $('tRut');
  if (!inp) return;
  let clean = rutClean(inp.value);
  if (key === 'CLEAR') clean = '';
  else if (key === 'BACK') clean = clean.slice(0, -1);
  else if (clean.length < 9) clean += key;
  inp.value = clean.length >= 2 ? rutFormat(clean) : clean;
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

  currentUser = data.usuario;
  CatalogoState.user = data.usuario;
  CatalogoState.modoTotem = true;

  if ($('personalNombre')) $('personalNombre').textContent = data.usuario.nombre;
  if ($('personalSub')) {
    $('personalSub').textContent = `${data.usuario.rut_masked || rutMask(data.usuario.rut)} · ${data.usuario.tipo_usuario}`;
  }

  abrirVistaTotem('personal');
  cambiarTabPersonal(TotemState.tabPersonal || 'reservas');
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
    if (TotemState.tabPersonal === 'catalogo') {
      await cargarDisponibilidadCatalogo();
    }
  } catch {
    // silencioso
  }
}

/* ---- Flujo 1: Login por RUT + Clave ---- */
async function autenticarRutTotem(ev) {
  if (ev) ev.preventDefault();
  registrarActividadTotem(true);
  const rut = ($('tRut')?.value || '').trim();
  const password = $('tPass')?.value || '';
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
    return;
  }
  if (password.length < 6) {
    showErr('Ingresa tu contraseña (mínimo 6 caracteres).');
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

    TotemState.tabPersonal = 'reservas';
    aplicarPayloadPersonal(data, {
      tipo: 'ok',
      t: `¡Hola, ${data.usuario.nombre.split(' ')[0]}!`,
      d: 'Aquí están tus reservas y tu acceso al Cowork.'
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
      statusEl.textContent = 'En iPad/Safari la cámara requiere HTTPS o app Xcode. Puedes usar el ingreso manual abajo.';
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
    TotemState.tabPersonal = 'reservas';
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
              class="touch-btn rounded-xl bg-white/10 hover:bg-provi-500 hover:text-navy-950 border border-white/15 px-3 py-2 text-xs font-bold transition">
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

/* ---- Flujo 3: Crear Cuenta Real + Correo ---- */
async function registrarUsuarioDesdeTotem(ev) {
  if (ev) ev.preventDefault();
  registrarActividadTotem(true);

  const payload = {
    rut: ($('trRut')?.value || '').trim(),
    password: $('trPass')?.value || '',
    nombre: ($('trNombre')?.value || '').trim(),
    correo: ($('trCorreo')?.value || '').trim(),
    tipo_usuario: $('trTipo')?.value || '',
    comuna: $('trComuna')?.value || '',
    rubro: $('trRubro')?.value || '',
    origen: 'totem_ipad'
  };

  if (!rutValid(payload.rut)) {
    toast('RUT inválido', 'Revisa el dígito verificador.', 'warn');
    return;
  }
  if (payload.password.length < 6) {
    toast('Contraseña corta', 'Usa al menos 6 caracteres.', 'warn');
    return;
  }
  if (!payload.nombre || !payload.correo || !payload.tipo_usuario || !payload.comuna || !payload.rubro) {
    toast('Faltan campos', 'Completa todos los datos para crear tu cuenta.', 'warn');
    return;
  }

  const btn = $('btnTotemRegSubmit');
  if (btn) btn.disabled = true;

  try {
    const res = await apiFetch('/api/usuarios', {
      method: 'POST',
      body: JSON.stringify(payload)
    });

    // Entrar directo a su vista personal (Mis Reservas)
    const personalData = await apiFetch('/api/totem/auth/qr', {
      method: 'POST',
      body: JSON.stringify({ qr_token: res.usuario.qr_token })
    });

    const mailDetalle = res.email?.entregadoSmtpReal
      ? `Enviamos tu bienvenida y QR a ${payload.correo}`
      : `Correo de bienvenida generado para ${payload.correo}`;

    toast('¡Cuenta creada!', mailDetalle, 'ok', res.email?.previewUrl || null, 'Abrir correo enviado');

    TotemState.tabPersonal = 'reservas';
    aplicarPayloadPersonal(personalData, {
      tipo: 'ok',
      t: '¡Bienvenido/a a Hub Providencia!',
      d: mailDetalle,
      linkUrl: res.email?.previewUrl || null
    });
  } catch (err) {
    toast('No se pudo crear cuenta', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---- Flujo 4: Vista Personal Privada (Mis Reservas + Cowork + Catálogo + Mi QR) ---- */
function cambiarTabPersonal(tab) {
  TotemState.tabPersonal = tab;
  registrarActividadTotem(true);

  const tabs = ['reservas', 'catalogo', 'qr'];
  tabs.forEach((t) => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    $('panelPers' + cap)?.classList.toggle('hidden', t !== tab);
    const btn = $('tabPers' + cap);
    if (btn) {
      btn.className =
        t === tab
          ? 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition bg-provi-500 text-navy-950'
          : 'touch-btn px-5 py-2.5 rounded-xl text-base font-extrabold flex items-center gap-2 transition text-white hover:bg-white/10';
    }
  });

  if (tab === 'catalogo') {
    CatalogoState.modoTotem = true;
    CatalogoState.user = TotemState.usuario;
    cargarDisponibilidadCatalogo();
  } else if (tab === 'qr') {
    renderMiQrTotem();
  } else {
    renderVistaPersonal();
  }
  if (window.lucide) window.lucide.createIcons();
}

function renderVistaPersonal() {
  const fbEl = $('totemFeedbackBanner');
  const cwEl = $('totemCoworkCard');
  const resEl = $('misReservasTotemLista');
  const histEl = $('miHistorial30dLista');

  // 1. Feedback Banner
  if (fbEl) {
    const f = TotemState.feedback;
    fbEl.innerHTML = f
      ? `<div class="rounded-2xl border-2 p-4 flex items-center justify-between gap-3 ${
          f.tipo === 'ok'
            ? 'bg-emerald-400/15 border-emerald-300/40'
            : f.tipo === 'bad'
              ? 'bg-rose-500/20 border-rose-400/40'
              : 'bg-white/10 border-white/20'
        }">
          <div class="flex items-center gap-3 min-w-0">
            <i data-lucide="${f.tipo === 'ok' ? 'circle-check-big' : f.tipo === 'bad' ? 'alert-triangle' : 'info'}"
              class="w-7 h-7 shrink-0 ${f.tipo === 'ok' ? 'text-emerald-300' : f.tipo === 'bad' ? 'text-rose-300' : 'text-provi-300'}"></i>
            <div class="min-w-0">
              <div class="font-black text-lg leading-tight">${esc(f.t)}</div>
              <div class="text-sm text-white/80 font-semibold">${esc(f.d)}</div>
            </div>
          </div>
          ${
            f.linkUrl
              ? `<a href="${esc(f.linkUrl)}" target="_blank" rel="noopener" class="shrink-0 rounded-xl bg-white/15 hover:bg-white/25 px-3.5 py-2 text-xs font-extrabold text-provi-200">Ver correo ↗</a>`
              : ''
          }
        </div>`
      : '';
  }

  // 2. Tarjeta Cowork (Entrar o Registrar Salida en 1 toque)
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
            class="touch-btn rounded-2xl bg-provi-500 hover:bg-provi-400 disabled:opacity-40 text-navy-950 font-black px-7 py-4 text-xl flex items-center gap-2.5 shadow-lg">
            <i data-lucide="log-in" class="w-6 h-6"></i>
            <span>Entrar al Cowork</span>
          </button>
        </div>`;
    }
  }

  // 3. Mis Reservas Activas (Hoy + Próximas) — SOLO del usuario autenticado
  if (resEl) {
    const now = serverNow();
    const hoyStr = dateKey();
    const visibles = [
      ...TotemState.reservasHoy.filter((r) => ['pendiente_checkin', 'en_uso', 'agendada'].includes(r.estado)),
      ...TotemState.reservasFuturas
    ];

    if (!visibles.length) {
      resEl.innerHTML = `
        <div class="rounded-3xl border-2 border-dashed border-white/15 bg-white/[0.03] p-8 text-center space-y-4">
          <i data-lucide="calendar-x" class="w-12 h-12 text-white/30 mx-auto"></i>
          <div class="text-xl font-extrabold text-white/80">No tienes reservas de salas pendientes hoy</div>
          <button type="button" onclick="cambiarTabPersonal('catalogo')"
            class="touch-btn rounded-2xl bg-provi-500 hover:bg-provi-400 text-navy-950 font-black px-6 py-3.5 text-lg inline-flex items-center gap-2">
            <i data-lucide="calendar-plus" class="w-5 h-5"></i>
            <span>Reservar Sala o Laboratorio</span>
          </button>
        </div>`;
    } else {
      resEl.innerHTML = visibles
        .map((r) => {
          const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
          const esPend = r.estado === 'pendiente_checkin';
          const esUso = r.estado === 'en_uso';
          const rem = esPend && r.deadline_ts ? Math.max(0, r.deadline_ts - now) : 0;
          const horario = r.slot === 'DIA' ? '09:00 – 18:00' : `${r.bloque?.inicio} – ${r.bloque?.fin}`;

          return `
            <div class="rounded-3xl border-2 p-5 flex flex-wrap items-center justify-between gap-4 ${
              esPend
                ? 'bg-amber-400/10 border-amber-300/50'
                : esUso
                  ? 'bg-emerald-400/10 border-emerald-400/50'
                  : 'bg-white/5 border-white/15'
            }">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-2.5">
                  <span class="text-2xl font-black text-white">${esc(r.espacio_nombre)}</span>
                  <span class="inline-flex items-center gap-1.5 text-xs font-extrabold border rounded-full px-3 py-1 ${e.dark}">
                    <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>
                    ${esc(e.txt)}
                  </span>
                </div>
                <div class="text-base font-bold text-provi-200 tabular mt-1">
                  ${r.fecha === hoyStr ? 'Hoy' : fechaCorta(r.fecha)} · ${esc(horario)}
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-3">
                ${
                  esPend
                    ? `<div class="text-right pr-2">
                        <div class="text-xs font-bold text-amber-200/80 uppercase">Tolerancia</div>
                        <div class="text-3xl font-black tabular ${rem < 3 * 60000 ? 'text-rose-300' : 'text-amber-200'}"
                          data-totem-timer="${r._id}" data-deadline-ts="${r.deadline_ts}">${fmtTimer(rem)}</div>
                      </div>
                      <button type="button" onclick="confirmarMiReservaTotem('${r._id}')"
                        class="touch-btn rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-black px-6 py-4 text-lg flex items-center gap-2 shadow-lg">
                        <i data-lucide="circle-check-big" class="w-6 h-6"></i>
                        <span>Confirmar</span>
                      </button>
                      <button type="button" onclick="liberarMiReservaTotem('${r._id}')"
                        class="touch-btn rounded-2xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-extrabold px-5 py-4 text-lg flex items-center gap-2">
                        <i data-lucide="x" class="w-5 h-5"></i>
                        <span>Liberar</span>
                      </button>`
                    : esUso
                      ? `<button type="button" onclick="liberarMiReservaTotem('${r._id}', true)"
                          class="touch-btn rounded-2xl bg-amber-400 hover:bg-amber-300 text-navy-950 font-black px-6 py-4 text-lg flex items-center gap-2 shadow">
                          <i data-lucide="log-out" class="w-5 h-5"></i>
                          <span>Registrar Salida</span>
                        </button>`
                      : `<button type="button" onclick="liberarMiReservaTotem('${r._id}')"
                          class="touch-btn rounded-2xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-100 font-extrabold px-5 py-3.5 text-base flex items-center gap-2">
                          <i data-lucide="trash-2" class="w-5 h-5"></i>
                          <span>Liberar</span>
                        </button>`
                }
              </div>
            </div>`;
        })
        .join('');
    }
  }

  // 4. Historial 30 días (pasadas / completadas / no-show / canceladas)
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

function renderMiQrTotem() {
  const el = $('totemMiQrCard');
  if (!el || !TotemState.usuario) return;
  const u = TotemState.usuario;
  el.innerHTML = `
    <div class="rounded-3xl bg-white text-navy-900 p-7 shadow-2xl text-center space-y-4">
      <div class="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider bg-provi-50 text-provi-700 border border-provi-100 rounded-full px-3.5 py-1">
        <i data-lucide="badge-check" class="w-4 h-4"></i> Credencial Personal QR
      </div>
      <div class="text-2xl font-black">${esc(u.nombre)}</div>
      <div class="mx-auto w-60 h-60 p-3 rounded-2xl border-2 border-slate-200 bg-white">
        ${u.qr_svg || ''}
      </div>
      <div class="text-sm font-bold text-slate-500">Escanea este QR en la cámara para entrar directo</div>
    </div>`;
  if (window.lucide) window.lucide.createIcons();
}

/* ---- Acciones personales: Confirmar Check-in / Liberar / Cowork ---- */
async function confirmarMiReservaTotem(reservaId) {
  registrarActividadTotem(true);
  try {
    const res = await apiFetch('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: reservaId, metodo: 'totem_usuario' })
    });
    TotemState.feedback = {
      tipo: 'ok',
      t: '¡Check-in confirmado!',
      d: `${res.reserva.espacio_nombre} ya está en uso.`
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
      d: `${res.reserva.espacio_nombre} quedó disponible.`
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

/* ---- Recuperación Real de Contraseña desde Tótem ---- */
function abrirModalRecuperarTotem() {
  registrarActividadTotem(true);
  $('modalRecuperarTotem')?.classList.remove('hidden');
  $('recTotemStep1')?.classList.remove('hidden');
  $('recTotemStep2')?.classList.add('hidden');
  if ($('recTotemId')) $('recTotemId').value = ($('tRut')?.value || '').trim();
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
      info.innerHTML = `Enviamos un código de 6 dígitos a <strong>${esc(res.correo_enmascarado)}</strong>.${
        res.email?.previewUrl
          ? ` <a href="${esc(res.email.previewUrl)}" target="_blank" rel="noopener" class="underline text-provi-700 ml-1">Ver correo ↗</a>`
          : ''
      }`;
    }
    toast('Código enviado', `Revisa ${res.correo_enmascarado}`, 'ok', res.email?.previewUrl || null, 'Ver correo');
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
  const nueva_clave = $('recTotemNuevaPass')?.value || '';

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
    if ($('tPass')) $('tPass').value = '';
  } catch (err) {
    toast('Error de verificación', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---- Reloj + Temporizadores + Inactividad ---- */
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
  CatalogoState.modoTotem = true;

  ['tRut', 'trRut'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener('input', (e) => {
        e.target.value = rutFormat(e.target.value);
        registrarActividadTotem(true);
      });
    }
  });

  if ($('recTotemCodigo')) {
    $('recTotemCodigo').addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    });
  }

  // Reiniciar contador de inactividad ante cualquier toque en la pantalla
  ['pointerdown', 'keydown'].forEach((evt) => {
    document.addEventListener(evt, () => {
      if (TotemState.vista !== 'inicio') registrarActividadTotem(true);
    });
  });

  window.onReservaChanged = async () => {
    registrarActividadTotem(true);
    TotemState.tabPersonal = 'reservas';
    await refrescarSesionPersonal();
    cambiarTabPersonal('reservas');
  };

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
