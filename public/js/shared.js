/* =====================================================================
   ProviTech Solutions | Hub Providencia — Núcleo Compartido Frontend
   - Sincronización de hora con el servidor
   - Cliente Socket.IO con reconexión automática e indicador de estado
   - Validación de RUT (Módulo 11)
   - Sistema de notificaciones Toast y Barra de Navegación Multipágina
===================================================================== */

// Configuración del tema Tailwind (ejecutado si tailwind está cargado)
if (window.tailwind) {
  window.tailwind.config = {
    theme: {
      extend: {
        fontFamily: {
          sans: ['Inter', 'Roboto', 'system-ui', 'sans-serif'],
          mono: ['JetBrains Mono', 'ui-monospace', 'monospace']
        },
        colors: {
          navy: {
            50: '#EEF3FB',
            100: '#D9E3F5',
            600: '#1F4287',
            700: '#17346E',
            800: '#102A5C',
            900: '#0A1F44',
            950: '#06142E'
          },
          provi: {
            50: '#E6FAFC',
            100: '#C3F1F6',
            300: '#5FD6E3',
            400: '#22C3D6',
            500: '#00B0C7',
            600: '#0891B2',
            700: '#006F78'
          }
        },
        boxShadow: {
          card: '0 1px 2px rgba(10,31,68,.04), 0 6px 20px -6px rgba(10,31,68,.10)'
        }
      }
    }
  };
}

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addMin = (hhmm, m) => {
  const [h, mi] = String(hhmm).split(':').map(Number);
  const t = h * 60 + mi + m;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
};
const fmtTimer = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};
const fechaCorta = (k) => {
  if (!k) return '';
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CL', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
};

/* ---- Reloj sincronizado con el servidor ---- */
let serverOffsetMs = 0;
let serverDemoMode = true;

function syncServerTime(serverTime, demoMode) {
  if (typeof serverTime === 'number' && serverTime > 0) {
    serverOffsetMs = serverTime - Date.now();
  }
  if (typeof demoMode === 'boolean') {
    serverDemoMode = demoMode;
  }
}

function serverNow() {
  return Date.now() + serverOffsetMs;
}

/* ---- RUT Chileno (Módulo 11) ---- */
const rutClean = (v) => String(v ?? '').replace(/[^0-9kK]/g, '').toUpperCase();

function rutDV(cuerpo) {
  let s = 0;
  let m = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    s += Number(cuerpo[i]) * m;
    m = m === 7 ? 2 : m + 1;
  }
  const r = 11 - (s % 11);
  return r === 11 ? '0' : r === 10 ? 'K' : String(r);
}

function rutFormat(v) {
  const c = rutClean(v);
  if (c.length < 2) return c;
  const cuerpo = c.slice(0, -1);
  const dv = c.slice(-1);
  return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
}

function rutValid(v) {
  const c = rutClean(v);
  if (!/^\d{7,8}[0-9K]$/.test(c)) return false;
  return rutDV(c.slice(0, -1)) === c.slice(-1);
}

const rutMask = (r) => rutFormat(r).replace(/\.(\d{3})-/, '.***-');

/* ---- Constantes de Espacios y Estados ---- */
const TOLERANCIA_MS = 15 * 60 * 1000;
const ACTIVOS = ['pendiente_checkin', 'en_uso', 'agendada'];

const ESTADO_UI = {
  pendiente_checkin: {
    txt: 'En espera de Check-in',
    cls: 'bg-amber-100 text-amber-800 border-amber-200',
    dark: 'bg-amber-400/15 text-amber-200 border-amber-300/30',
    icon: 'hourglass'
  },
  en_uso: {
    txt: 'En Uso (Confirmado)',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dark: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/40',
    icon: 'circle-check-big'
  },
  liberada_no_show: {
    txt: 'Liberada por Inasistencia (No-Show)',
    cls: 'bg-rose-100 text-rose-800 border-rose-200',
    dark: 'bg-rose-500/20 text-rose-200 border-rose-300/40',
    icon: 'ghost'
  },
  agendada: {
    txt: 'Agendada',
    cls: 'bg-sky-100 text-sky-800 border-sky-200',
    dark: 'bg-sky-400/15 text-sky-200 border-sky-300/30',
    icon: 'calendar-check'
  },
  cancelada: {
    txt: 'Cancelada',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
    dark: 'bg-slate-500/20 text-slate-300 border-slate-400/30',
    icon: 'x'
  }
};

const ESPACIOS = [
  {
    id: 'imp3d',
    nombre: 'Laboratorio Impresión 3D',
    icon: 'box',
    badge: 'Modalidad por Cupos (1-2h / 3-5h) · 30 min presenciales requeridos',
    desc: 'Deja tu pieza imprimiendo: solo necesitas estar presente para la configuración.',
    unidades: [{ id: 'imp3d', nombre: 'Impresión 3D', cat: 0 }]
  },
  {
    id: 'laser',
    nombre: 'Laboratorio Corte Láser',
    icon: 'zap',
    badge: 'Bloques rígidos de 30 min',
    desc: 'Uso supervisado de la cortadora. Bloques exactos, sin extensiones.',
    unidades: [{ id: 'laser', nombre: 'Corte Láser', cat: 1 }]
  },
  {
    id: 'salas',
    nombre: 'Salas de Reuniones',
    sub: 'Sala 1: 5 pax | Sala 4: 15 pax',
    icon: 'users',
    badge: 'Bloques de 1 hora · Máx. 7 días de anticipación',
    desc: 'Reuniones de equipo, mentorías y talleres pequeños.',
    unidades: [
      { id: 'sala1', nombre: 'Sala 1', aforo: '5 personas', cat: 2 },
      { id: 'sala4', nombre: 'Sala 4', aforo: '15 personas', cat: 3 }
    ]
  },
  {
    id: 'cowork',
    nombre: 'Cowork y Lab Videojuegos',
    icon: 'gamepad-2',
    badge: 'Pase Diario Libre',
    desc: 'Uso libre durante toda la jornada, sin bloques horarios.',
    unidades: [
      { id: 'cowork', nombre: 'Cowork', cupos: 40, cat: 4 },
      { id: 'gamer', nombre: 'Lab Videojuegos', cupos: 12, cat: 4 }
    ]
  }
];

const UNIDAD = {};
ESPACIOS.forEach((e) => e.unidades.forEach((u) => (UNIDAD[u.id] = { ...u, espacio: e })));

/* ---- Persistencia de Sesión de Usuario en Navegador ---- */
const STORAGE_RUT_KEY = 'provitech_active_rut';

function getStoredRut() {
  try {
    return localStorage.getItem(STORAGE_RUT_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredRut(rut) {
  try {
    if (rut) localStorage.setItem(STORAGE_RUT_KEY, rutFormat(rut));
    else localStorage.removeItem(STORAGE_RUT_KEY);
  } catch {
    // ignore storage errors
  }
}

/* ---- Sistema de Notificaciones Toast ---- */
function toast(titulo, detalle = '', tipo = 'ok') {
  const container = $('toasts');
  if (!container) return;
  const cfg = {
    ok: ['circle-check-big', 'text-emerald-600', 'border-emerald-200'],
    warn: ['triangle-alert', 'text-amber-600', 'border-amber-200'],
    bad: ['ghost', 'text-rose-600', 'border-rose-200'],
    info: ['info', 'text-provi-600', 'border-provi-100']
  }[tipo] || ['info', 'text-provi-600', 'border-provi-100'];

  const el = document.createElement('div');
  el.className = `toast bg-white rounded-xl shadow-xl border ${cfg[2]} p-3.5 flex gap-3 items-start`;
  el.innerHTML = `<i data-lucide="${cfg[0]}" class="w-5 h-5 shrink-0 mt-0.5 ${cfg[1]}"></i>
    <div class="min-w-0">
      <div class="font-semibold text-sm text-navy-900">${esc(titulo)}</div>
      ${detalle ? `<div class="text-xs text-slate-500 mt-0.5">${esc(detalle)}</div>` : ''}
    </div>`;
  container.appendChild(el);
  if (window.lucide) window.lucide.createIcons();
  setTimeout(() => {
    el.style.transition = 'opacity .3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, 4200);
}

/* ---- Cliente API Fetch Helper ---- */
async function apiFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (typeof data.serverTime === 'number') {
    syncServerTime(data.serverTime, data.demoMode);
  }
  if (!res.ok || data.ok === false) {
    const err = new Error(data.error || `Error HTTP ${res.status}`);
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data;
}

/* ---- Barra de Navegación Multipágina ---- */
const NAV_ITEMS = [
  { id: 'identidad', num: 1, title: 'Identidad Única', sub: 'Registro/Credencial QR', icon: 'user-round', href: '/' },
  { id: 'catalogo', num: 2, title: 'Catálogo y Reserva Inteligente', sub: 'Agenda en vivo', icon: 'calendar-days', href: '/catalogo' },
  { id: 'totem', num: 3, title: 'Tótem Recepción', sub: 'iPad Check-in Anti-Fantasmas', icon: 'tablet', href: '/totem' },
  { id: 'admin', num: 4, title: 'Panel Admin Municipal', sub: 'KPIs & NoSQL', icon: 'layout-dashboard', href: '/admin' }
];

function renderAppHeader({ activePage = 'identidad', pendingCount = 0, userSession = null } = {}) {
  const tabsEl = $('tabs');
  if (tabsEl) {
    tabsEl.innerHTML = NAV_ITEMS.map((item) => {
      const on = item.id === activePage;
      return `<a href="${item.href}" role="tab" aria-selected="${on}"
        class="group shrink-0 flex items-center gap-2 px-3.5 sm:px-4 py-3 text-sm font-medium border-b-[3px] transition whitespace-nowrap ${
          on
            ? 'border-provi-400 text-white'
            : 'border-transparent text-navy-100/70 hover:text-white hover:border-white/30'
        }">
        <i data-lucide="${item.icon}" class="w-4 h-4 ${on ? 'text-provi-300' : ''}"></i>
        <span>${item.num}. ${esc(item.title)}${
          item.sub ? ` <span class="hidden xl:inline font-normal opacity-70">(${esc(item.sub)})</span>` : ''
        }</span>
        ${
          item.id === 'totem' && pendingCount > 0
            ? `<span class="tabular text-[11px] font-bold bg-amber-400 text-navy-950 rounded-full px-1.5 min-w-[20px] text-center">${pendingCount}</span>`
            : ''
        }
      </a>`;
    }).join('');
  }

  const userBadge = $('navUserBadge');
  if (userBadge) {
    if (userSession && userSession.rut) {
      userBadge.innerHTML = `
        <a href="/" class="hidden sm:inline-flex items-center gap-2 rounded-full bg-provi-500/20 border border-provi-400/40 px-3 py-1.5 text-xs font-semibold text-provi-100 hover:bg-provi-500/30 transition" title="Sesión activa de Identidad Única">
          <i data-lucide="badge-check" class="w-3.5 h-3.5 text-emerald-300"></i>
          <span class="truncate max-w-[140px]">${esc(userSession.nombre.split(' ')[0])}</span>
          <span class="tabular text-provi-300">${esc(userSession.rut)}</span>
        </a>`;
    } else {
      userBadge.innerHTML = '';
    }
  }

  if (window.lucide) window.lucide.createIcons();
}

/* ---- Reiniciar Demo Global ---- */
async function resetDemoGlobal() {
  try {
    await apiFetch('/api/demo/reset', { method: 'POST' });
    setStoredRut('');
    toast('Demo reiniciada', 'Base de datos restaurada con las semillas de prueba.', 'info');
    if (typeof window.onDemoReset === 'function') {
      window.onDemoReset();
    } else {
      window.location.reload();
    }
  } catch (err) {
    toast('Error al reiniciar demo', err.message, 'bad');
  }
}

/* ---- Cliente Socket.IO con Indicador de Estado de Conexión ---- */
let socketInstance = null;

function updateConnectionIndicators(connected) {
  document.querySelectorAll('[data-conn-dot]').forEach((el) => {
    el.className = connected
      ? 'relative inline-flex rounded-full h-2 w-2 bg-emerald-400'
      : 'relative inline-flex rounded-full h-2 w-2 bg-rose-400';
  });
  document.querySelectorAll('[data-conn-ping]').forEach((el) => {
    el.className = connected
      ? 'animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75'
      : 'animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75';
  });
  document.querySelectorAll('[data-conn-text]').forEach((el) => {
    el.textContent = connected
      ? 'Arquitectura Open Source & NoSQL Activa'
      : 'Sin conexión con servidor · Reconectando…';
  });
  const offlineBanner = $('offlineBanner');
  if (offlineBanner) {
    offlineBanner.classList.toggle('hidden', connected);
  }
}

function initRealtimeSocket(handlers = {}) {
  if (!window.io) return null;
  if (socketInstance) return socketInstance;

  socketInstance = window.io({
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 4000
  });

  socketInstance.on('connect', () => {
    updateConnectionIndicators(true);
    socketInstance.emit('ping_clock', (res) => {
      if (res) syncServerTime(res.serverTime, res.demoMode);
    });
    if (typeof handlers.onConnect === 'function') handlers.onConnect();
  });

  socketInstance.on('disconnect', () => {
    updateConnectionIndicators(false);
    if (typeof handlers.onDisconnect === 'function') handlers.onDisconnect();
  });

  socketInstance.on('server_sync', (payload) => {
    if (payload) syncServerTime(payload.serverTime, payload.demoMode);
    if (typeof handlers.onSync === 'function') handlers.onSync(payload);
  });

  socketInstance.on('estado_actualizado', (payload) => {
    if (payload) syncServerTime(payload.serverTime, payload.demoMode);
    if (typeof handlers.onStateChange === 'function') handlers.onStateChange(payload);
  });

  socketInstance.on('reserva_expirada', (payload) => {
    if (payload) syncServerTime(payload.serverTime);
    if (typeof handlers.onReservaExpirada === 'function') handlers.onReservaExpirada(payload);
  });

  socketInstance.on('checkin_confirmado', (payload) => {
    if (payload) syncServerTime(payload.serverTime);
    if (typeof handlers.onCheckinConfirmado === 'function') handlers.onCheckinConfirmado(payload);
  });

  socketInstance.on('demo_reiniciada', (payload) => {
    if (payload) syncServerTime(payload.serverTime);
    setStoredRut('');
    if (typeof handlers.onDemoReset === 'function') handlers.onDemoReset(payload);
  });

  socketInstance.on('config_actualizada', (payload) => {
    if (payload) syncServerTime(payload.serverTime, payload.demoMode);
    if (typeof handlers.onConfigChange === 'function') handlers.onConfigChange(payload);
  });

  // Sincronizar reloj periódicamente cada 15s
  setInterval(() => {
    if (socketInstance && socketInstance.connected) {
      socketInstance.emit('ping_clock', (res) => {
        if (res) syncServerTime(res.serverTime, res.demoMode);
      });
    }
  }, 15000);

  return socketInstance;
}
