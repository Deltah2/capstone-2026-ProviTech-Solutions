/* =====================================================================
   ProviTech Solutions | Hub Providencia — Portal Web & Móvil Usuario
   - Clave numérica de 6 dígitos (teclado numérico rápido en iPhone/Android)
   - Recuperación real con código OTP de 6 dígitos al correo
   - Descarga directa de Credencial QR como imagen PNG institucional
   - Navegación móvil inferior fija estilo app en navegador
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
      ? 'touch-btn py-3 px-3 rounded-xl text-sm sm:text-base font-extrabold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'touch-btn py-3 px-3 rounded-xl text-sm sm:text-base font-extrabold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
    btnReg.className = !isLogin
      ? 'touch-btn py-3 px-3 rounded-xl text-sm sm:text-base font-extrabold transition flex items-center justify-center gap-2 bg-navy-900 text-white shadow-sm'
      : 'touch-btn py-3 px-3 rounded-xl text-sm sm:text-base font-extrabold transition flex items-center justify-center gap-2 text-slate-600 hover:text-navy-900';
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
  const mobileNav = $('mobileBottomNav');
  const headerUserBox = $('headerUserBox');
  const umayorPill = $('headerUmayorPill');

  if (navLinks) {
    navLinks.classList.toggle('md:flex', autenticado);
  }
  if (mobileNav) {
    mobileNav.classList.toggle('hidden', !autenticado);
  }
  if (headerUserBox) {
    headerUserBox.classList.toggle('hidden', !autenticado);
    headerUserBox.classList.toggle('flex', autenticado);
  }
  if (umayorPill) {
    umayorPill.classList.toggle('md:flex', !autenticado);
  }

  if (autenticado) {
    if ($('headerUserName')) $('headerUserName').textContent = currentUser.nombre.split(' ')[0];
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
          <div class="text-base sm:text-lg font-extrabold tabular">Ingresaste ${fmtHoraIso(act.hora_entrada)} · ${fmtDuracion(mins)}</div>
        </div>
      </div>
      <button type="button" onclick="registrarSalidaCoworkWeb()"
        class="touch-btn rounded-xl bg-white text-navy-900 hover:bg-amber-100 font-extrabold px-4 py-2.5 text-sm flex items-center gap-2 transition shadow">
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

    const mobBtn = $('mobNav' + cap);
    if (mobBtn) {
      mobBtn.className =
        s === sec
          ? 'touch-btn relative flex flex-col items-center justify-center gap-0.5 text-provi-600 font-extrabold text-[11px]'
          : 'touch-btn relative flex flex-col items-center justify-center gap-0.5 text-slate-400 font-bold text-[11px]';
    }
  });

  if (sec === 'historial') renderHistorialCompletoUI();
  else if (sec === 'credencial') renderCredencialGrandeUI();
  if (window.lucide) window.lucide.createIcons();
}

/* ---- Inicio de Sesión (RUT o Correo + Clave Numérica 6 dígitos) ---- */
async function iniciarSesionConRut(ev) {
  if (ev) ev.preventDefault();
  const identificador = ($('loginRut')?.value || '').trim();
  const password = ($('loginPin')?.value || '').trim();

  if (!identificador) {
    toast('Ingresa tu RUT o correo', '', 'warn');
    return;
  }
  if (!identificador.includes('@') && !rutValid(identificador)) {
    toast('RUT inválido', 'Verifica el dígito verificador.', 'warn');
    return;
  }
  if (!/^\d{6}$/.test(password)) {
    toast('Clave inválida', 'Ingresa tu clave numérica de 6 dígitos.', 'warn');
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

/* ---- Registro de Cuenta Real (Clave Numérica 6 dígitos + Correo + QR) ---- */
function readFormValues() {
  return {
    rut: $('fRut') ? $('fRut').value.trim() : '',
    password: $('fPin') ? $('fPin').value.trim() : '',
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
    password: /^\d{6}$/.test(f.password),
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
    seccionPortalActual = 'credencial';
    actualizarVistaLineal();
    await cargarDisponibilidadCatalogo();

    const mailTxt = data.email?.entregadoSmtpReal
      ? `Enviamos tu bienvenida y QR a ${f.correo}`
      : `Cuenta creada. Puedes descargar tu QR aquí mismo.`;
    toast('¡Cuenta creada!', mailTxt, 'ok', data.email?.previewUrl || null, 'Ver correo prueba');
  } catch (err) {
    toast('No se pudo registrar', err.message, 'bad');
  } finally {
    validarFormIdentidad();
  }
}

/* ---- Recuperación Real de Clave Numérica ---- */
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
      if (res.email?.entregadoSmtpReal) {
        info.innerHTML = `Enviamos un código de 6 dígitos a <strong>${esc(res.correo_enmascarado)}</strong>. Revisa tu bandeja de entrada o spam.`;
      } else {
        info.innerHTML = `<strong>Modo pruebas (SMTP aún no configurado):</strong> Para que llegue directo a Hotmail/Gmail, configura SMTP en <em>Admin → Sistema</em>.
          ${
            res.email?.previewUrl
              ? `<br><a href="${esc(res.email.previewUrl)}" target="_blank" rel="noopener" class="inline-block mt-1.5 underline text-provi-700 font-black">Abrir correo de prueba para ver tu código ↗</a>`
              : ''
          }`;
      }
    }
    toast(
      'Código generado',
      res.email?.entregadoSmtpReal ? `Enviado a ${res.correo_enmascarado}` : 'Abre el correo de prueba para ver tu código',
      'ok',
      res.email?.previewUrl || null,
      'Abrir correo'
    );
  } catch (err) {
    toast('No se pudo enviar', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function confirmarResetWeb(ev) {
  if (ev) ev.preventDefault();
  const codigo = ($('recWebCodigo')?.value || '').trim();
  const nueva_clave = ($('recWebNuevaPass')?.value || '').trim();

  if (!/^\d{6}$/.test(nueva_clave)) {
    toast('Clave inválida', 'La nueva clave debe ser solo numérica de 6 dígitos.', 'warn');
    return;
  }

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
    toast('¡Clave actualizada!', res.mensaje, 'ok');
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
    if (data.usuario?.rol === 'admin') {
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

/* ---- Credencial Digital QR + DESCARGA EN PNG DE ALTA CALIDAD ---- */
function buildCredencialCardHTML() {
  if (!currentUser) return '';
  const f = currentUser;
  return `
  <div class="rounded-3xl overflow-hidden shadow-card bg-white border border-slate-200/90">
    <div class="bg-provi-500 text-white px-6 py-5 flex items-center justify-between gap-3">
      <div>
        <div class="text-[11px] font-extrabold uppercase tracking-wider text-white/85">Hub Providencia</div>
        <div class="font-black text-xl leading-tight">Tu Credencial QR</div>
      </div>
      <span class="text-xs font-extrabold rounded-full px-3 py-1 bg-navy-900 text-white">
        Verificado
      </span>
    </div>

    <div class="p-6 text-center space-y-4">
      <button type="button" onclick="abrirModalQr()"
        class="mx-auto w-60 h-60 rounded-2xl bg-white p-3.5 border-2 border-slate-200 shadow-sm hover:scale-[1.02] transition cursor-pointer grid place-items-center">
        ${f.qr_svg || ''}
      </button>

      <div>
        <div class="font-black text-2xl text-navy-900 leading-tight">${esc(f.nombre)}</div>
        <div class="tabular text-provi-700 font-extrabold text-base mt-1">${esc(f.rut)}</div>
        <div class="text-xs text-slate-400 mt-0.5">${esc(f.correo || '')}</div>
      </div>

      <div class="grid sm:grid-cols-2 gap-2.5 pt-2">
        <button type="button" onclick="descargarMiQrPng()"
          class="touch-btn w-full rounded-xl bg-provi-500 hover:bg-provi-600 text-white font-extrabold py-3.5 px-4 text-sm sm:text-base flex items-center justify-center gap-2 shadow-md transition">
          <i data-lucide="download" class="w-5 h-5"></i>
          <span>Descargar QR (PNG)</span>
        </button>
        <button type="button" onclick="abrirModalQr()"
          class="touch-btn w-full rounded-xl bg-navy-900 hover:bg-navy-800 text-white font-extrabold py-3.5 px-4 text-sm sm:text-base flex items-center justify-center gap-2 transition">
          <i data-lucide="maximize-2" class="w-4 h-4 text-provi-300"></i>
          <span>Ampliar Pantalla</span>
        </button>
      </div>

      <div class="text-xs font-semibold text-slate-400">
        Guarda tu QR en tu galería para escanearlo al instante en la cámara del Tótem.
      </div>
    </div>
  </div>`;
}

function renderCredencialGrandeUI() {
  const el = $('credencialGrande');
  if (!el) return;
  el.innerHTML = buildCredencialCardHTML();
  if (window.lucide) window.lucide.createIcons();
}

function descargarMiQrPng() {
  if (!currentUser || !currentUser.qr_data_url) {
    toast('QR no disponible', '', 'warn');
    return;
  }

  const qrImg = new Image();
  qrImg.onload = () => {
    const W = 760;
    const H = 980;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Fondo blanco limpio
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Cabecera azul-turquesa Providencia
    ctx.fillStyle = '#339AB9';
    ctx.fillRect(0, 0, W, 165);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 22px Montserrat, Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('MUNICIPALIDAD DE PROVIDENCIA', W / 2, 62);

    ctx.font = '900 40px Montserrat, Inter, sans-serif';
    ctx.fillText('HUB PROVIDENCIA', W / 2, 118);

    // Marco suave y QR nítido centrado
    const qrSize = 500;
    const qrX = (W - qrSize) / 2;
    const qrY = 205;
    ctx.strokeStyle = '#D4ECF4';
    ctx.lineWidth = 6;
    ctx.strokeRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);

    // Nombre y RUT enmascarado
    ctx.fillStyle = '#1E252B';
    ctx.font = '800 32px Montserrat, Inter, sans-serif';
    ctx.fillText(currentUser.nombre, W / 2, 785);

    ctx.fillStyle = '#26829F';
    ctx.font = '700 26px Inter, monospace';
    ctx.fillText(currentUser.rut_masked || rutMask(currentUser.rut), W / 2, 830);

    // Pie instructivo
    ctx.fillStyle = '#1E252B';
    ctx.fillRect(0, H - 86, W, 86);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 21px Inter, sans-serif';
    ctx.fillText('Presenta este QR en la cámara del Tótem al llegar al Hub', W / 2, H - 36);

    const safeName = String(currentUser.nombre || 'usuario')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const link = document.createElement('a');
    link.download = `QR-HubProvidencia-${safeName}.png`;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast('¡QR descargado!', 'Guardado como imagen PNG lista para el Tótem.', 'ok');
  };
  qrImg.src = currentUser.qr_data_url;
}

function abrirModalQr() {
  if (!currentUser) return;
  let modal = $('qrModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'qrModal';
    modal.className = 'fixed inset-0 z-50 bg-navy-950/85 backdrop-blur-sm grid place-items-center p-4';
    document.body.appendChild(modal);
  }
  modal.classList.remove('hidden');
  modal.innerHTML = `
    <div class="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl text-center relative space-y-4">
      <button type="button" onclick="cerrarModalQr()" class="absolute right-4 top-4 w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-600">
        <i data-lucide="x" class="w-5 h-5"></i>
      </button>
      <h3 class="text-xl font-black text-navy-900 mt-1">${esc(currentUser.nombre)}</h3>
      <div class="mx-auto w-64 h-64 p-3 rounded-2xl border-2 border-slate-200 bg-white">
        ${currentUser.qr_svg}
      </div>
      <div class="grid grid-cols-2 gap-2.5">
        <button type="button" onclick="descargarMiQrPng()" class="touch-btn rounded-xl bg-provi-500 text-white font-extrabold py-3 text-sm flex items-center justify-center gap-1.5">
          <i data-lucide="download" class="w-4 h-4"></i> Descargar
        </button>
        <button type="button" onclick="cerrarModalQr()" class="touch-btn rounded-xl bg-navy-900 text-white font-extrabold py-3 text-sm">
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
      if (!e.target.value.includes('@') && !/[a-jl-zA-JL-Z]/.test(e.target.value)) {
        e.target.value = rutFormat(e.target.value);
      }
    });
  }

  // Solo números (6 dígitos) en claves y códigos
  ['loginPin', 'fPin', 'recWebCodigo', 'recWebNuevaPass'].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener('input', (e) => {
        e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
        if (id === 'fPin') validarFormIdentidad();
      });
    }
  });

  const regForm = $('regForm');
  if (regForm) {
    regForm.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'fRut') e.target.value = rutFormat(e.target.value);
      validarFormIdentidad();
    });
    regForm.addEventListener('change', () => validarFormIdentidad());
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
