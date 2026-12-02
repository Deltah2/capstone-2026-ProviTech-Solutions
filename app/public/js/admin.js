/* =====================================================================
   ProviTech Solutions | Hub Providencia — Panel Admin Municipal (/admin)
   - Control visual en tiempo real de Salas y Laboratorios (ocupación, salidas, bloqueos)
   - Control en vivo del Cowork (aforo real, entradas, salidas 1-clic, cierre de jornada)
   - Estadísticas diarias por espacio + flujo mensual (6 meses) + horario punta + perfiles + CSV
   - Trazabilidad completa (timeline de eventos + bitácora en vivo)
   - Configuración y auditoría de correo SMTP real + Retención 30 días + Inspector NoSQL
===================================================================== */

const STORAGE_PIN_KEY = 'provitech_admin_pin';

const AdminState = {
  pin: '',
  autenticado: false,
  tabActual: 'envivo', // 'envivo' | 'estadisticas' | 'trazabilidad' | 'usuarios' | 'sistema'
  subTabTraz: 'reservas', // 'reservas' | 'bitacora'
  jsonTab: 'reservas_trazabilidad',
  dashboardData: null,
  camarasLive: {}, // { [espacio_id]: meta + ultimo frame }
  camaraActivaEspacio: null,
  charts: {
    diario: null,
    mensual: null,
    horas: null,
    perfiles: null
  }
};

function getSavedPin() {
  try {
    return sessionStorage.getItem(STORAGE_PIN_KEY) || '';
  } catch {
    return '';
  }
}

function savePin(pin) {
  try {
    if (pin) sessionStorage.setItem(STORAGE_PIN_KEY, pin);
    else sessionStorage.removeItem(STORAGE_PIN_KEY);
  } catch {}
}

function cambiarTabAdmin(tab) {
  AdminState.tabActual = tab;
  const tabs = ['envivo', 'estadisticas', 'trazabilidad', 'usuarios', 'sistema'];
  tabs.forEach((t) => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    $('admView' + cap)?.classList.toggle('hidden', t !== tab);
    const btn = $('admTab' + cap);
    if (btn) {
      btn.className =
        t === tab
          ? 'touch-btn px-4 py-2.5 rounded-xl text-sm font-extrabold transition bg-navy-900 text-white flex items-center gap-2'
          : 'touch-btn px-4 py-2.5 rounded-xl text-sm font-extrabold transition text-slate-600 hover:bg-slate-100 flex items-center gap-2';
    }
  });

  if (tab === 'estadisticas' && AdminState.dashboardData) {
    setTimeout(() => renderChartsAdmin(AdminState.dashboardData.estadisticas), 30);
  }
  if (tab === 'trazabilidad') renderTrazabilidadView();
  if (tab === 'usuarios') renderTablaUsuariosAdmin();
  if (tab === 'sistema') renderSistemaView();
  if (window.lucide) window.lucide.createIcons();
}

function cambiarSubTabTraz(sub) {
  AdminState.subTabTraz = sub;
  const esRes = sub === 'reservas';
  if ($('subTabRes')) {
    $('subTabRes').className = esRes
      ? 'px-4 py-2 rounded-lg text-xs font-extrabold bg-navy-900 text-white flex items-center gap-1.5'
      : 'px-4 py-2 rounded-lg text-xs font-extrabold text-slate-600 flex items-center gap-1.5';
  }
  if ($('subTabBit')) {
    $('subTabBit').className = !esRes
      ? 'px-4 py-2 rounded-lg text-xs font-extrabold bg-navy-900 text-white flex items-center gap-1.5'
      : 'px-4 py-2 rounded-lg text-xs font-extrabold text-slate-600 flex items-center gap-1.5';
  }
  $('trazFiltrosBox')?.classList.toggle('hidden', !esRes);
  $('admTablaReservas')?.classList.toggle('hidden', !esRes);
  $('admBitacoraVivo')?.classList.toggle('hidden', esRes);
  renderTrazabilidadView();
}

function autocompletarPinDemo() {
  if ($('pinInput')) {
    $('pinInput').value = '2026';
    autenticarPin();
  }
}

async function autenticarPin(ev) {
  if (ev) ev.preventDefault();
  const pin = ($('pinInput')?.value || '').trim();
  const errEl = $('pinError');

  if (!pin) {
    if (errEl) {
      errEl.textContent = 'Ingresa el PIN administrativo.';
      errEl.classList.remove('hidden');
    }
    return;
  }

  try {
    await apiFetch('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ pin })
    });
    if (errEl) errEl.classList.add('hidden');
    AdminState.pin = pin;
    AdminState.autenticado = true;
    savePin(pin);

    $('pinGate')?.classList.add('hidden');
    $('adminDashboard')?.classList.remove('hidden');
    ['btnAdminQrPortal', 'btnAdminReset', 'btnAdminLock'].forEach((id) => {
      $(id)?.classList.remove('hidden');
      $(id)?.classList.add('inline-flex');
    });

    await cargarDashboardAdmin();
  } catch (err) {
    if (errEl) {
      errEl.textContent = err.message || 'PIN incorrecto.';
      errEl.classList.remove('hidden');
    }
    toast('Acceso denegado', err.message, 'bad');
  }
}

function cerrarSesionAdmin() {
  AdminState.pin = '';
  AdminState.autenticado = false;
  savePin('');
  if ($('pinInput')) $('pinInput').value = '';
  $('adminDashboard')?.classList.add('hidden');
  $('pinGate')?.classList.remove('hidden');
  ['btnAdminQrPortal', 'btnAdminReset', 'btnAdminLock'].forEach((id) => $(id)?.classList.add('hidden'));
}

async function cargarDashboardAdmin() {
  if (!AdminState.autenticado || !AdminState.pin) return;
  try {
    const data = await apiFetch('/api/admin/dashboard', {
      headers: { 'x-admin-pin': AdminState.pin }
    });
    AdminState.dashboardData = data;
    renderDashboardAdminUI();
  } catch (err) {
    if (err.status === 401) cerrarSesionAdmin();
  }
}

/* ---- Render Principal ---- */
function renderDashboardAdminUI() {
  const data = AdminState.dashboardData;
  if (!data) return;

  const k = data.kpis;
  const cols = data.colecciones || {};

  if ($('admCountReservas')) $('admCountReservas').textContent = String((cols.reservas_trazabilidad || []).length);
  if ($('admCountUsuarios')) $('admCountUsuarios').textContent = String(k.usuariosTotal ?? (cols.usuarios || []).length);

  // Botón Modo Demo
  const btnDemo = $('btnToggleDemoMode');
  const dotDemo = $('dotDemoMode');
  const txtDemo = $('txtDemoMode');
  if (btnDemo && dotDemo && txtDemo) {
    if (data.demoMode) {
      btnDemo.className = 'rounded-xl border px-3.5 py-2 text-xs font-bold flex items-center gap-2 transition bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 animate-pulse';
      txtDemo.textContent = 'Modo Demo';
    } else {
      btnDemo.className = 'rounded-xl border px-3.5 py-2 text-xs font-bold flex items-center gap-2 transition bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
      txtDemo.textContent = 'Horario Real';
    }
  }

  // 4 KPIs Visuales (Minimalistas: Ícono grande + Número gigante + Etiqueta corta)
  const kpiCard = (ic, bg, tit, val, badge = '') => `
    <div class="bg-white rounded-3xl shadow-card border border-slate-200/75 p-5 flex items-center gap-4">
      <div class="w-14 h-14 rounded-2xl grid place-items-center shrink-0 ${bg}">
        <i data-lucide="${ic}" class="w-7 h-7"></i>
      </div>
      <div class="min-w-0">
        <div class="text-xs font-bold text-slate-400 uppercase tracking-wider truncate">${esc(tit)}</div>
        <div class="text-3xl font-black text-navy-900 tabular leading-tight mt-0.5">${esc(val)}</div>
        ${badge ? `<div class="text-xs font-bold text-slate-500 mt-0.5 truncate">${esc(badge)}</div>` : ''}
      </div>
    </div>`;

  if ($('kpis')) {
    $('kpis').innerHTML =
      kpiCard('footprints', 'bg-provi-50 text-provi-700', 'Personas Hoy', String(k.personasTotalHoy), `Salas: ${k.personasSalasHoy} · Cowork: ${k.coworkEntradasHoy}`) +
      kpiCard('laptop', 'bg-emerald-50 text-emerald-700', 'Cowork Ahora', `${k.coworkDentroAhora}/${k.coworkCapacidad}`, k.coworkPromedioMin ? `Prom. ${fmtDuracion(k.coworkPromedioMin)}` : 'Uso libre') +
      kpiCard('door-open', 'bg-rose-50 text-rose-600', 'Salas En Uso', `${k.salasOcupadasAhora}/${k.salasTotal}`, k.pendientesAhora ? `${k.pendientesAhora} esperando` : 'Al día') +
      kpiCard('calendar-range', 'bg-navy-50 text-navy-800', 'Flujo Mes', String(k.flujoMesActual), `Asistencia ${Math.round(k.tasaAsistenciaPct)}%`);
  }

  renderSalasEnVivo(data.salasEnVivo || []);
  renderCoworkEnVivo(data.coworkEnVivo || {});
  if (Array.isArray(data.camarasEnVivo)) {
    data.camarasEnVivo.forEach((c) => {
      AdminState.camarasLive[c.espacio_id] = { ...(AdminState.camarasLive[c.espacio_id] || {}), ...c };
      if (!AdminState.camaraActivaEspacio) AdminState.camaraActivaEspacio = c.espacio_id;
    });
  }
  renderCamaraAdminPanel();

  if (AdminState.tabActual === 'estadisticas') {
    renderChartsAdmin(data.estadisticas);
  }
  if (AdminState.tabActual === 'trazabilidad') {
    renderTrazabilidadView();
  }
  if (AdminState.tabActual === 'usuarios') {
    renderTablaUsuariosAdmin();
  }
  if (AdminState.tabActual === 'sistema') {
    renderSistemaView();
  }

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Vista 1A: Mapa Visual de Salas y Laboratorios en Tiempo Real ---- */
function renderSalasEnVivo(salas) {
  const grid = $('salasEnVivoGrid');
  if (!grid) return;

  const soloSalas = salas.filter((s) => s.espacio_id !== 'cowork');
  const now = serverNow();

  grid.innerHTML = soloSalas
    .map((s) => {
      const cfg = {
        libre: {
          border: 'border-emerald-200 bg-white',
          iconBg: 'bg-emerald-50 text-emerald-600',
          dot: 'bg-emerald-500',
          badge: 'bg-emerald-100 text-emerald-800',
          label: 'Libre'
        },
        ocupada: {
          border: 'border-rose-300 bg-rose-50/30',
          iconBg: 'bg-rose-100 text-rose-600',
          dot: 'bg-rose-500 animate-pulse',
          badge: 'bg-rose-100 text-rose-800',
          label: 'Ocupada'
        },
        pendiente: {
          border: 'border-amber-300 bg-amber-50/40',
          iconBg: 'bg-amber-100 text-amber-700',
          dot: 'bg-amber-500 animate-pulse',
          badge: 'bg-amber-100 text-amber-800',
          label: 'Esperando'
        },
        bloqueada: {
          border: 'border-slate-300 bg-slate-100/70',
          iconBg: 'bg-slate-200 text-slate-600',
          dot: 'bg-slate-500',
          badge: 'bg-slate-200 text-slate-700',
          label: 'Bloqueada'
        }
      }[s.estado_vivo] || {
        border: 'border-slate-200 bg-white',
        iconBg: 'bg-slate-100 text-slate-600',
        dot: 'bg-slate-400',
        badge: 'bg-slate-100 text-slate-700',
        label: 'Libre'
      };

      let cuerpoEstado = `<div class="text-xs font-bold text-slate-400 py-1">Disponible ahora</div>`;
      let acciones = '';

      if (s.estado_vivo === 'bloqueada') {
        cuerpoEstado = `<div class="text-xs font-bold text-slate-600 truncate">${esc(s.motivo_bloqueo || 'En mantenimiento')}</div>`;
      } else if (s.ocupante_actual) {
        const occ = s.ocupante_actual;
        const mins = occ.confirmado_en ? minutosDesde(occ.confirmado_en, now) : 0;
        cuerpoEstado = `
          <div class="rounded-2xl bg-white border border-rose-200/80 p-3 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="font-extrabold text-sm text-navy-900 truncate">${esc(occ.usuario_nombre)}</div>
              <div class="text-xs font-bold text-slate-500 tabular">${esc(occ.inicio)}–${esc(occ.fin)} · ${fmtDuracion(mins)}</div>
            </div>
            <button type="button" onclick="adminFinalizarSala('${occ.reserva_id}')"
              class="touch-btn shrink-0 rounded-xl bg-amber-500 hover:bg-amber-400 text-white font-extrabold px-3 py-2 text-xs flex items-center gap-1">
              <i data-lucide="log-out" class="w-3.5 h-3.5"></i> Salida
            </button>
          </div>`;
      } else if (s.en_espera_actual) {
        const esp = s.en_espera_actual;
        const rem = esp.deadline_ts ? Math.max(0, esp.deadline_ts - now) : 0;
        cuerpoEstado = `
          <div class="rounded-2xl bg-white border border-amber-200 p-3 space-y-2">
            <div class="flex items-center justify-between gap-2">
              <div class="font-extrabold text-sm text-navy-900 truncate">${esc(esp.usuario_nombre)}</div>
              <span class="font-mono text-sm font-black text-amber-700 tabular" data-deadline="${esp.deadline_ts}">${fmtTimer(rem)}</span>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="adminConfirmarCheckin('${esp.reserva_id}')"
                class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold py-1.5 text-xs flex items-center justify-center gap-1">
                <i data-lucide="check" class="w-3.5 h-3.5"></i> Ingreso
              </button>
              <button type="button" onclick="adminExpirarNoShow('${esp.reserva_id}')"
                class="touch-btn rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-extrabold py-1.5 text-xs flex items-center justify-center gap-1">
                <i data-lucide="ghost" class="w-3.5 h-3.5"></i> No-Show
              </button>
            </div>
          </div>`;
      }

      acciones = s.habilitado
        ? `<button type="button" onclick="adminToggleEspacio('${s.espacio_id}', false)" title="Bloquear espacio"
            class="touch-btn rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold px-3 py-1.5 text-xs flex items-center gap-1.5 transition">
            <i data-lucide="lock" class="w-3.5 h-3.5"></i> Bloquear
          </button>`
        : `<button type="button" onclick="adminToggleEspacio('${s.espacio_id}', true)" title="Habilitar espacio"
            class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 text-xs flex items-center gap-1.5 transition">
            <i data-lucide="unlock" class="w-3.5 h-3.5"></i> Habilitar
          </button>`;

      return `
        <div class="rounded-3xl border-2 shadow-card p-5 flex flex-col justify-between gap-4 transition ${cfg.border}">
          <div class="flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-12 h-12 rounded-2xl grid place-items-center shrink-0 ${cfg.iconBg}">
                <i data-lucide="${esc(s.icon || 'door-open')}" class="w-6 h-6"></i>
              </div>
              <div class="min-w-0">
                <div class="font-black text-base text-navy-900 truncate">${esc(s.nombre)}</div>
                <span class="inline-flex items-center gap-1.5 text-[11px] font-extrabold rounded-full px-2.5 py-0.5 mt-0.5 ${cfg.badge}">
                  <span class="w-2 h-2 rounded-full ${cfg.dot}"></span>
                  ${cfg.label}
                </span>
              </div>
            </div>
            <div class="text-right shrink-0">
              <div class="text-2xl font-black text-navy-900 tabular leading-none">${s.personas_hoy}</div>
              <div class="text-[11px] font-bold text-slate-400">hoy</div>
            </div>
          </div>

          <div>${cuerpoEstado}</div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-200/60">
            <span class="text-xs font-bold text-slate-400">${esc(s.aforo || '')}</span>
            ${acciones}
          </div>
        </div>`;
    })
    .join('');
}

/* ---- Vista 1B: Panel Cowork en Tiempo Real ---- */
function renderCoworkEnVivo(cw) {
  const line = $('coworkResumenLine');
  const barEl = $('coworkAforoBar');
  const grid = $('coworkPersonasActivasGrid');
  if (!barEl || !grid) return;

  const pct = cw.porcentaje || 0;
  const barColor = pct >= 85 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-500' : 'bg-emerald-500';

  if (line) {
    line.textContent = `${cw.dentroAhora || 0} dentro ahora · ${cw.entradasHoy || 0} entradas hoy · ${cw.salidasHoy || 0} salidas${
      cw.promedioMin ? ` · Promedio ${fmtDuracion(cw.promedioMin)}` : ''
    }`;
  }

  barEl.innerHTML = `
    <div class="flex items-center justify-between text-xs font-extrabold text-slate-600 mb-1.5">
      <span>Aforo actual</span>
      <span class="tabular">${cw.dentroAhora || 0} / ${cw.capacidad || 40} (${pct}%) · ${cw.libres || 0} libres</span>
    </div>
    <div class="w-full h-3.5 rounded-full bg-slate-100 overflow-hidden">
      <div class="h-full rounded-full transition-all duration-500 ${barColor}" style="width:${Math.min(100, pct)}%"></div>
    </div>`;

  const activas = cw.visitasActivas || [];
  if (!activas.length) {
    grid.innerHTML = `<div class="sm:col-span-2 lg:col-span-3 rounded-2xl border border-dashed border-slate-200 p-6 text-center text-sm font-bold text-slate-400">
      Sin personas dentro del Cowork en este momento
    </div>`;
    return;
  }

  const now = serverNow();
  grid.innerHTML = activas
    .map((v) => {
      const mins = minutosDesde(v.hora_entrada, now);
      return `
        <div class="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 grid place-items-center shrink-0">
              <i data-lucide="user" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0">
              <div class="font-extrabold text-sm text-navy-900 truncate">${esc(v.usuario_nombre)}</div>
              <div class="text-xs font-bold text-slate-500 tabular">
                ${fmtHoraIso(v.hora_entrada)} · <span data-cowork-elapsed="${esc(v.hora_entrada)}">${fmtDuracion(mins)}</span>
              </div>
            </div>
          </div>
          <button type="button" onclick="adminSalidaCowork('${v._id}')"
            class="touch-btn shrink-0 rounded-xl bg-rose-50 hover:bg-rose-500 hover:text-white text-rose-700 border border-rose-200 font-extrabold px-3 py-2 text-xs flex items-center gap-1 transition">
            <i data-lucide="log-out" class="w-3.5 h-3.5"></i> Salida
          </button>
        </div>`;
    })
    .join('');
}

/* ---- Acciones en Vivo (Salas + Cowork) ---- */
async function adminToggleEspacio(espId, habilitado) {
  let motivo = '';
  if (!habilitado) {
    motivo = window.prompt('Motivo del bloqueo (ej: Mantenimiento, Evento Municipal):', 'Mantenimiento') || 'Bloqueado por administración';
  }
  try {
    await apiFetch(`/api/admin/espacios/${encodeURIComponent(espId)}/estado`, {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin },
      body: JSON.stringify({ habilitado, motivo })
    });
    toast(habilitado ? 'Espacio habilitado' : 'Espacio bloqueado', espId, 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function adminFinalizarSala(reservaId) {
  try {
    await apiFetch(`/api/reservas/${encodeURIComponent(reservaId)}/salida`, {
      method: 'POST',
      body: JSON.stringify({ metodo: 'admin_manual_salida' })
    });
    toast('Salida registrada', 'La sala quedó libre inmediatamente.', 'ok');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function adminConfirmarCheckin(id) {
  try {
    await apiFetch('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: id, metodo: 'admin_manual' })
    });
    toast('Check-in confirmado', '', 'ok');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function adminExpirarNoShow(id) {
  try {
    await apiFetch('/api/totem/demo-expirar', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: id })
    });
    toast('Liberada por No-Show', '', 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function adminCancelarReserva(id) {
  try {
    await apiFetch(`/api/reservas/${encodeURIComponent(id)}/liberar`, {
      method: 'POST',
      body: JSON.stringify({ metodo: 'admin_manual' })
    });
    toast('Reserva liberada', '', 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

function abrirModalEntradaCowork() {
  $('modalEntradaCowork')?.classList.remove('hidden');
  if ($('cwAdminRut')) $('cwAdminRut').value = '';
  if ($('cwAdminNombre')) $('cwAdminNombre').value = '';
  $('cwAdminRut')?.focus();
  if (window.lucide) window.lucide.createIcons();
}

function cerrarModalEntradaCowork() {
  $('modalEntradaCowork')?.classList.add('hidden');
}

async function submitEntradaCoworkAdmin(ev) {
  if (ev) ev.preventDefault();
  const rut = ($('cwAdminRut')?.value || '').trim();
  const nombre_visitante = ($('cwAdminNombre')?.value || '').trim();
  if (!rut && !nombre_visitante) {
    toast('Ingresa RUT o nombre', '', 'warn');
    return;
  }
  try {
    await apiFetch('/api/cowork/entrada', {
      method: 'POST',
      body: JSON.stringify({ rut: rut || undefined, nombre_visitante: nombre_visitante || undefined, metodo: 'admin_manual' })
    });
    cerrarModalEntradaCowork();
    toast('Ingreso Cowork registrado', '', 'ok');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('No se pudo registrar', err.message, 'bad');
  }
}

async function adminSalidaCowork(visitaId) {
  try {
    const res = await apiFetch('/api/cowork/salida', {
      method: 'POST',
      body: JSON.stringify({ visita_id: visitaId, metodo: 'admin_manual' })
    });
    toast('Salida Cowork registrada', `Estadía: ${fmtDuracion(res.visita.duracion_min)}`, 'ok');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function adminCerrarJornadaCowork() {
  try {
    const res = await apiFetch('/api/admin/cowork/cerrar-jornada', {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin }
    });
    toast('Jornada cerrada', `${res.cerradas} salidas registradas.`, 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

/* ---- Vista 2: Estadísticas Diarias y Mensuales (Chart.js) ---- */
function destroyChart(key) {
  if (AdminState.charts[key]) {
    AdminState.charts[key].destroy();
    AdminState.charts[key] = null;
  }
}

function renderChartsAdmin(est) {
  if (!window.Chart || !est || !AdminState.dashboardData) return;
  const k = AdminState.dashboardData.kpis;

  // Mini pills resumen
  const mini = $('statsMiniCards');
  if (mini) {
    mini.innerHTML = [
      ['Asistencia', `${Math.round(k.tasaAsistenciaPct)}%`, 'bg-emerald-50 text-emerald-800 border-emerald-200'],
      ['No-Shows recuperados', String(k.bloquesRecuperados), 'bg-amber-50 text-amber-800 border-amber-200'],
      ['Estadía Cowork', k.coworkPromedioMin ? fmtDuracion(k.coworkPromedioMin) : '—', 'bg-provi-50 text-provi-800 border-provi-200'],
      ['Comunidad', `${k.usuariosTotal} usuarios`, 'bg-navy-50 text-navy-800 border-navy-100']
    ]
      .map(
        ([t, v, cls]) => `<span class="inline-flex items-center gap-2 text-xs font-extrabold border rounded-full px-3.5 py-1.5 ${cls}">
          <span class="opacity-70">${esc(t)}:</span> <strong class="tabular">${esc(v)}</strong>
        </span>`
      )
      .join('');
  }

  window.Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  window.Chart.defaults.color = '#64748B';

  const grid = { color: '#EEF2F6', drawTicks: false };
  const tip = { backgroundColor: '#0A1F44', padding: 10, cornerRadius: 10 };

  // 1. Flujo Diario por Espacio
  destroyChart('diario');
  const diario = est.diariasPorEspacio || [];
  if ($('chDiarioEspacios')) {
    AdminState.charts.diario = new window.Chart($('chDiarioEspacios'), {
      type: 'bar',
      data: {
        labels: diario.map((d) => d.nombre.replace('Laboratorio ', '')),
        datasets: [
          {
            label: 'Personas hoy',
            data: diario.map((d) => d.personasHoy),
            backgroundColor: ['#339AB9', '#1E252B', '#26829F', '#47AECB', '#1D667E', '#72C1D9'],
            borderRadius: 8,
            maxBarThickness: 36
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: tip },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1 }, grid }
        }
      }
    });
  }

  // 2. Flujo Mensual (Salas vs Cowork últimos 6 meses)
  destroyChart('mensual');
  const mens = est.mensuales || [];
  if ($('chMensual')) {
    AdminState.charts.mensual = new window.Chart($('chMensual'), {
      type: 'bar',
      data: {
        labels: mens.map((m) => m.label),
        datasets: [
          {
            label: 'Cowork',
            data: mens.map((m) => m.cowork),
            backgroundColor: '#339AB9',
            borderRadius: 6
          },
          {
            label: 'Salas y Labs',
            data: mens.map((m) => m.salas),
            backgroundColor: '#1E252B',
            borderRadius: 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 10 } },
          tooltip: tip
        },
        scales: {
          x: { stacked: true, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, grid }
        }
      }
    });
  }

  // 3. Horario Punta
  destroyChart('horas');
  if ($('chHoras')) {
    AdminState.charts.horas = new window.Chart($('chHoras'), {
      type: 'line',
      data: {
        labels: est.horasLabels || [],
        datasets: [
          {
            label: 'Personas',
            data: est.horasData || [],
            borderColor: '#339AB9',
            borderWidth: 2.5,
            tension: 0.35,
            fill: true,
            backgroundColor: 'rgba(51,154,185,.14)',
            pointRadius: 4,
            pointBackgroundColor: '#339AB9'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: tip },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { stepSize: 1 }, grid }
        }
      }
    });
  }

  // 4. Perfil de Usuarios (Dona) + Top Comunas
  destroyChart('perfiles');
  const perf = est.porPerfil || {};
  if ($('chPerfiles')) {
    AdminState.charts.perfiles = new window.Chart($('chPerfiles'), {
      type: 'doughnut',
      data: {
        labels: Object.keys(perf),
        datasets: [
          {
            data: Object.values(perf),
            backgroundColor: ['#1E252B', '#339AB9', '#72C1D9'],
            borderWidth: 2,
            borderColor: '#FFFFFF'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 9 } },
          tooltip: tip
        }
      }
    });
  }

  const comunasEl = $('topComunasBox');
  if (comunasEl) {
    const entries = Object.entries(est.porComuna || {}).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((acc, [, v]) => acc + v, 0) || 1;
    comunasEl.innerHTML =
      `<div class="text-xs font-extrabold uppercase tracking-wider text-slate-400 mb-1">Comunas</div>` +
      entries
        .map(([c, n]) => {
          const p = Math.round((n / total) * 100);
          return `<div>
            <div class="flex justify-between text-xs font-bold text-slate-700 mb-1">
              <span>${esc(c)}</span><span class="tabular">${n} (${p}%)</span>
            </div>
            <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div class="h-full bg-provi-500 rounded-full" style="width:${p}%"></div>
            </div>
          </div>`;
        })
        .join('');
  }
}

async function descargarReporteCsv() {
  try {
    const res = await fetch(`/api/admin/reporte.csv?pin=${encodeURIComponent(AdminState.pin)}`);
    if (!res.ok) throw new Error('No se pudo exportar.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hub_providencia_${dateKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Reporte CSV descargado', '', 'ok');
  } catch (err) {
    toast('Error al exportar', err.message, 'bad');
  }
}

/* ---- Vista 3: Trazabilidad (Reservas + Timeline + Bitácora) ---- */
function renderTrazabilidadView() {
  if (AdminState.subTabTraz === 'bitacora') {
    renderBitacoraVivo();
  } else {
    renderTablaReservasAdmin();
  }
}

function renderTablaReservasAdmin() {
  const container = $('admTablaReservas');
  if (!container || !AdminState.dashboardData) return;

  const todas = AdminState.dashboardData.colecciones?.reservas_trazabilidad || [];
  const qTexto = ($('admFiltroTexto')?.value || '').trim().toLowerCase();
  const qEstado = $('admFiltroEstado')?.value || '';

  const filtradas = todas.filter((r) => {
    if (qEstado && r.estado !== qEstado) return false;
    if (qTexto) {
      const str = `${r._id} ${r.usuario_rut} ${r.usuario_nombre} ${r.espacio_nombre}`.toLowerCase();
      if (!str.includes(qTexto)) return false;
    }
    return true;
  });

  if (!filtradas.length) {
    container.innerHTML = `<div class="p-8 text-center text-sm font-bold text-slate-400">Sin reservas registradas</div>`;
    return;
  }

  container.innerHTML = `
    <table class="w-full text-left border-collapse text-xs sm:text-sm">
      <thead>
        <tr class="border-b border-slate-200 text-slate-400 text-[11px] uppercase tracking-wider">
          <th class="py-2.5 px-3">Fecha</th>
          <th class="py-2.5 px-3">Usuario</th>
          <th class="py-2.5 px-3">Espacio</th>
          <th class="py-2.5 px-3">Estado</th>
          <th class="py-2.5 px-3 text-right">Control</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        ${filtradas
          .map((r) => {
            const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
            const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;

            return `<tr class="hover:bg-slate-50/80">
              <td class="py-3 px-3">
                <div class="font-bold text-navy-900 tabular">${esc(r.fecha)}</div>
                <div class="text-[11px] font-mono text-slate-400">${esc(r._id)}</div>
              </td>
              <td class="py-3 px-3">
                <div class="font-bold text-navy-900">${esc(r.usuario_nombre)}</div>
                <div class="text-xs font-mono text-slate-400">${esc(r.usuario_rut)}</div>
              </td>
              <td class="py-3 px-3">
                <div class="font-bold text-slate-800">${esc(r.espacio_nombre)}</div>
                <div class="text-xs text-slate-500 tabular">${
                  r.slot === 'DIA' ? '09:00–18:00' : `${r.bloque?.inicio}–${r.bloque?.fin}`
                }${r.duracion_min ? ` · ${fmtDuracion(r.duracion_min)}` : ''}</div>
              </td>
              <td class="py-3 px-3">
                <span class="inline-flex items-center gap-1 text-xs font-bold border rounded-full px-2.5 py-0.5 ${e.cls}">
                  <i data-lucide="${e.icon}" class="w-3 h-3"></i>
                  ${
                    r.estado === 'pendiente_checkin' && r.deadline_ts
                      ? `<span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>`
                      : esc(e.txt)
                  }
                </span>
              </td>
              <td class="py-3 px-3 text-right">
                <div class="inline-flex items-center gap-1.5">
                  <button type="button" onclick="verTimelineReserva('${r._id}')" title="Ver trazabilidad"
                    class="rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 px-2.5 py-1 text-xs font-bold">
                    Timeline
                  </button>
                  ${
                    r.estado === 'pendiente_checkin'
                      ? `<button type="button" onclick="adminConfirmarCheckin('${r._id}')" class="rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-xs font-bold">Check-in</button>
                         <button type="button" onclick="adminExpirarNoShow('${r._id}')" class="rounded-lg bg-amber-100 text-amber-800 px-2.5 py-1 text-xs font-bold">No-Show</button>`
                      : r.estado === 'en_uso'
                        ? `<button type="button" onclick="adminFinalizarSala('${r._id}')" class="rounded-lg bg-amber-500 text-white px-2.5 py-1 text-xs font-bold">Salida</button>`
                        : r.estado === 'agendada'
                          ? `<button type="button" onclick="adminCancelarReserva('${r._id}')" class="rounded-lg bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1 text-xs font-bold">Liberar</button>`
                          : ''
                  }
                </div>
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`;
  if (window.lucide) window.lucide.createIcons();
}

function verTimelineReserva(id) {
  const todas = AdminState.dashboardData?.colecciones?.reservas_trazabilidad || [];
  const r = todas.find((x) => x._id === id);
  if (!r) return;

  const evs = Array.isArray(r.eventos) ? r.eventos : [];
  const body = $('modalAdminDetalleBody');
  if (!body) return;

  body.innerHTML = `
    <div class="space-y-4">
      <div>
        <div class="text-xs font-mono text-slate-400">${esc(r._id)} · ${esc(r.fecha)}</div>
        <h3 class="text-xl font-black text-navy-900 mt-0.5">${esc(r.espacio_nombre)}</h3>
        <div class="text-sm font-bold text-slate-600">${esc(r.usuario_nombre)} (${esc(r.usuario_rut)})</div>
      </div>
      <div class="border-l-2 border-provi-400 pl-4 space-y-3">
        ${evs
          .map(
            (ev) => `<div class="relative">
              <span class="w-3 h-3 rounded-full bg-provi-500 absolute -left-[23px] top-1 border-2 border-white"></span>
              <div class="font-bold text-sm text-navy-900">${esc(ev.tipo.replace(/_/g, ' '))}</div>
              <div class="text-xs text-slate-500 tabular">${fmtHoraIso(ev.ts)}${ev.metodo ? ` · ${esc(ev.metodo)}` : ''}${
              ev.duracion_min ? ` · ${fmtDuracion(ev.duracion_min)}` : ''
            }</div>
            </div>`
          )
          .join('')}
      </div>
    </div>`;

  $('modalAdminDetalle')?.classList.remove('hidden');
}

function renderBitacoraVivo() {
  const el = $('admBitacoraVivo');
  if (!el || !AdminState.dashboardData) return;
  const bit = AdminState.dashboardData.bitacora || [];
  if (!bit.length) {
    el.innerHTML = `<div class="p-8 text-center text-sm font-bold text-slate-400">Sin eventos recientes</div>`;
    return;
  }

  const iconFor = (tipo) =>
    ({
      cowork_entrada: ['log-in', 'bg-emerald-50 text-emerald-700'],
      cowork_salida: ['log-out', 'bg-amber-50 text-amber-700'],
      check_in_confirmado: ['circle-check-big', 'bg-provi-50 text-provi-700'],
      sala_salida: ['door-open', 'bg-teal-50 text-teal-700'],
      liberada_no_show: ['ghost', 'bg-rose-50 text-rose-700'],
      espacio_bloqueado: ['lock', 'bg-slate-200 text-slate-700'],
      espacio_habilitado: ['unlock', 'bg-emerald-50 text-emerald-700'],
      cuenta_creada: ['user-plus', 'bg-indigo-50 text-indigo-700']
    }[tipo] || ['activity', 'bg-slate-100 text-slate-600']);

  el.innerHTML = bit
    .map((ev) => {
      const [ic, cls] = iconFor(ev.tipo);
      return `<div class="rounded-2xl border border-slate-100 bg-slate-50/70 px-4 py-3 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl grid place-items-center shrink-0 ${cls}">
            <i data-lucide="${ic}" class="w-4 h-4"></i>
          </div>
          <div class="min-w-0">
            <div class="font-bold text-sm text-navy-900 truncate">${esc(ev.titulo)}</div>
            <div class="text-xs text-slate-500 truncate">${esc(ev.usuario_nombre || ev.espacio_nombre || '')}${
        ev.metodo ? ` · ${esc(ev.metodo)}` : ''
      }</div>
          </div>
        </div>
        <span class="shrink-0 text-xs font-mono font-bold text-slate-400 tabular">${fmtHoraIso(ev.ts)}</span>
      </div>`;
    })
    .join('');

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Vista 4: Usuarios ---- */
function renderTablaUsuariosAdmin() {
  const container = $('admTablaUsuarios');
  if (!container || !AdminState.dashboardData) return;

  const q = ($('admFiltroUsuario')?.value || '').trim().toLowerCase();
  const usuarios = (AdminState.dashboardData.colecciones?.usuarios || []).filter((u) => {
    if (!q) return true;
    return `${u.rut} ${u.nombre} ${u.correo} ${u.comuna}`.toLowerCase().includes(q);
  });

  container.innerHTML = `
    <table class="w-full text-left border-collapse text-xs sm:text-sm">
      <thead>
        <tr class="border-b border-slate-200 text-slate-400 text-[11px] uppercase tracking-wider">
          <th class="py-2.5 px-3">Usuario</th>
          <th class="py-2.5 px-3">RUT</th>
          <th class="py-2.5 px-3">Perfil</th>
          <th class="py-2.5 px-3">Comuna / Rubro</th>
          <th class="py-2.5 px-3 text-center">Ubicación ahora</th>
          <th class="py-2.5 px-3 text-center">Reservas (30d)</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        ${usuarios
          .map(
            (u) => `<tr class="hover:bg-slate-50/80">
              <td class="py-3 px-3">
                <div class="font-bold text-navy-900">${esc(u.nombre)}</div>
                <div class="text-xs text-slate-400">${esc(u.correo)}</div>
              </td>
              <td class="py-3 px-3 font-mono font-bold text-navy-900">${esc(u.rut)}</td>
              <td class="py-3 px-3">
                <span class="text-xs font-bold bg-provi-50 text-provi-700 border border-provi-100 rounded-full px-2.5 py-0.5">${esc(u.tipo_usuario)}</span>
              </td>
              <td class="py-3 px-3">
                <div class="font-semibold text-slate-700">${esc(u.comuna)}</div>
                <div class="text-xs text-slate-400">${esc(u.rubro)}</div>
              </td>
              <td class="py-3 px-3 text-center">
                ${
                  u.en_cowork_ahora
                    ? `<span class="inline-flex items-center gap-1 text-xs font-extrabold bg-emerald-100 text-emerald-800 rounded-full px-2.5 py-0.5">En Cowork</span>`
                    : u.en_sala_ahora
                      ? `<span class="inline-flex items-center gap-1 text-xs font-extrabold bg-provi-100 text-provi-800 rounded-full px-2.5 py-0.5">En ${esc(u.en_sala_ahora.replace('Laboratorio ', ''))}</span>`
                      : `<span class="inline-flex items-center text-xs font-semibold bg-slate-100 text-slate-500 rounded-full px-2.5 py-0.5">Fuera del Hub</span>`
                }
              </td>
              <td class="py-3 px-3 text-center font-extrabold tabular text-navy-900">${u.reservas_30d || 0}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`;
}

/* ---- Vista 5: Sistema (SMTP Real + Retención 30d + Inspector NoSQL) ---- */
function renderSistemaView() {
  const data = AdminState.dashboardData;
  if (!data) return;

  // SMTP Status & Form
  const smtp = data.smtp || {};
  const badge = $('smtpStatusBadge');
  if (badge) {
    if (smtp.configured) {
      badge.className = 'text-xs font-extrabold rounded-full px-3 py-1 border bg-emerald-50 text-emerald-700 border-emerald-200';
      badge.textContent = 'SMTP Real Activo';
    } else {
      badge.className = 'text-xs font-extrabold rounded-full px-3 py-1 border bg-amber-50 text-amber-800 border-amber-200';
      badge.textContent = 'Buzón de Pruebas (Ethereal)';
    }
  }
  if ($('smtpHost') && !$('smtpHost').value && smtp.host) $('smtpHost').value = smtp.host;
  if ($('smtpPort') && smtp.port) $('smtpPort').value = smtp.port;
  if ($('smtpSecure')) $('smtpSecure').checked = smtp.secure !== false;
  if ($('smtpUser') && !$('smtpUser').value && smtp.user) $('smtpUser').value = smtp.user;

  // Retención 30 días
  const ret = data.estadisticas?.retencion || {};
  const retBox = $('retencionResumenBox');
  if (retBox) {
    retBox.innerHTML = `
      <div class="rounded-2xl bg-slate-50 border border-slate-200/70 p-3.5">
        <div class="text-[11px] font-bold uppercase text-slate-400">Ventana</div>
        <div class="text-2xl font-black text-navy-900 tabular">${ret.dias || 30} días</div>
      </div>
      <div class="rounded-2xl bg-slate-50 border border-slate-200/70 p-3.5">
        <div class="text-[11px] font-bold uppercase text-slate-400">Fecha corte</div>
        <div class="text-base font-black text-navy-900 tabular mt-1">${esc(ret.fecha_corte || '—')}</div>
      </div>`;
  }

  // Correos emitidos
  const mailsEl = $('admTablaCorreos');
  const correos = data.correos || [];
  if (mailsEl) {
    if (!correos.length) {
      mailsEl.innerHTML = `<div class="p-6 text-center text-xs font-bold text-slate-400">Aún no se han emitido correos</div>`;
    } else {
      mailsEl.innerHTML = `
        <table class="w-full text-left border-collapse text-xs">
          <thead>
            <tr class="border-b border-slate-200 text-slate-400 uppercase">
              <th class="py-2 px-3">Hora</th>
              <th class="py-2 px-3">Destinatario</th>
              <th class="py-2 px-3">Asunto</th>
              <th class="py-2 px-3">Modo</th>
              <th class="py-2 px-3 text-right">Vista</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            ${correos
              .map(
                (c) => `<tr>
                  <td class="py-2.5 px-3 font-mono text-slate-500">${fmtHoraIso(c.enviado_en)}</td>
                  <td class="py-2.5 px-3 font-bold text-navy-900">${esc(c.para)}</td>
                  <td class="py-2.5 px-3 text-slate-600 truncate max-w-[260px]">${esc(c.asunto)}</td>
                  <td class="py-2.5 px-3">
                    <span class="font-bold rounded-full px-2.5 py-0.5 ${
                      c.estado === 'error'
                        ? 'bg-rose-100 text-rose-700'
                        : c.modo === 'smtp_real'
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-sky-100 text-sky-700'
                    }">${esc(c.modo)}</span>
                  </td>
                  <td class="py-2.5 px-3 text-right">
                    <button type="button" onclick="verCorreoAdmin('${c._id}')" class="text-provi-700 font-bold hover:underline mr-2">Ver</button>
                    ${
                      c.preview_url
                        ? `<a href="${esc(c.preview_url)}" target="_blank" rel="noopener" class="text-navy-800 font-bold hover:underline">Ethereal ↗</a>`
                        : ''
                    }
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`;
    }
  }

  renderInspectorNoSQL();
}

function aplicarPresetSmtp(tipo) {
  const presets = {
    gmail: {
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      tip: 'Gmail: activa verificación en 2 pasos y crea una Contraseña de Aplicación de 16 caracteres en myaccount.google.com/apppasswords.'
    },
    outlook: {
      host: 'smtp-mail.outlook.com',
      port: 587,
      secure: false,
      tip: 'Outlook / Hotmail: usa puerto 587 sin SSL directo (STARTTLS). Nota: Microsoft bloquea contraseñas normales en varias cuentas; si falla, Gmail o Brevo funcionan al instante.'
    },
    brevo: {
      host: 'smtp-relay.brevo.com',
      port: 587,
      secure: false,
      tip: 'Brevo (gratis hasta 300 correos reales/día): crea cuenta en brevo.com → SMTP & API → pega tu correo login y tu clave SMTP.'
    }
  };
  const p = presets[tipo];
  if (!p) return;
  if ($('smtpHost')) $('smtpHost').value = p.host;
  if ($('smtpPort')) $('smtpPort').value = p.port;
  if ($('smtpSecure')) $('smtpSecure').checked = p.secure;
  if ($('smtpHelpTip')) $('smtpHelpTip').textContent = p.tip;
}

async function abrirQrPortalAdmin() {
  await mostrarQrRutaAdmin('portal', 'QR Portal Web Hub Providencia', 'Acceso Vecinos e Inspectores');
}

async function abrirQrCamaraAdmin() {
  try {
    const res = await apiFetch('/api/qr-portal?ruta=camara');
    const wsUrl = res.ws_url || `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws/camara`;
    const body = $('modalAdminDetalleBody');
    if (body) {
      body.innerHTML = `
        <div class="space-y-4 py-1">
          <div class="text-center">
            <div class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider bg-provi-50 text-provi-700 border border-provi-100 rounded-full px-3 py-1">
              Arquitectura Separada · Solo Sensor Externo
            </div>
            <h3 class="text-2xl font-black text-navy-900 mt-2">Vincular Sensor de Cámara IA</h3>
            <p class="text-xs text-slate-500 mt-1">El escritorio solo monitorea el streaming. Activa el emisor desde tu iPhone.</p>
          </div>

          <!-- Opción 1: App iOS Nativa en Xcode (Recomendada HD + Apple Vision) -->
          <div class="rounded-2xl bg-navy-900 text-white p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-black uppercase tracking-wider text-provi-300">1. App iOS Nativa (Xcode · Recomendada)</span>
              <span class="text-[10px] font-extrabold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 rounded-full px-2 py-0.5">HD 720p · Apple Vision</span>
            </div>
            <p class="text-xs text-white/75">
              Abre <code>ios-camara-ia/ProviTechCam.xcodeproj</code> en Xcode, compila en tu iPhone y verifica esta URL WebSocket en la app:
            </p>
            <div class="flex items-center gap-2 bg-navy-950 border border-white/15 rounded-xl px-3 py-2">
              <code class="text-[11px] font-mono text-provi-300 break-all flex-1">${esc(wsUrl)}</code>
              <button type="button" onclick="copiarTextoAdmin('${esc(wsUrl)}')"
                class="shrink-0 rounded-lg bg-provi-500 hover:bg-provi-400 text-white text-xs font-extrabold px-3 py-1.5">
                Copiar
              </button>
            </div>
          </div>

          <!-- Opción 2: Respaldo Móvil Web (QR solo para celulares) -->
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center space-y-3">
            <div class="text-xs font-black uppercase tracking-wider text-slate-600">2. Respaldo Rápido (Solo Celular por QR)</div>
            <div class="mx-auto w-44 h-44 p-2.5 rounded-2xl border border-slate-200 bg-white grid place-items-center">
              ${res.qr_svg || ''}
            </div>
            <div class="text-[11px] font-mono font-bold text-slate-500 break-all">${esc(res.url || window.location.origin + '/camara')}</div>
          </div>
        </div>`;
      $('modalAdminDetalle')?.classList.remove('hidden');
      if (window.lucide) window.lucide.createIcons();
    }
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function copiarTextoAdmin(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    toast('URL copiada', 'Pégala en la App iOS ProviTechCam si deseas cambiar de servidor.', 'ok');
  } catch {
    toast('Copia manualmente la URL', texto, 'info');
  }
}

function toggleFullscreenStreamAdmin() {
  const wrap = $('admCamStreamWrap');
  if (!wrap) return;
  if (!document.fullscreenElement) {
    wrap.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

async function mostrarQrRutaAdmin(ruta, titulo, badge) {
  try {
    const q = ruta === 'camara' ? '?ruta=camara' : '';
    const res = await apiFetch('/api/qr-portal' + q);
    const body = $('modalAdminDetalleBody');
    if (body) {
      body.innerHTML = `
        <div class="text-center space-y-4 py-2">
          <div class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider bg-provi-50 text-provi-700 border border-provi-100 rounded-full px-3 py-1">
            ${esc(badge)}
          </div>
          <h3 class="text-2xl font-black text-navy-900">${esc(titulo)}</h3>
          <div class="mx-auto w-60 h-60 p-3 rounded-2xl border-2 border-slate-200 bg-white grid place-items-center">
            ${res.qr_svg || ''}
          </div>
          <div class="text-xs font-mono font-bold text-slate-500 break-all">${esc(res.url || window.location.origin)}</div>
          <a href="${esc(res.qr_data_url || '#')}" download="QR-${esc(ruta)}-HubProvidencia.png"
            class="inline-flex items-center gap-2 rounded-xl bg-provi-500 hover:bg-provi-600 text-white font-extrabold px-5 py-3 text-sm shadow">
            <i data-lucide="download" class="w-4 h-4"></i> Descargar QR
          </a>
        </div>`;
      $('modalAdminDetalle')?.classList.remove('hidden');
      if (window.lucide) window.lucide.createIcons();
    }
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

/* ---- Streaming Cámara IA HD + Comparativa QR vs Cámara en Vivo ---- */
let admFrameDecoding = false;
let admLastPanelRenderTs = 0;

async function renderFrameBinarioEnCanvas(frameBin) {
  if (admFrameDecoding) return; // Descarta frame si aún decodifica el anterior (latencia cero)
  const canvas = $('admCamStreamCanvas');
  const img = $('admCamStreamImg');
  const empty = $('admCamEmptyBox');
  if (!canvas) return;

  admFrameDecoding = true;
  try {
    const blob = new Blob([frameBin], { type: 'image/jpeg' });
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
      }
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      canvas.classList.remove('hidden');
      img?.classList.add('hidden');
      empty?.classList.add('hidden');
    } else if (img) {
      const url = URL.createObjectURL(blob);
      const prev = img.dataset.blobUrl;
      img.dataset.blobUrl = url;
      img.onload = () => {
        if (prev) URL.revokeObjectURL(prev);
      };
      img.src = url;
      img.classList.remove('hidden');
      canvas.classList.add('hidden');
      empty?.classList.add('hidden');
    }
  } catch {
    // Ignorar frame corrupto
  } finally {
    admFrameDecoding = false;
  }
}

function handleCamaraStreamEvent(payload) {
  if (!payload || !payload.espacio_id) return;
  AdminState.camarasLive[payload.espacio_id] = payload;
  AdminState.camaraActivaEspacio = payload.espacio_id;

  const canvas = $('admCamStreamCanvas');
  const img = $('admCamStreamImg');
  const empty = $('admCamEmptyBox');

  if (payload.frameBin) {
    renderFrameBinarioEnCanvas(payload.frameBin);
  } else if (img && payload.frame) {
    img.src = payload.frame;
    img.classList.remove('hidden');
    canvas?.classList.add('hidden');
    empty?.classList.add('hidden');
  }

  // Actualizar HUD superpuesto y panel (limitado a ~5 Hz para no sobrecargar DOM a 15 FPS)
  const now = Date.now();
  if (now - admLastPanelRenderTs >= 200) {
    admLastPanelRenderTs = now;
    renderCamaraAdminPanel();
  }
}

function handleCamaraStopEvent(payload) {
  if (payload?.espacio_id) {
    delete AdminState.camarasLive[payload.espacio_id];
  }
  const restantes = Object.keys(AdminState.camarasLive);
  AdminState.camaraActivaEspacio = restantes[0] || null;
  if (!AdminState.camaraActivaEspacio) {
    $('admCamStreamCanvas')?.classList.add('hidden');
    $('admCamStreamImg')?.classList.add('hidden');
    $('admCamHudOverlay')?.classList.add('hidden');
    $('btnFullscreenStream')?.classList.add('hidden');
    $('admCamEmptyBox')?.classList.remove('hidden');
  }
  renderCamaraAdminPanel();
}

function renderCamaraAdminPanel() {
  const pill = $('admCamLivePill');
  const dot = $('admCamLiveDot');
  const txt = $('admCamLiveTxt');
  const panel = $('admCamStatsPanel');
  if (!panel) return;

  const espId = AdminState.camaraActivaEspacio;
  const cam = espId ? AdminState.camarasLive[espId] : null;
  const activa = Boolean(cam && Date.now() - (cam.ultimo_ts || 0) < 15000);

  if (!activa) {
    if (pill) pill.className = 'inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-white/10 text-white/70 rounded-full px-2.5 py-0.5';
    if (dot) dot.className = 'w-2 h-2 rounded-full bg-slate-400';
    if (txt) txt.textContent = 'En espera';
    $('admCamStreamCanvas')?.classList.add('hidden');
    $('admCamStreamImg')?.classList.add('hidden');
    $('admCamHudOverlay')?.classList.add('hidden');
    $('btnFullscreenStream')?.classList.add('hidden');
    $('admCamEmptyBox')?.classList.remove('hidden');
    panel.innerHTML = `
      <div class="rounded-2xl bg-white/5 border border-white/10 p-4 text-xs text-white/65 font-semibold space-y-2.5">
        <div class="text-white font-extrabold">Monitor Exclusivo de Escritorio</div>
        <ul class="space-y-1.5 text-white/75">
          <li>• <strong>App iOS Nativa (Xcode · Apple Vision):</strong> streaming HD 720p fluido directo desde el iPhone.</li>
          <li>• <strong>Precisión Anatómica:</strong> distingue <strong>Persona</strong> (esqueleto/cuerpo) vs. <strong>Mano</strong> vs. <strong>Objeto</strong>.</li>
          <li>• <strong>Contraste QR / Tótem:</strong> detecta eventos o personas presentes sin check-in.</li>
        </ul>
      </div>`;
    return;
  }

  if (pill) pill.className = 'inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-rose-500/20 text-rose-200 border border-rose-400/40 rounded-full px-2.5 py-0.5';
  if (dot) dot.className = 'w-2 h-2 rounded-full bg-rose-500 animate-pulse';
  if (txt) txt.textContent = `EN VIVO · ${cam.espacio_nombre || cam.espacio_id}`;

  const fuenteLabel =
    cam.fuente === 'ios_nativa'
      ? 'App iOS Nativa · Apple Vision'
      : 'Sensor Móvil Web';

  $('admCamHudOverlay')?.classList.remove('hidden');
  $('btnFullscreenStream')?.classList.remove('hidden');
  if ($('admCamSourceTag')) {
    $('admCamSourceTag').innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span> ${esc(fuenteLabel)}`;
  }
  if ($('admCamResTag')) {
    const resStr = cam.resolucion ? `${cam.resolucion} · ` : '';
    $('admCamResTag').textContent = `${resStr}${cam.fps || 0} fps`;
  }

  // Obtener conteo actual por QR/Tótem en ese mismo espacio
  let qrCount = 0;
  if (AdminState.dashboardData) {
    if (cam.espacio_id === 'cowork') {
      qrCount = AdminState.dashboardData.coworkEnVivo?.dentroAhora || 0;
    } else {
      const s = (AdminState.dashboardData.salasEnVivo || []).find((x) => x.espacio_id === cam.espacio_id);
      qrCount = s ? s.en_uso_count || 0 : 0;
    }
  }

  const diffSinQr = Math.max(0, (cam.personas || 0) - qrCount);
  const modoLabel =
    cam.modo_privacidad === 'ley_21719_blur'
      ? 'Ley 21.719 · Difuminado'
      : cam.modo_privacidad === 'solo_siluetas'
        ? 'Ley 21.719 · Solo Mapa'
        : 'Video HD + Tracking';

  panel.innerHTML = `
    <div class="grid grid-cols-2 gap-3">
      <div class="rounded-2xl bg-emerald-500/15 border border-emerald-400/40 p-4 text-center">
        <div class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-200">Personas Reales (IA)</div>
        <div class="text-4xl font-black tabular text-emerald-300 mt-1">${cam.personas || 0}</div>
        <div class="text-[11px] font-bold text-white/70 mt-0.5">${esc(cam.espacio_nombre || cam.espacio_id)}</div>
      </div>
      <div class="rounded-2xl bg-provi-500/15 border border-provi-400/40 p-4 text-center">
        <div class="text-[10px] font-extrabold uppercase tracking-wider text-provi-200">Check-in QR / Tótem</div>
        <div class="text-4xl font-black tabular text-white mt-1">${qrCount}</div>
        <div class="text-[11px] font-bold text-white/70 mt-0.5">registrados</div>
      </div>
    </div>

    <!-- Desglose Precisión: Manos vs Objetos Ignorados -->
    <div class="grid grid-cols-2 gap-2.5">
      <div class="rounded-xl bg-sky-500/10 border border-sky-400/30 px-3.5 py-2.5 flex items-center justify-between">
        <span class="text-[11px] font-bold text-sky-200">Manos ignoradas</span>
        <strong class="text-lg font-black tabular text-sky-300">${cam.manos_ignoradas || 0}</strong>
      </div>
      <div class="rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 flex items-center justify-between">
        <span class="text-[11px] font-bold text-amber-200">Objetos ignorados</span>
        <strong class="text-lg font-black tabular text-amber-300">${cam.objetos_ignorados || 0}</strong>
      </div>
    </div>

    ${
      diffSinQr > 0
        ? `<div class="rounded-2xl bg-amber-400/15 border border-amber-300/40 px-4 py-3 text-xs font-extrabold text-amber-200 flex items-center gap-2">
            <i data-lucide="sparkles" class="w-4 h-4 shrink-0"></i>
            <span>+${diffSinQr} persona${diffSinQr === 1 ? '' : 's'} detectada${diffSinQr === 1 ? '' : 's'} sin check-in QR (posible evento o ingreso libre)</span>
          </div>`
        : `<div class="rounded-2xl bg-white/5 border border-white/10 px-4 py-2.5 text-xs font-bold text-emerald-200 flex items-center gap-2">
            <i data-lucide="check-circle-2" class="w-4 h-4 shrink-0"></i>
            <span>Aforo consistente con los registros del Tótem</span>
          </div>`
    }

    <div class="rounded-2xl bg-white/5 border border-white/10 p-3.5 text-xs space-y-1.5">
      <div class="flex justify-between gap-2">
        <span class="text-white/60 font-semibold">Fuente / Calidad:</span>
        <strong class="text-white text-right">${esc(fuenteLabel)}${cam.resolucion ? ` · ${esc(cam.resolucion)}` : ''}</strong>
      </div>
      ${
        Array.isArray(cam.clases_ignoradas) && cam.clases_ignoradas.length
          ? `<div class="flex justify-between gap-2">
              <span class="text-white/60 font-semibold">Descartados:</span>
              <strong class="text-amber-300 text-right">${esc(cam.clases_ignoradas.join(', '))}</strong>
            </div>`
          : ''
      }
      <div class="flex justify-between gap-2">
        <span class="text-white/60 font-semibold">Modo Privacidad:</span>
        <strong class="text-provi-300">${esc(modoLabel)}</strong>
      </div>
      <div class="flex justify-between gap-2">
        <span class="text-white/60 font-semibold">Almacenamiento:</span>
        <strong class="text-emerald-300">0% guardado (Solo RAM)</strong>
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

async function guardarSmtpAdmin(ev) {
  if (ev) ev.preventDefault();
  const btn = $('btnGuardarSmtp');
  const resBox = $('smtpVerifyResult');
  if (btn) btn.disabled = true;
  try {
    const res = await apiFetch('/api/admin/smtp/config', {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin },
      body: JSON.stringify({
        host: $('smtpHost')?.value.trim(),
        port: Number($('smtpPort')?.value || 465),
        secure: Boolean($('smtpSecure')?.checked),
        user: $('smtpUser')?.value.trim(),
        pass: $('smtpPass')?.value.trim()
      })
    });
    if (resBox) {
      resBox.classList.remove('hidden');
      if (res.verified) {
        resBox.className = 'rounded-xl px-3.5 py-2.5 text-xs font-bold border bg-emerald-50 border-emerald-200 text-emerald-800';
        resBox.textContent = '✅ Conexión SMTP verificada con éxito. Los correos reales (bienvenida y recuperación) ya se enviarán a cualquier bandeja.';
      } else if (res.verifyError) {
        resBox.className = 'rounded-xl px-3.5 py-2.5 text-xs font-bold border bg-rose-50 border-rose-200 text-rose-800';
        resBox.textContent = `❌ Guardado, pero el servidor SMTP rechazó la conexión: ${res.verifyError}`;
      } else {
        resBox.className = 'rounded-xl px-3.5 py-2.5 text-xs font-bold border bg-amber-50 border-amber-200 text-amber-900';
        resBox.textContent = '⚠️ Faltan campos SMTP (servidor, correo y clave). Sigue activo el modo de pruebas Ethereal.';
      }
    }
    toast(
      res.verified ? 'SMTP real verificado' : 'SMTP guardado con observaciones',
      res.verifyError || (res.verified ? 'Envío real activado.' : 'Revisa los datos ingresados.'),
      res.verified ? 'ok' : 'warn'
    );
    if ($('smtpPass')) $('smtpPass').value = '';
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error SMTP', err.message, 'bad');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function enviarPruebaSmtpAdmin() {
  const correo = ($('smtpTestEmail')?.value || '').trim();
  if (!correo) {
    toast('Ingresa un correo', '', 'warn');
    return;
  }
  try {
    const res = await apiFetch('/api/admin/smtp/test', {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin },
      body: JSON.stringify({ correo })
    });
    toast('Correo de prueba enviado', `Modo: ${res.resultado?.mode}`, 'ok', res.resultado?.previewUrl || null, 'Ver correo');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Falló el envío', err.message, 'bad');
  }
}

async function verCorreoAdmin(mailId) {
  try {
    const res = await apiFetch(`/api/admin/correos/${encodeURIComponent(mailId)}/preview`, {
      headers: { 'x-admin-pin': AdminState.pin }
    });
    const m = res.correo;
    const body = $('modalAdminDetalleBody');
    if (body) {
      body.innerHTML = `
        <div class="space-y-3">
          <div class="text-xs text-slate-500">Para: <strong>${esc(m.para)}</strong> · ${esc(m.asunto)}</div>
          <div class="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50">
            <iframe class="w-full h-[460px] bg-white" sandbox srcdoc="${esc(m.html_preview || '<p>Sin vista previa</p>')}"></iframe>
          </div>
        </div>`;
      $('modalAdminDetalle')?.classList.remove('hidden');
    }
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function ejecutarPurga30dAdmin() {
  try {
    const res = await apiFetch('/api/admin/retencion/ejecutar', {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin }
    });
    toast(
      'Limpieza 30d ejecutada',
      `Corte ${res.resumen.fecha_corte} · Purgados: ${res.resumen.reservas_purgadas} res, ${res.resumen.visitas_cowork_purgadas} cowork.`,
      'ok'
    );
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

async function alternarModoDemoServidor() {
  if (!AdminState.autenticado || !AdminState.dashboardData) return;
  const nuevoModo = !AdminState.dashboardData.demoMode;
  try {
    const res = await apiFetch('/api/admin/demo-mode', {
      method: 'POST',
      headers: { 'x-admin-pin': AdminState.pin },
      body: JSON.stringify({ demoMode: nuevoModo })
    });
    toast(res.demoMode ? 'Modo Demo Activo' : 'Horario Real Activo', '', 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error', err.message, 'bad');
  }
}

/* ---- Inspector NoSQL ---- */
function selJson(colName) {
  AdminState.jsonTab = colName;
  renderInspectorNoSQL();
}

function jsonHTML(txt) {
  return esc(txt).replace(
    /(&quot;(?:[^&]|&(?!quot;))*?&quot;)(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\b\d+(?:\.\d+)?\b)/g,
    (m, str, colon, bool, nul, num) =>
      str
        ? colon
          ? `<span class="json-key">${str}</span>${colon}`
          : `<span class="json-str">${str}</span>`
        : bool
          ? `<span class="json-bool">${bool}</span>`
          : nul
            ? `<span class="json-null">${nul}</span>`
            : `<span class="json-num">${num}</span>`
  );
}

function renderInspectorNoSQL() {
  const data = AdminState.dashboardData;
  if (!data || !data.colecciones) return;
  const cols = data.colecciones;
  const tabActual = cols[AdminState.jsonTab] ? AdminState.jsonTab : 'reservas_trazabilidad';

  if ($('engineBadge') && data.engine) {
    $('engineBadge').textContent = `${data.engine.mode} · hub_providencia`;
  }
  if ($('jsonTabs')) {
    $('jsonTabs').innerHTML = Object.keys(cols)
      .map(
        (k) => `<button type="button" onclick="selJson('${k}')"
          class="shrink-0 font-mono text-xs px-3 py-1.5 rounded-lg transition ${
            tabActual === k ? 'bg-provi-500 text-navy-950 font-bold' : 'text-navy-100/70 hover:bg-white/10'
          }">${esc(k)} (${cols[k].length})</button>`
      )
      .join('');
  }
  if ($('lastOp')) $('lastOp').textContent = `› ${data.lastOp || ''}`;
  if ($('jsonView')) {
    $('jsonView').innerHTML = jsonHTML(JSON.stringify(cols[tabActual], null, 2));
  }
}

/* ---- Timers en vivo (1s) ---- */
setInterval(() => {
  const now = serverNow();
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline'));
    if (dl) el.textContent = fmtTimer(Math.max(0, dl - now));
  });
  document.querySelectorAll('[data-cowork-elapsed]').forEach((el) => {
    const iso = el.getAttribute('data-cowork-elapsed');
    if (iso) el.textContent = fmtDuracion(minutosDesde(iso, now));
  });
}, 1000);

document.addEventListener('DOMContentLoaded', async () => {
  if (window.lucide) window.lucide.createIcons();

  if ($('cwAdminRut')) {
    $('cwAdminRut').addEventListener('input', (e) => {
      e.target.value = rutFormat(e.target.value);
    });
  }

  const savedPin = getSavedPin();
  if (savedPin) {
    if ($('pinInput')) $('pinInput').value = savedPin;
    await autenticarPin();
  }

  window.onDemoReset = () => {
    if (AdminState.autenticado) cargarDashboardAdmin();
  };

  initRealtimeSocket({
    onStateChange: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onCoworkChange: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onReservaExpirada: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onCheckinConfirmado: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onConfigChange: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onDemoReset: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onCamaraStream: (payload) => {
      if (AdminState.autenticado) handleCamaraStreamEvent(payload);
    },
    onCamaraStop: (payload) => {
      if (AdminState.autenticado) handleCamaraStopEvent(payload);
    }
  });
});
