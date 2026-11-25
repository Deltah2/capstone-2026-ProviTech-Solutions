/* =====================================================================
   ProviTech Solutions | Hub Providencia — Módulo Identidad Única (ClaveÚnica / Registro)
   - Validación de RUT Módulo 11 en tiempo real + validación en servidor
   - Generación de Credencial Digital con QR Real basado en token opaco (qr_token)
   - Recuperación de sesión por RUT y sincronización en vivo con Catálogo
===================================================================== */

let currentUser = null;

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

function populateFormFromUser(u) {
  if (!u || !$('fRut')) return;
  $('fRut').value = u.rut || '';
  $('fNombre').value = u.nombre || '';
  $('fCorreo').value = u.correo || '';
  $('fTipo').value = u.tipo_usuario || u.tipo || '';
  $('fRubro').value = u.rubro || '';
  $('fComuna').value = u.comuna || '';
  $('fRut').readOnly = true;
  $('fRut').classList.add('bg-slate-50', 'text-slate-500');
  if ($('btnRegTxt')) $('btnRegTxt').textContent = 'Identidad activa · Guardar cambios';
  if ($('btnCambiarUsuario')) $('btnCambiarUsuario').classList.remove('hidden');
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
    const marca = (inp, msg, ok, vacio, txtOk, txtBad) => {
      if (!inp || !msg) return;
      inp.classList.remove('border-emerald-500', 'border-rose-400', 'border-slate-300');
      inp.classList.add(vacio ? 'border-slate-300' : ok ? 'border-emerald-500' : 'border-rose-400');
      msg.className = 'text-xs mt-1 ' + (vacio ? 'text-slate-400' : ok ? 'text-emerald-600' : 'text-rose-600');
      msg.innerHTML = vacio ? msg.dataset.def || '&nbsp;' : ok ? txtOk : txtBad;
    };

    const mR = $('fRutMsg');
    if (mR) mR.dataset.def = mR.dataset.def || mR.innerHTML;
    marca(
      $('fRut'),
      mR,
      v.rut,
      !f.rut,
      'RUT válido · dígito verificador correcto (Módulo 11)',
      rutClean(f.rut).length < 8 ? 'RUT incompleto' : 'RUT inválido: el dígito verificador no coincide'
    );
    if ($('fRutIcon')) {
      $('fRutIcon').innerHTML = !f.rut
        ? ''
        : `<i data-lucide="${v.rut ? 'circle-check' : 'circle-x'}" class="w-5 h-5 ${
            v.rut ? 'text-emerald-500' : 'text-rose-500'
          }"></i>`;
    }
    marca($('fNombre'), $('fNombreMsg'), v.nombre, !f.nombre, 'Nombre completo ✓', 'Ingresa nombre y apellido');
    marca($('fCorreo'), $('fCorreoMsg'), v.correo, !f.correo, 'Correo válido ✓', 'Formato de correo inválido');
  }

  const ok = Object.values(v).every(Boolean);
  if ($('btnReg')) $('btnReg').disabled = !ok;
  if ($('regHint')) {
    $('regHint').textContent = currentUser
      ? 'Identidad verificada en MongoDB. Puedes actualizar tu perfil o reservar.'
      : ok
        ? 'Todo listo para crear tu credencial con QR real.'
        : 'Completa todos los campos estandarizados para continuar.';
  }
  if (window.lucide) window.lucide.createIcons();
  return ok;
}

function previewQrPlaceholder() {
  return `<div class="w-full h-full grid place-items-center text-navy-900/30">
    <i data-lucide="qr-code" class="w-12 h-12"></i>
  </div>`;
}

function renderCredencialUI() {
  const container = $('credencial');
  if (!container) return;

  const f = currentUser
    ? {
        rut: currentUser.rut,
        nombre: currentUser.nombre,
        correo: currentUser.correo,
        tipo: currentUser.tipo_usuario || currentUser.tipo,
        rubro: currentUser.rubro,
        comuna: currentUser.comuna
      }
    : readFormValues();

  const ver = Boolean(currentUser);
  const qrHtml = ver && currentUser.qr_svg ? currentUser.qr_svg : previewQrPlaceholder();
  const tokenDisplay = ver && currentUser.qr_token ? currentUser.qr_token : 'Token opaco pendiente';

  container.innerHTML = `
  <div id="credCard" class="rounded-2xl overflow-hidden shadow-card bg-gradient-to-br from-navy-900 via-navy-800 to-provi-700 text-white">
    <div class="px-5 pt-5 flex items-start justify-between gap-3">
      <div>
        <div class="text-[11px] uppercase tracking-[.14em] text-provi-300 font-semibold">Credencial Digital · ClaveÚnica Municipal</div>
        <div class="font-bold text-lg leading-tight">Hub Providencia</div>
      </div>
      <span class="shrink-0 inline-flex items-center gap-1.5 text-xs font-semibold rounded-full px-2.5 py-1 border ${
        ver
          ? 'bg-emerald-400/20 text-emerald-200 border-emerald-300/40'
          : 'bg-white/10 text-navy-100 border-white/20'
      }">
        <i data-lucide="${ver ? 'badge-check' : 'circle-dashed'}" class="w-3.5 h-3.5"></i>
        ${ver ? 'Usuario Verificado' : 'Pendiente de registro'}
      </span>
    </div>

    <div class="px-5 py-5 flex items-center gap-4">
      <button type="button" ${ver ? 'onclick="abrirModalQr()"' : 'disabled'}
        title="${ver ? 'Clic para ampliar QR para escaneo en Tótem iPad' : 'Registra tu identidad para generar el QR real'}"
        class="w-28 h-28 shrink-0 rounded-xl bg-white p-2 shadow-md transition ${
          ver ? 'hover:scale-105 cursor-pointer ring-2 ring-provi-300/50' : 'opacity-40 cursor-default'
        }">
        ${qrHtml}
      </button>
      <div class="min-w-0 flex-1">
        <div class="font-bold text-lg leading-tight break-words">${
          esc(f.nombre) || '<span class="opacity-40">Nombre completo</span>'
        }</div>
        <div class="tabular text-provi-300 font-semibold mt-0.5">${
          esc(f.rut) || '<span class="opacity-40">RUT</span>'
        }</div>
        <div class="text-xs text-navy-100/80 mt-1.5 truncate">${
          esc(f.correo) || '<span class="opacity-40">correo@…</span>'
        }</div>
        <div class="flex flex-wrap gap-1.5 mt-2">
          ${
            [f.tipo, f.rubro, f.comuna]
              .filter(Boolean)
              .map((t) => `<span class="text-[11px] bg-white/10 border border-white/15 rounded-full px-2 py-0.5">${esc(t)}</span>`)
              .join('') || '<span class="text-[11px] opacity-40">Tipo · Rubro · Comuna</span>'
          }
        </div>
      </div>
    </div>

    <div class="px-5 py-2.5 bg-black/25 text-[11px] text-navy-100/85 flex flex-wrap items-center justify-between gap-2">
      <span class="flex items-center gap-1.5">
        <i data-lucide="shield-lock" class="w-3.5 h-3.5 text-provi-300"></i>
        QR con token opaco (protege tu RUT)
      </span>
      <div class="flex items-center gap-2">
        <span class="font-mono text-[10.5px] bg-white/10 px-2 py-0.5 rounded">${esc(tokenDisplay)}</span>
        ${
          ver
            ? `<button type="button" onclick="abrirModalQr()" class="text-provi-300 hover:text-white font-semibold underline">Ampliar QR</button>`
            : ''
        }
      </div>
    </div>
  </div>`;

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
        <div class="text-slate-400 font-medium">Token opaco codificado en el QR:</div>
        <div class="font-mono font-semibold text-navy-900 mt-0.5 select-all">${esc(currentUser.qr_token)}</div>
      </div>
      <p class="text-xs text-slate-500 mt-3">Acerca este código QR a la cámara del iPad en <strong>/totem</strong> para confirmar tu asistencia.</p>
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
  const modal = $('qrModal');
  if (modal) modal.classList.add('hidden');
}

function autofillIdentidad() {
  if (!currentUser && $('fRut')) {
    $('fRut').value = '12.345.678-5';
  }
  if ($('fNombre')) $('fNombre').value = 'Camila Fuentes Rojas';
  if ($('fCorreo')) $('fCorreo').value = 'camila.fuentes@ejemplo.cl';
  if ($('fTipo')) $('fTipo').value = 'Emprendedor';
  if ($('fRubro')) $('fRubro').value = 'Tecnología y Software';
  if ($('fComuna')) $('fComuna').value = 'Providencia';
  onIdentidadFormInput();
}

function limpiarSesionUsuario() {
  currentUser = null;
  CatalogoState.user = null;
  setStoredRut('');
  if ($('regForm')) $('regForm').reset();
  if ($('fRut')) {
    $('fRut').readOnly = false;
    $('fRut').classList.remove('bg-slate-50', 'text-slate-500');
  }
  if ($('btnRegTxt')) $('btnRegTxt').textContent = 'Crear mi Identidad Única';
  if ($('btnCambiarUsuario')) $('btnCambiarUsuario').classList.add('hidden');
  validarFormIdentidad(false);
  renderCredencialUI();
  renderAppHeader({ activePage: window.CURRENT_PAGE || 'identidad', pendingCount: CatalogoState.pendientesGlobalCount, userSession: null });
  cargarDisponibilidadCatalogo();
  toast('Sesión cerrada', 'Puedes registrar un nuevo usuario o ingresar con otro RUT.', 'info');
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
    populateFormFromUser(currentUser);
    validarFormIdentidad(true);
    renderCredencialUI();
    renderAppHeader({
      activePage: window.CURRENT_PAGE || 'identidad',
      pendingCount: CatalogoState.pendientesGlobalCount,
      userSession: currentUser
    });
    await cargarDisponibilidadCatalogo();
    if (!silencioso) {
      toast('Identidad cargada', `Bienvenido/a de vuelta, ${currentUser.nombre}.`, 'ok');
    }
    return currentUser;
  } catch (err) {
    if (!silencioso) {
      toast('RUT no registrado aún', 'Completa el formulario para crear tu Identidad Única.', 'info');
      if ($('fRut') && !currentUser) {
        $('fRut').value = rutFormat(rutInput);
        onIdentidadFormInput();
      }
    }
    return null;
  }
}

async function buscarRutExistentePrompt() {
  const inputEl = $('loginRutInput');
  const val = inputEl ? inputEl.value.trim() : '';
  if (!rutValid(val)) {
    toast('RUT inválido', 'Ingresa un RUT chileno válido (ej. 15.234.876-K).', 'warn');
    return;
  }
  await cargarSesionPorRut(val, false);
}

function onIdentidadFormInput(e) {
  if (e && e.target && e.target.id === 'fRut' && !currentUser) {
    $('fRut').value = rutFormat($('fRut').value);
  }
  validarFormIdentidad(true);
  if (!currentUser) {
    renderCredencialUI();
  }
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
    populateFormFromUser(currentUser);
    validarFormIdentidad(true);
    renderCredencialUI();
    renderAppHeader({
      activePage: window.CURRENT_PAGE || 'identidad',
      pendingCount: CatalogoState.pendientesGlobalCount,
      userSession: currentUser
    });
    await cargarDisponibilidadCatalogo();

    const c = $('credCard');
    if (c) c.classList.add('flash');

    if (data.esNuevo) {
      toast('Identidad Única creada en MongoDB', 'Credencial con QR opaco generada. Ya puedes reservar espacios.', 'ok');
    } else {
      toast('Perfil actualizado', 'Tus datos estandarizados se guardaron en MongoDB.', 'ok');
    }
  } catch (err) {
    toast('Error en el registro', err.message, 'bad');
  }
}

async function initPortalUsuario(pageId = 'identidad') {
  window.CURRENT_PAGE = pageId;

  const regForm = $('regForm');
  if (regForm) {
    regForm.addEventListener('input', onIdentidadFormInput);
    regForm.addEventListener('change', onIdentidadFormInput);
  }

  const loginRutInput = $('loginRutInput');
  if (loginRutInput) {
    loginRutInput.addEventListener('input', (e) => {
      e.target.value = rutFormat(e.target.value);
    });
  }

  // Restaurar sesión guardada si existe
  const storedRut = getStoredRut();
  if (storedRut && rutValid(storedRut)) {
    await cargarSesionPorRut(storedRut, true);
  } else {
    validarFormIdentidad(false);
    renderCredencialUI();
    await cargarDisponibilidadCatalogo();
  }

  renderAppHeader({
    activePage: pageId,
    pendingCount: CatalogoState.pendientesGlobalCount,
    userSession: currentUser
  });

  window.onDemoReset = () => {
    limpiarSesionUsuario();
  };

  initRealtimeSocket({
    onStateChange: async () => {
      if (currentUser) {
        await cargarSesionPorRut(currentUser.rut, true);
      } else {
        await cargarDisponibilidadCatalogo();
      }
      renderAppHeader({
        activePage: pageId,
        pendingCount: CatalogoState.pendientesGlobalCount,
        userSession: currentUser
      });
    },
    onReservaExpirada: (payload) => {
      const r = payload?.reserva;
      if (r) {
        toast(
          'Bloque liberado por Inasistencia (No-Show)',
          `${r.espacio_nombre} (${r.slot === 'DIA' ? 'Pase diario' : r.bloque?.inicio}) volvió al catálogo en vivo.`,
          'bad'
        );
      }
    },
    onCheckinConfirmado: (payload) => {
      const r = payload?.reserva;
      if (r && currentUser && r.usuario_rut === currentUser.rut) {
        toast('¡Tu Check-in fue confirmado!', `${r.espacio_nombre} → En Uso (Confirmado)`, 'ok');
      }
    },
    onDemoReset: () => {
      limpiarSesionUsuario();
    }
  });
}
