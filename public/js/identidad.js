/* =====================================================================
   ProviTech Solutions | Hub Providencia — Flujo Lineal de Identidad Única
   Paso 1: Iniciar Sesión (con RUT) o Crear Cuenta (Registro único estandarizado)
   Paso 2: Portal Personal (Catálogo Inteligente, Historial de Reservas y Credencial QR)
===================================================================== */

let currentUser = null;
let seccionPortalActual = 'reservar'; // 'reservar' | 'historial' | 'credencial'

/* ---- Alternar entre "Iniciar Sesión" y "Crear Cuenta" ---- */
function switchAuthMode(mode) {
  const isLogin = mode === 'login';
  const btnLogin = $('btnTabLogin');
  const btnReg = $('btnTabRegistro');
  const panelLogin = $('authLoginPanel');
  const panelReg = $('authRegistroPanel');

  if (btnLogin && btnReg) {
    btnLogin.className = isLogin
      ? 'py-2.5 px-4 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'py-2.5 px-4 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
    btnReg.className = !isLogin
      ? 'py-2.5 px-4 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'py-2.5 px-4 rounded-xl text-sm font-bold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
  }

  if (panelLogin) panelLogin.classList.toggle('hidden', !isLogin);
  if (panelReg) panelReg.classList.toggle('hidden', isLogin);

  if (isLogin) {
    $('loginRut')?.focus();
  } else {
    $('fRut')?.focus();
    validarFormIdentidad(false);
  }
}

/* ---- Transición Lineal entre Pantalla de Acceso y Portal del Usuario ---- */
function actualizarVistaLineal() {
  const autenticado = Boolean(currentUser && currentUser.rut);
  $('authGateView')?.classList.toggle('hidden', autenticado);
  $('userPortalView')?.classList.toggle('hidden', !autenticado);

  const navLinks = $('userNavLinks');
  const navMobile = $('userNavMobile');
  const headerUserBox = $('headerUserBox');

  if (navLinks) {
    navLinks.classList.toggle('hidden', !autenticado);
    if (autenticado) navLinks.classList.add('md:flex');
  }
  if (navMobile) {
    navMobile.classList.toggle('hidden', !autenticado);
  }
  if (headerUserBox) {
    headerUserBox.classList.toggle('hidden', !autenticado);
    headerUserBox.classList.toggle('flex', autenticado);
  }

  if (autenticado) {
    const iniciales = currentUser.nombre
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase();

    if ($('portalAvatar')) $('portalAvatar').textContent = iniciales || 'HP';
    if ($('portalWelcomeName')) $('portalWelcomeName').textContent = `Hola, ${currentUser.nombre.split(' ')[0]}`;
    if ($('portalWelcomeMeta')) {
      $('portalWelcomeMeta').textContent = `${currentUser.rut} · ${currentUser.tipo_usuario || 'Usuario'} · ${currentUser.comuna || 'Providencia'} · ${currentUser.rubro || ''}`;
    }
    if ($('headerUserName')) $('headerUserName').textContent = currentUser.nombre.split(' ')[0];

    renderCredencialUI();
    renderCredencialGrandeUI();
    cambiarSeccionPortal(seccionPortalActual);
  }
  if (window.lucide) window.lucide.createIcons();
}

function cambiarSeccionPortal(sec) {
  seccionPortalActual = sec;
  ['reservar', 'historial', 'credencial'].forEach((s) => {
    const cap = s.charAt(0).toUpperCase() + s.slice(1);
    const viewEl = $('portalSec' + cap);
    if (viewEl) viewEl.classList.toggle('hidden', s !== sec);

    const btnEl = $('navBtn' + cap);
    if (btnEl) {
      btnEl.className =
        s === sec
          ? 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition bg-provi-500 text-navy-950 flex items-center gap-1.5'
          : 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition text-navy-100 hover:text-white flex items-center gap-1.5';
    }
  });

  document.querySelectorAll('[data-mob-nav]').forEach((btn) => {
    const on = btn.getAttribute('data-mob-nav') === sec;
    btn.className = on
      ? 'shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-provi-500 text-navy-950'
      : 'shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-navy-100';
  });

  if (sec === 'historial') {
    renderHistorialCompletoUI();
  } else if (sec === 'credencial') {
    renderCredencialGrandeUI();
  }
}

/* ---- Inicio de Sesión por RUT ---- */
async function iniciarSesionConRut(ev) {
  if (ev) ev.preventDefault();
  const inp = $('loginRut');
  const val = inp ? inp.value.trim() : '';

  if (!rutValid(val)) {
    toast('RUT inválido', 'Verifica los números y el dígito verificador.', 'warn');
    if ($('loginRutMsg')) {
      $('loginRutMsg').textContent = 'RUT inválido: el dígito verificador no coincide.';
      $('loginRutMsg').className = 'text-xs text-rose-600 mt-1.5';
    }
    return;
  }

  await cargarSesionPorRut(val, false);
}

async function loginDemoDirecto(rutDemo) {
  if ($('loginRut')) $('loginRut').value = rutDemo;
  await cargarSesionPorRut(rutDemo, false);
}

/* ---- Validación y Registro de Nueva Cuenta ---- */
function readFormValues() {
  return {
    rut: $('fRut') ? $('fRut').value.trim() : '',
    nombre: $('fNombre') ? $('fNombre').value.trim() : '',
    correo: $('fCorreo') ? $('fCorreo').value.trim() : '',
    tipo: $('fTipo') ? $('fTipo').value : '',
    rubro: $('fRubro') ? $('fRubro').value : '',
    comuna: $('fComuna') ? $('fComuna').value : ''
  };
}

function validarFormIdentidad(mostrar = true) {
  if (!$('fRut')) return false;
  const f = readFormValues();
  const v = {
    rut: rutValid(f.rut),
    nombre: f.nombre.split(/\s+/).filter(Boolean).length >= 2,
    correo: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.correo),
    tipo: Boolean(f.tipo),
    rubro: Boolean(f.rubro),
    comuna: Boolean(f.comuna)
  };

  if (mostrar) {
    const mR = $('fRutMsg');
    if (mR) {
      mR.className = 'text-[11px] mt-1 ' + (!f.rut ? 'text-slate-400' : v.rut ? 'text-emerald-600' : 'text-rose-600');
      mR.textContent = !f.rut
        ? 'Validación Módulo 11 en tiempo real.'
        : v.rut
          ? 'RUT válido ✓'
          : 'RUT inválido: revisa el dígito verificador';
    }
    if ($('fRutIcon')) {
      $('fRutIcon').innerHTML = !f.rut
        ? ''
        : `<i data-lucide="${v.rut ? 'circle-check' : 'circle-x'}" class="w-4 h-4 ${
            v.rut ? 'text-emerald-500' : 'text-rose-500'
          }"></i>`;
    }
  }

  const ok = Object.values(v).every(Boolean);
  if ($('btnReg')) $('btnReg').disabled = !ok;
  if ($('regHint')) {
    $('regHint').textContent = ok ? 'Todo listo para crear tu cuenta.' : 'Completa todos los campos para continuar.';
  }
  if (window.lucide) window.lucide.createIcons();
  return ok;
}

function autofillIdentidad() {
  if ($('fRut')) $('fRut').value = '12.345.678-5';
  if ($('fNombre')) $('fNombre').value = 'Camila Fuentes Rojas';
  if ($('fCorreo')) $('fCorreo').value = 'camila.fuentes@ejemplo.cl';
  if ($('fTipo')) $('fTipo').value = 'Emprendedor';
  if ($('fRubro')) $('fRubro').value = 'Tecnología y Software';
  if ($('fComuna')) $('fComuna').value = 'Providencia';
  validarFormIdentidad(true);
}

async function registrarIdentidad(ev) {
  if (ev) ev.preventDefault();
  if (!validarFormIdentidad(true)) return;

  const f = readFormValues();
  try {
    const data = await apiFetch('/api/usuarios', {
      method: 'POST',
      body: JSON.stringify({
        rut: f.rut,
        nombre: f.nombre,
        correo: f.correo,
        tipo_usuario: f.tipo,
        comuna: f.comuna,
        rubro: f.rubro
      })
    });

    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    setStoredRut(currentUser.rut);
    seccionPortalActual = 'reservar';
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();

    toast(
      data.esNuevo ? '¡Cuenta creada con éxito!' : '¡Bienvenido/a de vuelta!',
      'Tu Credencial Digital QR ya está activa para reservar y hacer check-in.',
      'ok'
    );
  } catch (err) {
    toast('No se pudo crear la cuenta', err.message, 'bad');
  }
}

async function cargarSesionPorRut(rutInput, silencioso = false) {
  if (!rutInput || !rutValid(rutInput)) {
    if (!silencioso) toast('RUT inválido', 'Verifica el número y dígito verificador.', 'warn');
    return null;
  }
  try {
    const rut = rutFormat(rutInput);
    const data = await apiFetch(`/api/usuarios/${encodeURIComponent(rut)}`);
    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    setStoredRut(currentUser.rut);
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();

    if (!silencioso) {
      toast('Sesión iniciada', `Hola, ${currentUser.nombre}.`, 'ok');
    }
    return currentUser;
  } catch (err) {
    if (!silencioso) {
      toast('RUT no registrado aún', 'Completa tus datos una sola vez para crear tu cuenta.', 'info');
      switchAuthMode('registro');
      if ($('fRut')) {
        $('fRut').value = rutFormat(rutInput);
        validarFormIdentidad(true);
      }
    }
    return null;
  }
}

function cerrarSesionPortal() {
  currentUser = null;
  CatalogoState.user = null;
  CatalogoState.misReservas = [];
  CatalogoState.miHistorial = [];
  setStoredRut('');
  if ($('regForm')) $('regForm').reset();
  if ($('loginRut')) $('loginRut').value = '';
  switchAuthMode('login');
  actualizarVistaLineal();
  toast('Sesión cerrada', 'Has salido de tu portal personal.', 'info');
}

/* ---- Renderizado de Credencial Digital QR ---- */
function buildCredencialCardHTML(grande = false) {
  if (!currentUser) return '';
  const f = currentUser;
  return `
  <div class="rounded-2xl overflow-hidden shadow-card bg-gradient-to-br from-navy-900 via-navy-800 to-provi-700 text-white">
    <div class="px-5 pt-5 flex items-start justify-between gap-3">
      <div>
        <div class="text-[11px] uppercase tracking-[.14em] text-provi-300 font-semibold">Credencial Digital · Identidad Única</div>
        <div class="font-bold text-lg leading-tight">Hub Providencia</div>
      </div>
      <span class="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-2.5 py-1 border bg-emerald-400/20 text-emerald-200 border-emerald-300/40">
        <i data-lucide="badge-check" class="w-3.5 h-3.5"></i> Verificado
      </span>
    </div>

    <div class="px-5 py-5 flex ${grande ? 'flex-col sm:flex-row' : ''} items-center gap-5">
      <button type="button" onclick="abrirModalQr()"
        title="Clic para ampliar QR"
        class="${grande ? 'w-44 h-44' : 'w-24 h-24'} shrink-0 rounded-2xl bg-white p-2.5 shadow-md hover:scale-105 transition cursor-pointer ring-2 ring-provi-300/50">
        ${f.qr_svg || ''}
      </button>
      <div class="min-w-0 flex-1 ${grande ? 'text-center sm:text-left' : ''}">
        <div class="font-bold ${grande ? 'text-xl' : 'text-base'} leading-tight break-words">${esc(f.nombre)}</div>
        <div class="tabular text-provi-300 font-semibold mt-0.5">${esc(f.rut)}</div>
        <div class="text-xs text-navy-100/80 mt-1 truncate">${esc(f.correo)}</div>
        <div class="flex flex-wrap ${grande ? 'justify-center sm:justify-start' : ''} gap-1.5 mt-2.5">
          ${[f.tipo_usuario, f.rubro, f.comuna]
            .filter(Boolean)
            .map((t) => `<span class="text-[11px] bg-white/10 border border-white/15 rounded-full px-2.5 py-0.5">${esc(t)}</span>`)
            .join('')}
        </div>
        ${
          grande
            ? `<div class="mt-4 flex flex-wrap gap-2 justify-center sm:justify-start">
                <button type="button" onclick="abrirModalQr()" class="rounded-xl bg-provi-500 hover:bg-provi-400 text-navy-950 font-bold text-xs px-4 py-2.5 flex items-center gap-1.5 transition">
                  <i data-lucide="maximize-2" class="w-4 h-4"></i> Ampliar para Tótem iPad
                </button>
                <a href="${f.qr_data_url}" download="credencial-qr-${rutClean(f.rut)}.png"
                  class="rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-4 py-2.5 flex items-center gap-1.5 transition">
                  <i data-lucide="download" class="w-4 h-4"></i> Descargar QR PNG
                </a>
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="px-5 py-2.5 bg-black/25 text-[11px] text-navy-100/85 flex items-center justify-between gap-2">
      <span class="flex items-center gap-1.5">
        <i data-lucide="shield-check" class="w-3.5 h-3.5 text-provi-300"></i>
        Token opaco (no expone tu RUT)
      </span>
      <span class="font-mono text-[10.5px] bg-white/10 px-2 py-0.5 rounded">${esc(f.qr_token)}</span>
    </div>
  </div>`;
}

function renderCredencialUI() {
  const el = $('credencial');
  if (!el) return;
  el.innerHTML = buildCredencialCardHTML(false);
  if (window.lucide) window.lucide.createIcons();
}

function renderCredencialGrandeUI() {
  const el = $('credencialGrande');
  if (!el) return;
  el.innerHTML = buildCredencialCardHTML(true);
  if (window.lucide) window.lucide.createIcons();
}

function abrirModalQr() {
  if (!currentUser) return;
  let modal = $('qrModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'qrModal';
    modal.className = 'fixed inset-0 z-50 bg-navy-950/80 backdrop-blur-sm grid place-items-center p-4';
    document.body.appendChild(modal);
  }
  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl text-center relative">
      <button type="button" onclick="cerrarModalQr()" class="absolute right-4 top-4 w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-600">
        <i data-lucide="x" class="w-5 h-5"></i>
      </button>
      <div class="text-xs font-bold uppercase tracking-wider text-provi-600">Credencial para Tótem iPad</div>
      <h3 class="text-lg font-bold text-navy-900 mt-1">${esc(currentUser.nombre)}</h3>
      <p class="text-xs text-slate-500 tabular">${esc(currentUser.rut_masked || rutMask(currentUser.rut))}</p>
      <div class="my-5 mx-auto w-60 h-60 p-3 rounded-2xl border-2 border-slate-200 bg-white shadow-inner">
        ${currentUser.qr_svg}
      </div>
      <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-200 text-xs">
        <div class="text-slate-400 font-medium">Token opaco codificado:</div>
        <div class="font-mono font-semibold text-navy-900 mt-0.5 select-all">${esc(currentUser.qr_token)}</div>
      </div>
      <p class="text-xs text-slate-500 mt-3">Presenta este QR frente a la cámara del iPad en recepción.</p>
      <div class="mt-4 flex gap-2">
        <a href="${currentUser.qr_data_url}" download="credencial-qr-${rutClean(currentUser.rut)}.png"
          class="flex-1 rounded-xl bg-provi-600 hover:bg-provi-700 text-white font-semibold py-2.5 text-xs flex items-center justify-center gap-1.5 transition">
          <i data-lucide="download" class="w-4 h-4"></i> Descargar PNG
        </a>
        <button type="button" onclick="cerrarModalQr()" class="flex-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-navy-900 font-semibold py-2.5 text-xs transition">
          Cerrar
        </button>
      </div>
    </div>`;
  if (window.lucide) window.lucide.createIcons();
}

function cerrarModalQr() {
  $('qrModal')?.classList.add('hidden');
}

async function initPortalUsuario() {
  const loginRut = $('loginRut');
  if (loginRut) {
    loginRut.addEventListener('input', (e) => {
      e.target.value = rutFormat(e.target.value);
      const ok = rutValid(e.target.value);
      if ($('loginRutIcon')) {
        $('loginRutIcon').innerHTML = !e.target.value
          ? ''
          : `<i data-lucide="${ok ? 'circle-check' : 'circle-x'}" class="w-5 h-5 ${
              ok ? 'text-emerald-500' : 'text-rose-400'
            }"></i>`;
      }
      if ($('loginRutMsg')) {
        $('loginRutMsg').className = 'text-xs mt-1.5 ' + (!e.target.value ? 'text-slate-400' : ok ? 'text-emerald-600' : 'text-slate-400');
        $('loginRutMsg').textContent = !e.target.value
          ? 'Ingresa tu RUT con dígito verificador.'
          : ok
            ? 'RUT válido · presiona Ingresar'
            : 'Continúa digitando tu RUT…';
      }
      if (window.lucide) window.lucide.createIcons();
    });
  }

  const regForm = $('regForm');
  if (regForm) {
    regForm.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'fRut') {
        e.target.value = rutFormat(e.target.value);
      }
      validarFormIdentidad(true);
    });
    regForm.addEventListener('change', () => validarFormIdentidad(true));
  }

  const storedRut = getStoredRut();
  if (storedRut && rutValid(storedRut)) {
    await cargarSesionPorRut(storedRut, true);
  } else {
    actualizarVistaLineal();
  }

  window.onDemoReset = () => {
    cerrarSesionPortal();
  };

  initRealtimeSocket({
    onStateChange: async () => {
      if (currentUser) {
        await cargarDisponibilidadCatalogo();
      }
    },
    onReservaExpirada: (payload) => {
      const r = payload?.reserva;
      if (r && currentUser && r.usuario_rut === currentUser.rut) {
        toast('Tu reserva expiró por No-Show (>15 min)', `${r.espacio_nombre} fue liberado automáticamente.`, 'bad');
      }
    },
    onCheckinConfirmado: (payload) => {
      const r = payload?.reserva;
      if (r && currentUser && r.usuario_rut === currentUser.rut) {
        toast('¡Tu Check-in fue confirmado!', `${r.espacio_nombre} → En Uso (Confirmado)`, 'ok');
      }
    },
    onDemoReset: () => {
      cerrarSesionPortal();
    }
  });
}
