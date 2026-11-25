/* =====================================================================
   ProviTech Solutions | Hub Providencia — Controlador Panel Admin Municipal (/admin)
   - Protección con PIN validado en servidor (ADMIN_PIN en .env)
   - KPIs reales calculados desde MongoDB
   - Gráficos Chart.js en tiempo real
   - Inspector de Base de Datos NoSQL (usuarios, espacios_reglas, reservas_trazabilidad)
   - Control remoto del Modo Demo en el servidor
===================================================================== */

const STORAGE_PIN_KEY = 'provitech_admin_pin';
const C_REAL = '#0891B2';
const C_GHOST = '#E2603A';

const AdminState = {
  pin: '',
  autenticado: false,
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

    toast('Acceso Municipal Concedido', 'Cargando métricas y colecciones NoSQL en tiempo real.', 'ok');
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
  toast('Panel bloqueado', 'Ingresa el PIN nuevamente para acceder.', 'info');
}

async function cargarDashboardAdmin() {
  if (!AdminState.autenticado || !AdminState.pin) return;

  try {
    const data = await apiFetch('/api/admin/dashboard', {
      headers: { 'x-admin-pin': AdminState.pin }
    });
    AdminState.dashboardData = data;
    renderAppHeader({
      activePage: 'admin',
      pendingCount: data.kpis?.pendientesAhora || 0
    });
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

  // Actualizar botón de Modo Demo
  const btnDemo = $('btnToggleDemoMode');
  const dotDemo = $('dotDemoMode');
  const txtDemo = $('txtDemoMode');
  if (btnDemo && dotDemo && txtDemo) {
    if (data.demoMode) {
      btnDemo.className =
        'rounded-full border px-3.5 py-2 text-xs font-semibold flex items-center gap-2 transition shadow-sm bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-amber-500 animate-pulse';
      txtDemo.textContent = 'Modo Demo Activo (Tolerancia inmediata 15m)';
    } else {
      btnDemo.className =
        'rounded-full border px-3.5 py-2 text-xs font-semibold flex items-center gap-2 transition shadow-sm bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100';
      dotDemo.className = 'inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500';
      txtDemo.textContent = 'Modo Horario Oficial (Inicio de bloque + 15m)';
    }
  }

  // Renderizar los 4 KPIs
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

  // Renderizar o actualizar los 2 gráficos Chart.js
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

  renderInspectorNoSQL();
  if (window.lucide) window.lucide.createIcons();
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
  renderAppHeader({ activePage: 'admin', pendingCount: 0 });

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
    onReservaExpirada: (payload) => {
      if (AdminState.autenticado) {
        const r = payload?.reserva;
        if (r) {
          toast('No-Show registrado en métricas', `${r.espacio_nombre} · +1 bloque recuperado`, 'bad');
        }
        cargarDashboardAdmin();
      }
    },
    onCheckinConfirmado: (payload) => {
      if (AdminState.autenticado) {
        const r = payload?.reserva;
        if (r) {
          toast('Check-in registrado en métricas', `${r.usuario_nombre} · ${r.espacio_nombre}`, 'ok');
        }
        cargarDashboardAdmin();
      }
    },
    onConfigChange: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    },
    onDemoReset: () => {
      if (AdminState.autenticado) cargarDashboardAdmin();
    }
  });
});
