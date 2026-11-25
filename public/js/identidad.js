/* =====================================================================
   ProviTech Solutions | Hub Providencia — Login Unificado con PIN de 6 Dígitos
   - Mismo login para Usuario Normal y Administrador Municipal
   - Oculta completamente las pestañas del portal antes de iniciar sesión
===================================================================== */

let currentUser = null;
let seccionPortalActual = 'reservar';

function switchAuthMode(mode) {
  const isLogin = mode === 'login';
  const btnLogin = $('btnTabLogin');
  const btnReg = $('btnTabRegistro');
  const panelLogin = $('authLoginPanel');
  const panelReg = $('authRegistroPanel');

  if (btnLogin && btnReg) {
    btnLogin.className = isLogin
      ? 'py-3 px-4 rounded-xl text-base font-extrabold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'py-3 px-4 rounded-xl text-base font-extrabold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
    btnReg.className = !isLogin
      ? 'py-3 px-4 rounded-xl text-base font-extrabold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'py-3 px-4 rounded-xl text-base font-extrabold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
  }

  if (panelLogin) panelLogin.classList.toggle('hidden', !isLogin);
  if (panelReg) panelReg.classList.toggle('hidden', isLogin);

  if (isLogin) {
    $('loginRut')?.focus();
  } else {
    $('fRut')?.focus();
    validarFormIdentidad();
  }
}

function actualizarVistaLineal() {
  const autenticado = Boolean(currentUser && currentUser.rut);
  $('authGateView')?.classList.toggle('hidden', autenticado);
  $('userPortalView')?.classList.toggle('hidden', !autenticado);

  const navLinks = $('userNavLinks');
  const headerUserBox = $('headerUserBox');

  if (navLinks) {
    navLinks.classList.toggle('hidden', !autenticado);
    navLinks.classList.toggle('flex', autenticado);
  }
  if (headerUserBox) {
    headerUserBox.classList.toggle('hidden', !autenticado);
    headerUserBox.classList.toggle('flex', autenticado);
  }

  if (autenticado) {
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
          ? 'px-4 py-2 rounded-xl text-sm sm:text-base font-bold transition bg-provi-500 text-navy-950 flex items-center gap-2'
          : 'px-4 py-2 rounded-xl text-sm sm:text-base font-bold transition text-navy-100 hover:text-white flex items-center gap-2';
    }
  });

  if (sec === 'historial') renderHistorialCompletoUI();
  else if (sec === 'credencial') renderCredencialGrandeUI();
}

/* ---- Inicio de Sesión con RUT + PIN de 6 dígitos (Usuario o Admin) ---- */
async function iniciarSesionConRut(ev) {
  if (ev) ev.preventDefault();
  const rut = ($('loginRut')?.value || '').trim();
  const pin = ($('loginPin')?.value || '').trim();

  if (!rutValid(rut)) {
    toast('RUT inválido', 'Verifica el dígito verificador.', 'warn');
    return;
  }
  if (!/^\d{6}$/.test(pin)) {
    toast('PIN inválido', 'Ingresa tu PIN de 6 números.', 'warn');
    return;
  }

  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ rut, pin })
    });

    // Si las credenciales pertenecen a un Administrador, redirigir directo al Panel Admin
    if (res.rol === 'admin') {
      try {
        sessionStorage.setItem('provitech_admin_pin', pin);
      } catch {}
      toast('Acceso Administrador', 'Redirigiendo al Panel Municipal…', 'ok');
      window.location.href = '/admin';
      return;
    }

    currentUser = res.usuario;
    CatalogoState.user = currentUser;
    setStoredRut(currentUser.rut);
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();
    toast('Bienvenido/a', currentUser.nombre, 'ok');
  } catch (err) {
    if (err.payload?.codigo === 'NO_REGISTRADO') {
      toast('Cuenta no registrada', 'Crea tu cuenta aquí.', 'info');
      switchAuthMode('registro');
      if ($('fRut')) $('fRut').value = rutFormat(rut);
      if ($('fPin')) $('fPin').value = pin;
      validarFormIdentidad();
    } else {
      toast('Error de acceso', err.message, 'bad');
    }
  }
}

async function loginDemoDirecto(rutDemo, pinDemo = '123456') {
  if ($('loginRut')) $('loginRut').value = rutDemo;
  if ($('loginPin')) $('loginPin').value = pinDemo;
  await iniciarSesionConRut();
}

/* ---- Registro de Nueva Cuenta con PIN de 6 números ---- */
function readFormValues() {
  return {
    rut: $('fRut') ? $('fRut').value.trim() : '',
    pin: $('fPin') ? $('fPin').value.trim() : '',
    nombre: $('fNombre') ? $('fNombre').value.trim() : '',
    correo: $('fCorreo') ? $('fCorreo').value.trim() : '',
    tipo: $('fTipo') ? $('fTipo').value : '',
    rubro: $('fRubro') ? $('fRubro').value : '',
    comuna: $('fComuna') ? $('fComuna').value : ''
  };
}

function validarFormIdentidad() {
  if (!$('fRut')) return false;
  const f = readFormValues();
  const v = {
    rut: rutValid(f.rut),
    pin: /^\d{6}$/.test(f.pin),
    nombre: f.nombre.split(/\s+/).filter(Boolean).length >= 2,
    correo: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(f.correo),
    tipo: Boolean(f.tipo),
    rubro: Boolean(f.rubro),
    comuna: Boolean(f.comuna)
  };
  const ok = Object.values(v).every(Boolean);
  if ($('btnReg')) $('btnReg').disabled = !ok;
  return ok;
}

function autofillIdentidad() {
  if ($('fRut')) $('fRut').value = '12.345.678-5';
  if ($('fPin')) $('fPin').value = '123456';
  if ($('fNombre')) $('fNombre').value = 'Camila Fuentes Rojas';
  if ($('fCorreo')) $('fCorreo').value = 'camila.fuentes@ejemplo.cl';
  if ($('fTipo')) $('fTipo').value = 'Emprendedor';
  if ($('fRubro')) $('fRubro').value = 'Tecnología y Software';
  if ($('fComuna')) $('fComuna').value = 'Providencia';
  validarFormIdentidad();
}

async function registrarIdentidad(ev) {
  if (ev) ev.preventDefault();
  if (!validarFormIdentidad()) return;

  const f = readFormValues();
  try {
    const data = await apiFetch('/api/usuarios', {
      method: 'POST',
      body: JSON.stringify({
        rut: f.rut,
        pin: f.pin,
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
    toast('¡Cuenta creada!', currentUser.nombre, 'ok');
  } catch (err) {
    toast('No se pudo registrar', err.message, 'bad');
  }
}

async function cargarSesionPorRut(rutInput, silencioso = false) {
  if (!rutInput || !rutValid(rutInput)) return null;
  try {
    const rut = rutFormat(rutInput);
    const data = await apiFetch(`/api/usuarios/${encodeURIComponent(rut)}`);
    if (data.usuario?.rol === 'admin' && !CatalogoState.modoTotem) {
      return null;
    }
    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    setStoredRut(currentUser.rut);
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();
    return currentUser;
  } catch {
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
  if ($('loginPin')) $('loginPin').value = '';
  switchAuthMode('login');
  actualizarVistaLineal();
}

/* ---- Credencial Digital QR ---- */
function buildCredencialCardHTML(grande = false) {
  if (!currentUser) return '';
  const f = currentUser;
  return `
  <div class="rounded-3xl overflow-hidden shadow-card bg-gradient-to-br from-navy-900 via-navy-800 to-provi-700 text-white p-6">
    <div class="flex items-center justify-between gap-3 mb-5">
      <div class="font-extrabold text-xl">Credencial QR · Hub Providencia</div>
      <span class="text-xs font-extrabold rounded-full px-3 py-1 border bg-emerald-400/20 text-emerald-200 border-emerald-300/40">
        Verificado
      </span>
    </div>

    <div class="flex flex-col sm:flex-row items-center gap-6">
      <button type="button" onclick="abrirModalQr()"
        class="${grande ? 'w-52 h-52' : 'w-28 h-28'} shrink-0 rounded-2xl bg-white p-3 shadow-md hover:scale-105 transition cursor-pointer">
        ${f.qr_svg || ''}
      </button>
      <div class="min-w-0 flex-1 text-center sm:text-left">
        <div class="font-extrabold text-2xl leading-tight">${esc(f.nombre)}</div>
        <div class="tabular text-provi-300 font-bold text-lg mt-1">${esc(f.rut)}</div>
        <div class="flex flex-wrap justify-center sm:justify-start gap-2 mt-3">
          ${[f.tipo_usuario, f.comuna]
            .filter(Boolean)
            .map((t) => `<span class="text-xs font-bold bg-white/10 border border-white/15 rounded-full px-3 py-1">${esc(t)}</span>`)
            .join('')}
        </div>
      </div>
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
      <button type="button" onclick="cerrarModalQr()" class="absolute right-4 top-4 w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-600">
        <i data-lucide="x" class="w-5 h-5"></i>
      </button>
      <h3 class="text-xl font-extrabold text-navy-900 mt-1">${esc(currentUser.nombre)}</h3>
      <div class="my-5 mx-auto w-64 h-64 p-3 rounded-2xl border-2 border-slate-200 bg-white">
        ${currentUser.qr_svg}
      </div>
      <button type="button" onclick="cerrarModalQr()" class="w-full rounded-2xl bg-navy-900 text-white font-extrabold py-3.5 text-base">
        Cerrar
      </button>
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
    });
  }

  const loginPin = $('loginPin');
  if (loginPin) {
    loginPin.addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    });
  }

  const regForm = $('regForm');
  if (regForm) {
    regForm.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'fRut') e.target.value = rutFormat(e.target.value);
      if (e.target && e.target.id === 'fPin') e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
      validarFormIdentidad();
    });
    regForm.addEventListener('change', () => validarFormIdentidad());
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
      if (currentUser) await cargarDisponibilidadCatalogo();
    },
    onDemoReset: () => {
      cerrarSesionPortal();
    }
  });
}
