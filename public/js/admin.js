/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador Panel Admin Municipal (/admin)
   - Acceso exclusivo protegido con PIN (ADMIN_PIN en .env)
   - 4 vistas administrativas:
     1) KPIs y Analítica (Chart.js)
     2) Gestión Operativa de Reservas y Trazabilidad en Vivo
     3) Padrón de Usuarios (Identidad Única Estandarizada)
     4) Inspector de Base de Datos NoSQL (MongoDB Document Preview)
===================================================================== */

const STORAGE_PIN_KEY = 'provitech_admin_pin';
const C_REAL = '#0891B2';
const C_GHOST = '#E2603A';

const AdminState = {
  pin: '',
  autenticado: false,
  tabActual: 'metricas', // 'metricas' | 'reservas' | 'usuarios' | 'nosql'
  jsonTab: 'reservas_trazabilidad',
  dashboardData: null,
  chEspacios: null,
  chHoras: null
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
  } catch {
    // ignore
  }
}

function cambiarTabAdmin(tab) {
  AdminState.tabActual = tab;
  const tabs = ['metricas', 'reservas', 'usuarios', 'nosql'];
  tabs.forEach((t) => {
    const cap = t.charAt(0).toUpperCase() + t.slice(1);
    const viewEl = $('admView' + cap);
    if (viewEl) viewEl.classList.toggle('hidden', t !== tab);

    const btnEl = $('admTab' + cap);
    if (btnEl) {
      btnEl.className =
        t === tab
          ? 'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition bg-navy-900 text-white flex items-center gap-2'
          : 'px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition text-slate-600 hover:bg-slate-100 flex items-center gap-2';
    }
  });

  if (tab === 'reservas') renderTablaReservasAdmin();
  if (tab === 'usuarios') renderTablaUsuariosAdmin();
  if (tab === 'nosql') renderInspectorNoSQL();
  if (window.lucide) window.lucide.createIcons();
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
    $('btnAdminReset')?.classList.remove('hidden');
    $('btnAdminReset')?.classList.add('inline-flex');
    $('btnAdminLock')?.classList.remove('hidden');
    $('btnAdminLock')?.classList.add('inline-flex');

    toast('Acceso Municipal Concedido', 'Panel de coordinación y analítica desbloqueado.', 'ok');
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
  $('btnAdminReset')?.classList.add('hidden');
  $('btnAdminLock')?.classList.add('hidden');
  toast('Panel bloqueado', 'Sesión administrativa cerrada.', 'info');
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
    if (err.status === 401) {
      cerrarSesionAdmin();
    } else {
      console.error('[Admin] Error al cargar dashboard:', err.message);
    }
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
    toast(
      res.demoMode ? 'Modo Demo Activado' : 'Modo Horario Oficial Activado',
      res.demoMode
        ? 'La tolerancia de 15 min comienza a correr inmediatamente al crear la reserva.'
        : 'La tolerancia de 15 min corre a partir de la hora de inicio del bloque.',
      'info'
    );
    await cargarDashboardAdmin();
  } catch (err) {
    toast('No se pudo cambiar Modo Demo', err.message, 'bad');
  }
}

/* ---- Acciones Operativas del Administrador sobre Reservas ---- */
async function adminConfirmarCheckin(id) {
  try {
    await apiFetch('/api/checkin', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: id, metodo: 'admin_manual' })
    });
    toast('Check-in confirmado por Admin', `Reserva ${id} pasada a En Uso.`, 'ok');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error al confirmar', err.message, 'bad');
  }
}

async function adminExpirarNoShow(id) {
  try {
    await apiFetch('/api/totem/demo-expirar', {
      method: 'POST',
      body: JSON.stringify({ reserva_id: id })
    });
    toast('Liberada por No-Show', `El bloque de la reserva ${id} volvió al catálogo.`, 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error al liberar', err.message, 'bad');
  }
}

async function adminCancelarReserva(id) {
  try {
    await apiFetch(`/api/reservas/${encodeURIComponent(id)}/cancelar`, {
      method: 'POST'
    });
    toast('Reserva cancelada por Admin', `Reserva ${id} cancelada.`, 'info');
    await cargarDashboardAdmin();
  } catch (err) {
    toast('Error al cancelar', err.message, 'bad');
  }
}

function selJson(colName) {
  AdminState.jsonTab = colName;
  renderInspectorNoSQL();
  if ($('jsonView')) $('jsonView').scrollTop = 0;
}

function jsonHTML(txt) {
  return esc(txt)
    .replace(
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
    )
    .replace(/^(\/\/.*)$/m, '<span class="json-null">$1</span>');
}

function renderDashboardAdminUI() {
  const data = AdminState.dashboardData;
  if (!data) return;

  const k = data.kpis;
  const cols = data.colecciones || {};

  if ($('admCountReservas')) $('admCountReservas').textContent = String((cols.reservas_trazabilidad || []).length);
  if ($('admCountUsuarios')) $('admCountUsuarios').textContent = String((cols.usuarios || []).length);

  const btnDemo = $('btnToggleDemoMode');
  const dotDemo = $('dotDemoMode');
  const txtDemo = $('txtDemoMode');
  if (btnDemo && dotDemo && txtDemo) {
    if (data.demoMode) {
      btnDemo.className =
        'rounded-xl border px-3.5 py-2 text-xs font-semibold flex items-center gap-2 transition bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 animate-pulse';
      txtDemo.textContent = 'Modo Demo Activo (Tolerancia inmediata 15m)';
    } else {
      btnDemo.className =
        'rounded-xl border px-3.5 py-2 text-xs font-semibold flex items-center gap-2 transition bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
      txtDemo.textContent = 'Modo Horario Oficial (Inicio bloque + 15m)';
    }
  }

  const kpiCard = (ic, col, tit, val, sub) => `
    <div class="bg-white rounded-2xl shadow-card border border-slate-200/70 p-4 sm:p-5">
      <div class="flex items-center gap-2.5">
        <div class="w-9 h-9 rounded-xl grid place-items-center ${col}">
          <i data-lucide="${ic}" class="w-[18px] h-[18px]"></i>
        </div>
        <div class="text-xs sm:text-[13px] font-medium text-slate-500 leading-tight">${esc(tit)}</div>
      </div>
      <div class="mt-3 text-3xl sm:text-4xl font-extrabold text-navy-900 tabular tracking-tight">${esc(val)}</div>
      <div class="text-xs text-slate-500 mt-1">${esc(sub)}</div>
    </div>`;

  if ($('kpis')) {
    $('kpis').innerHTML =
      kpiCard(
        'trending-up',
        'bg-provi-50 text-provi-700',
        'Tasa de Ocupación Efectiva',
        k.ocupacionPct.toFixed(1).replace('.', ',') + '%',
        `${k.totalReal} de ${k.ofertados} bloques ofertados con check-in`
      ) +
      kpiCard(
        'user-x',
        'bg-orange-50 text-orange-700',
        'Tasa de Inasistencias / No-Shows',
        k.noshowPct.toFixed(1).replace('.', ',') + '%',
        `${k.totalGhost} no-shows de ${k.totalReal + k.totalGhost} reservas · ${k.pendientesAhora} en espera ahora`
      ) +
      kpiCard(
        'recycle',
        'bg-emerald-50 text-emerald-700',
        'Bloques Recuperados por Check-in Automático',
        String(k.totalGhost),
        `${k.recuperadosSesion} en esta sesión · liberados a los 15 min`
      ) +
      kpiCard(
        'piggy-bank',
        'bg-navy-50 text-navy-800',
        'Total Ahorro en Licencias',
        k.ahorroLicencias || '$0 CLP',
        'Costo de licenciamiento · 100% Open Source'
      );
  }

  if (window.Chart && data.charts) {
    if (!AdminState.chEspacios || !AdminState.chHoras) {
      crearChartsAdmin(data.charts);
    } else {
      AdminState.chEspacios.data.datasets[0].data = data.charts.real;
      AdminState.chEspacios.data.datasets[1].data = data.charts.ghost;
      AdminState.chEspacios.update();

      AdminState.chHoras.data.datasets[0].data = data.charts.horasData;
      AdminState.chHoras.update();
    }
  }

  renderTablaReservasAdmin();
  renderTablaUsuariosAdmin();
  renderInspectorNoSQL();
  if (window.lucide) window.lucide.createIcons();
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
    container.innerHTML = `<div class="p-6 text-center text-sm text-slate-400">No se encontraron reservas con esos filtros.</div>`;
    return;
  }

  container.innerHTML = `
    <table class="w-full text-left border-collapse text-xs sm:text-sm">
      <thead>
        <tr class="border-b border-slate-200 text-slate-400 text-[11px] uppercase tracking-wider">
          <th class="py-2.5 px-3">ID / Fecha</th>
          <th class="py-2.5 px-3">Usuario</th>
          <th class="py-2.5 px-3">Espacio y Bloque</th>
          <th class="py-2.5 px-3">Estado</th>
          <th class="py-2.5 px-3">Trazabilidad</th>
          <th class="py-2.5 px-3 text-right">Acciones Admin</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        ${filtradas
          .map((r) => {
            const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
            const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;
            const evCount = Array.isArray(r.eventos) ? r.eventos.length : 0;
            const ultEv = Array.isArray(r.eventos) && r.eventos.length ? r.eventos[r.eventos.length - 1] : null;

            return `<tr class="hover:bg-slate-50/80">
              <td class="py-3 px-3">
                <div class="font-mono font-bold text-navy-900">${esc(r._id)}</div>
                <div class="text-xs text-slate-400 tabular">${esc(r.fecha)}</div>
              </td>
              <td class="py-3 px-3">
                <div class="font-semibold text-navy-900">${esc(r.usuario_nombre)}</div>
                <div class="text-xs font-mono text-slate-500">${esc(r.usuario_rut)}</div>
              </td>
              <td class="py-3 px-3">
                <div class="font-semibold text-slate-800">${esc(r.espacio_nombre)}</div>
                <div class="text-xs text-slate-500 tabular">${
                  r.slot === 'DIA' ? 'Pase Diario (09:00–18:00)' : `${r.bloque?.inicio} – ${r.bloque?.fin}`
                }</div>
              </td>
              <td class="py-3 px-3">
                <span class="inline-flex items-center gap-1 text-xs font-semibold border rounded-full px-2.5 py-0.5 ${e.cls}">
                  <i data-lucide="${e.icon}" class="w-3 h-3"></i>
                  ${
                    r.estado === 'pendiente_checkin' && r.deadline_ts
                      ? `Espera (<span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>)`
                      : esc(e.txt)
                  }
                </span>
              </td>
              <td class="py-3 px-3">
                <div class="text-xs text-slate-600 font-medium">${evCount} evento${evCount === 1 ? '' : 's'}</div>
                ${
                  ultEv
                    ? `<div class="text-[11px] font-mono text-slate-400">${esc(ultEv.tipo)}</div>`
                    : ''
                }
              </td>
              <td class="py-3 px-3 text-right">
                ${
                  r.estado === 'pendiente_checkin'
                    ? `<div class="inline-flex items-center gap-1.5">
                        <button type="button" onclick="adminConfirmarCheckin('${r._id}')" title="Confirmar Check-in"
                          class="rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-2.5 py-1 text-xs font-semibold transition">
                          Confirmar
                        </button>
                        <button type="button" onclick="adminExpirarNoShow('${r._id}')" title="Liberar por No-Show"
                          class="rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-2.5 py-1 text-xs font-semibold transition">
                          No-Show
                        </button>
                        <button type="button" onclick="adminCancelarReserva('${r._id}')" title="Cancelar"
                          class="rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2 py-1 text-xs font-semibold transition">
                          ✕
                        </button>
                      </div>`
                    : r.estado === 'agendada'
                      ? `<button type="button" onclick="adminCancelarReserva('${r._id}')"
                          class="rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-2.5 py-1 text-xs font-semibold transition">
                          Cancelar
                        </button>`
                      : `<span class="text-xs text-slate-400">—</span>`
                }
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`;
  if (window.lucide) window.lucide.createIcons();
}

function renderTablaUsuariosAdmin() {
  const container = $('admTablaUsuarios');
  if (!container || !AdminState.dashboardData) return;

  const usuarios = AdminState.dashboardData.colecciones?.usuarios || [];
  container.innerHTML = `
    <table class="w-full text-left border-collapse text-xs sm:text-sm">
      <thead>
        <tr class="border-b border-slate-200 text-slate-400 text-[11px] uppercase tracking-wider">
          <th class="py-2.5 px-3">RUT</th>
          <th class="py-2.5 px-3">Nombre y Correo</th>
          <th class="py-2.5 px-3">Tipo</th>
          <th class="py-2.5 px-3">Comuna</th>
          <th class="py-2.5 px-3">Rubro Estandarizado</th>
          <th class="py-2.5 px-3">Token QR Opaco</th>
          <th class="py-2.5 px-3 text-center">Reservas Activas</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-slate-100">
        ${usuarios
          .map(
            (u) => `<tr class="hover:bg-slate-50/80">
              <td class="py-3 px-3 font-mono font-bold text-navy-900">${esc(u.rut)}</td>
              <td class="py-3 px-3">
                <div class="font-semibold text-navy-900">${esc(u.nombre)}</div>
                <div class="text-xs text-slate-400">${esc(u.correo)}</div>
              </td>
              <td class="py-3 px-3">
                <span class="text-xs font-semibold bg-provi-50 text-provi-700 border border-provi-100 rounded-full px-2.5 py-0.5">${esc(u.tipo_usuario)}</span>
              </td>
              <td class="py-3 px-3 text-slate-700">${esc(u.comuna)}</td>
              <td class="py-3 px-3 text-slate-700">${esc(u.rubro)}</td>
              <td class="py-3 px-3 font-mono text-xs text-slate-500">${esc(u.qr_token)}</td>
              <td class="py-3 px-3 text-center font-bold tabular text-navy-900">${(u.reservas_activas || []).length}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`;
}

function renderInspectorNoSQL() {
  const data = AdminState.dashboardData;
  if (!data || !data.colecciones) return;

  const cols = data.colecciones;
  const tabActual = cols[AdminState.jsonTab] ? AdminState.jsonTab : 'reservas_trazabilidad';

  if ($('engineBadge') && data.engine) {
    $('engineBadge').textContent = `Engine: ${data.engine.mode} · hub_providencia`;
  }

  if ($('jsonTabs')) {
    $('jsonTabs').innerHTML = Object.keys(cols)
      .map((k) => {
        const on = tabActual === k;
        return `<button type="button" onclick="selJson('${k}')"
          class="shrink-0 font-mono text-xs px-3 py-1.5 rounded-lg transition ${
            on ? 'bg-provi-500 text-navy-950 font-semibold' : 'text-navy-100/70 hover:bg-white/10'
          }">
          ${esc(k)} <span class="opacity-70">(${cols[k].length})</span>
        </button>`;
      })
      .join('');
  }

  if ($('lastOp')) {
    $('lastOp').innerHTML = `<span class="text-emerald-300">›</span> ${esc(data.lastOp || '')}`;
  }

  if ($('jsonView')) {
    const rawJson = `// hub_providencia.${tabActual}\n` + JSON.stringify(cols[tabActual], null, 2);
    const html = jsonHTML(rawJson);
    if ($('jsonView').innerHTML !== html) {
      $('jsonView').innerHTML = html;
    }
  }
}

function crearChartsAdmin(charts) {
  window.Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  window.Chart.defaults.color = '#64748B';

  const grid = { color: '#EEF2F6', drawTicks: false };
  const tip = {
    backgroundColor: '#0A1F44',
    padding: 10,
    cornerRadius: 8,
    titleFont: { weight: '600' },
    boxPadding: 4
  };

  AdminState.chEspacios = new window.Chart($('chEspacios'), {
    type: 'bar',
    data: {
      labels: (charts.categorias || []).map((c) => (c.length > 14 ? c.split(' y ').join(' y\n').split('\n') : c)),
      datasets: [
        {
          label: 'Ocupación real (check-in confirmado)',
          data: charts.real,
          backgroundColor: C_REAL,
          borderRadius: 4,
          borderSkipped: 'bottom',
          maxBarThickness: 26,
          borderColor: '#fff',
          borderWidth: { left: 1, right: 1 }
        },
        {
          label: 'Reservas fantasma (no-show)',
          data: charts.ghost,
          backgroundColor: C_GHOST,
          borderRadius: 4,
          borderSkipped: 'bottom',
          maxBarThickness: 26,
          borderColor: '#fff',
          borderWidth: { left: 1, right: 1 }
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 10, padding: 16, color: '#334155' }
        },
        tooltip: tip
      },
      scales: {
        x: { grid: { display: false }, border: { color: '#CBD5E1' } },
        y: {
          beginAtZero: true,
          grid,
          border: { display: false },
          ticks: { padding: 8 },
          title: { display: true, text: 'Bloques (semana + sesión)' }
        }
      }
    }
  });

  AdminState.chHoras = new window.Chart($('chHoras'), {
    type: 'line',
    data: {
      labels: charts.horasLabels,
      datasets: [
        {
          label: 'Reservas',
          data: charts.horasData,
          borderColor: C_REAL,
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          backgroundColor: 'rgba(8,145,178,.10)',
          pointRadius: 4,
          pointHoverRadius: 6,
          pointBackgroundColor: C_REAL,
          pointBorderColor: '#fff',
          pointBorderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tip,
          callbacks: {
            title: (i) => `${i[0].label} hrs`,
            label: (i) => ` ${i.parsed.y} reservas`
          }
        }
      },
      scales: {
        x: { grid: { display: false }, border: { color: '#CBD5E1' } },
        y: {
          beginAtZero: true,
          grid,
          border: { display: false },
          ticks: { padding: 8 },
          title: { display: true, text: 'Reservas iniciadas' }
        }
      }
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  const savedPin = getSavedPin();
  if (savedPin) {
    if ($('pinInput')) $('pinInput').value = savedPin;
    await autenticarPin();
  }

  window.onDemoReset = () => {
    if (AdminState.autenticado) {
      cargarDashboardAdmin();
    }
  };

  initRealtimeSocket({
    onStateChange: () => {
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
    }
  });
});
