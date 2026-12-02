/* =====================================================================
   ProviTech Solutions | Hub Providencia — Portal Web Usuario
   - Login con RUT o Correo + Contraseña segura (scrypt)
   - Recuperación real de contraseña con código OTP por correo electrónico
   - Registro real con notificación automática por correo + Credencial QR
   - Banner Cowork en vivo (entrada/salida desde celular)
===================================================================== */

let currentUser = null;
let seccionPortalActual = 'reservar';
let recWebIdentificador = '';

function togglePassWeb(inputId, iconId) {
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
  const umayorPill = $('headerUmayorPill');
  if (umayorPill) {
    umayorPill.classList.toggle('md:flex', !autenticado);
  }

  if (autenticado) {
    if ($('headerUserName')) $('headerUserName').textContent = currentUser.nombre.split(' ')[0];
    renderCredencialUI();
    renderCredencialGrandeUI();
    renderPortalCoworkBanner();
    cambiarSeccionPortal(seccionPortalActual);
  }
  if (window.lucide) window.lucide.createIcons();
}

function renderPortalCoworkBanner() {
  const el = $('portalCoworkBanner');
  if (!el || !currentUser) return;
  const act = CatalogoState.visitaCoworkActiva || currentUser.visita_cowork_activa;
  if (!act) {
    el.innerHTML = '';
    return;
  }
  const mins = minutosDesde(act.hora_entrada);
  el.innerHTML = `
    <div class="rounded-2xl bg-gradient-to-r from-emerald-600 to-provi-600 text-white p-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 shadow-md">
      <div class="flex items-center gap-3">
        <div class="w-11 h-11 rounded-xl bg-white/15 grid place-items-center shrink-0">
          <i data-lucide="laptop" class="w-6 h-6"></i>
        </div>
        <div>
          <div class="text-xs font-extrabold uppercase tracking-wider text-emerald-100">Estadía activa en Cowork</div>
          <div class="text-lg font-extrabold tabular">Ingresaste a las ${fmtHoraIso(act.hora_entrada)} · ${fmtDuracion(mins)}</div>
        </div>
      </div>
      <button type="button" onclick="registrarSalidaCoworkWeb()"
        class="rounded-xl bg-white text-navy-900 hover:bg-amber-100 font-extrabold px-5 py-2.5 text-sm flex items-center gap-2 transition shadow">
        <i data-lucide="log-out" class="w-4 h-4"></i>
        <span>Registrar Salida</span>
      </button>
    </div>`;
  if (window.lucide) window.lucide.createIcons();
}

async function registrarSalidaCoworkWeb() {
  const act = CatalogoState.visitaCoworkActiva || currentUser?.visita_cowork_activa;
  if (!act) return;
  try {
    const res = await apiFetch('/api/cowork/salida', {
      method: 'POST',
      body: JSON.stringify({ visita_id: act._id, metodo: 'portal_web_salida' })
    });
    CatalogoState.visitaCoworkActiva = null;
    if (currentUser) currentUser.visita_cowork_activa = null;
    renderPortalCoworkBanner();
    await cargarDisponibilidadCatalogo();
    toast('¡Salida registrada!', `Estuviste ${fmtDuracion(res.visita.duracion_min)} en el Cowork.`, 'ok');
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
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
          ? 'px-4 py-2 rounded-lg text-sm font-bold transition bg-navy-900 text-white flex items-center gap-2 shadow-sm'
          : 'px-4 py-2 rounded-lg text-sm font-bold transition text-white/90 hover:bg-white/15 flex items-center gap-2';
    }
  });

  if (sec === 'historial') renderHistorialCompletoUI();
  else if (sec === 'credencial') renderCredencialGrandeUI();
  if (window.lucide) window.lucide.createIcons();
}

/* ---- Inicio de Sesión (RUT o Correo + Contraseña) ---- */
async function iniciarSesionConRut(ev) {
  if (ev) ev.preventDefault();
  const identificador = ($('loginRut')?.value || '').trim();
  const password = $('loginPin')?.value || '';

  if (!identificador) {
    toast('Ingresa tu RUT o correo', '', 'warn');
    return;
  }
  if (!identificador.includes('@') && !rutValid(identificador)) {
    toast('RUT inválido', 'Verifica el dígito verificador.', 'warn');
    return;
  }
  if (password.length < 6) {
    toast('Contraseña inválida', 'Debe tener al menos 6 caracteres.', 'warn');
    return;
  }

  try {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identificador, password })
    });

    if (res.rol === 'admin') {
      try {
        sessionStorage.setItem('provitech_admin_pin', password);
      } catch {}
      toast('Acceso Administrador', 'Abriendo Panel Municipal…', 'ok');
      window.location.href = '/admin';
      return;
    }

    currentUser = res.usuario;
    CatalogoState.user = currentUser;
    CatalogoState.visitaCoworkActiva = currentUser.visita_cowork_activa || null;
    setStoredRut(currentUser.rut);
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();
    toast('Bienvenido/a', currentUser.nombre, 'ok');
  } catch (err) {
    if (err.payload?.codigo === 'NO_REGISTRADO') {
      toast('Cuenta no registrada', 'Crea tu cuenta aquí.', 'info');
      switchAuthMode('registro');
      if (!identificador.includes('@') && $('fRut')) $('fRut').value = rutFormat(identificador);
      if (identificador.includes('@') && $('fCorreo')) $('fCorreo').value = identificador;
      validarFormIdentidad();
    } else {
      toast('Error de acceso', err.message, 'bad');
    }
  }
}

async function loginDemoDirecto(rutDemo, passDemo = '123456') {
  if ($('loginRut')) $('loginRut').value = rutDemo;
  if ($('loginPin')) $('loginPin').value = passDemo;
  await iniciarSesionConRut();
}

/* ---- Registro de Cuenta Real + Correo ---- */
function readFormValues() {
  return {
    rut: $('fRut') ? $('fRut').value.trim() : '',
    password: $('fPin') ? $('fPin').value : '',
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
    password: f.password.length >= 6,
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

async function registrarIdentidad(ev) {
  if (ev) ev.preventDefault();
  if (!validarFormIdentidad()) return;

  const f = readFormValues();
  const btn = $('btnReg');
  if (btn) btn.disabled = true;

  try {
    const data = await apiFetch('/api/usuarios', {
      method: 'POST',
      body: JSON.stringify({
        rut: f.rut,
        password: f.password,
        nombre: f.nombre,
        correo: f.correo,
        tipo_usuario: f.tipo,
        comuna: f.comuna,
        rubro: f.rubro,
        origen: 'portal_web'
      })
    });

    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    CatalogoState.visitaCoworkActiva = null;
    setStoredRut(currentUser.rut);
    seccionPortalActual = 'reservar';
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();

    const mailTxt = data.email?.entregadoSmtpReal
      ? `Enviamos la confirmación y tu QR a ${f.correo}`
      : `Correo de bienvenida emitido para ${f.correo}`;
    toast('¡Cuenta creada!', mailTxt, 'ok', data.email?.previewUrl || null, 'Ver correo enviado');
  } catch (err) {
    toast('No se pudo registrar', err.message, 'bad');
  } finally {
    validarFormIdentidad();
  }
}

/* ---- Recuperación Real de Contraseña (Código OTP al Correo) ---- */
function abrirModalRecuperarWeb() {
  $('modalRecuperarWeb')?.classList.remove('hidden');
  $('recWebStep1')?.classList.remove('hidden');
  $('recWebStep2')?.classList.add('hidden');
  if ($('recWebId')) $('recWebId').value = ($('loginRut')?.value || '').trim();
  if ($('recWebCodigo')) $('recWebCodigo').value = '';
  if ($('recWebNuevaPass')) $('recWebNuevaPass').value = '';
  if (window.lucide) window.lucide.createIcons();
}

function cerrarModalRecuperarWeb() {
  $('modalRecuperarWeb')?.classList.add('hidden');
}

async function solicitarCodigoWeb(ev) {
  if (ev) ev.preventDefault();
  const identificador = ($('recWebId')?.value || '').trim();
  if (!identificador) return;

  const btn = $('btnRecWebEnviar');
  if (btn) btn.disabled = true;

  try {
    const res = await apiFetch('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ identificador })
    });
    recWebIdentificador = identificador;
    $('recWebStep1')?.classList.add('hidden');
    $('recWebStep2')?.classList.remove('hidden');
    const info = $('recWebInfoCorreo');
    if (info) {
      info.innerHTML = `Enviamos un código de 6 dígitos a <strong>${esc(res.correo_enmascarado)}</strong>.${
        res.email?.previewUrl
          ? ` <a href="${esc(res.email.previewUrl)}" target="_blank" rel="noopener" class="underline text-provi-700 ml-1">Ver correo ↗</a>`
          : ''
      }`;
    }
    toast('Código enviado', `Revisa ${res.correo_enmascarado}`, 'ok', res.email?.previewUrl || null, 'Abrir correo');
  } catch (err) {
    toast('No se pudo enviar', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function confirmarResetWeb(ev) {
  if (ev) ev.preventDefault();
  const codigo = ($('recWebCodigo')?.value || '').trim();
  const nueva_clave = $('recWebNuevaPass')?.value || '';

  const btn = $('btnRecWebGuardar');
  if (btn) btn.disabled = true;

  try {
    const res = await apiFetch('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        identificador: recWebIdentificador,
        codigo,
        nueva_clave
      })
    });
    toast('¡Contraseña actualizada!', res.mensaje, 'ok');
    cerrarModalRecuperarWeb();
    if ($('loginPin')) $('loginPin').value = '';
  } catch (err) {
    toast('No se pudo restablecer', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function cargarSesionPorRut(rutInput) {
  if (!rutInput || !rutValid(rutInput)) return null;
  try {
    const rut = rutFormat(rutInput);
    const data = await apiFetch(`/api/usuarios/${encodeURIComponent(rut)}`);
    if (data.usuario?.rol === 'admin' && !CatalogoState.modoTotem) {
      return null;
    }
    currentUser = data.usuario;
    CatalogoState.user = currentUser;
    CatalogoState.visitaCoworkActiva = currentUser.visita_cowork_activa || null;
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
  CatalogoState.visitaCoworkActiva = null;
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
        <div class="text-xs text-white/75 mt-1">${esc(f.correo || '')}</div>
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
      // Solo formatear como RUT si no están escribiendo un correo electrónico
      if (!e.target.value.includes('@') && !/[a-jl-zA-JL-Z]/.test(e.target.value)) {
        e.target.value = rutFormat(e.target.value);
      }
    });
  }

  const regForm = $('regForm');
  if (regForm) {
    regForm.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'fRut') e.target.value = rutFormat(e.target.value);
      validarFormIdentidad();
    });
    regForm.addEventListener('change', () => validarFormIdentidad());
  }

  if ($('recWebCodigo')) {
    $('recWebCodigo').addEventListener('input', (e) => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
    });
  }

  const storedRut = getStoredRut();
  if (storedRut && rutValid(storedRut)) {
    await cargarSesionPorRut(storedRut);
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
        renderPortalCoworkBanner();
      }
    },
    onDemoReset: () => {
      cerrarSesionPortal();
    }
  });
}
