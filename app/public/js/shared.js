/* =====================================================================
   ProviTech Solutions | Hub Providencia — Núcleo Compartido Frontend
   - Sincronización de hora con el servidor
   - Cliente Socket.IO con reconexión automática e indicador de estado
   - Validación de RUT (Módulo 11)
   - Helpers de formato de duración, fecha, toasts y API Fetch
===================================================================== */

if (window.tailwind) {
  window.tailwind.config = {
    theme: {
      extend: {
        fontFamily: {
          sans: ['Montserrat', 'Inter', 'system-ui', 'sans-serif'],
          mono: ['JetBrains Mono', 'ui-monospace', 'monospace']
        },
        colors: {
          navy: {
            50: '#F1F4F6',
            100: '#DDE4E9',
            600: '#3D4954',
            700: '#2F3942',
            800: '#252E36',
            900: '#1E252B',
            950: '#151B20'
          },
          provi: {
            50: '#EDF7FA',
            100: '#D4ECF4',
            200: '#A9D9E8',
            300: '#72C1D9',
            400: '#47AECB',
            500: '#339AB9',
            600: '#26829F',
            700: '#1D667E',
            800: '#174F62'
          }
        },
        boxShadow: {
          card: '0 1px 3px rgba(30,37,43,.05), 0 8px 24px -8px rgba(30,37,43,.10)'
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
const fmtHoraIso = (iso) => {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fmtDuracion = (min) => {
  const m = Math.max(0, Math.round(Number(min || 0)));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
};
const minutosDesde = (iso, nowMs = serverNow()) => {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.max(1, Math.round((nowMs - t) / 60000));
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
    txt: 'Pendiente Check-in',
    cls: 'bg-amber-100 text-amber-800 border-amber-200',
    dark: 'bg-amber-400/15 text-amber-200 border-amber-300/30',
    icon: 'hourglass'
  },
  en_uso: {
    txt: 'En Uso',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dark: 'bg-emerald-400/15 text-emerald-200 border-emerald-300/40',
    icon: 'circle-check-big'
  },
  completada: {
    txt: 'Finalizada',
    cls: 'bg-teal-50 text-teal-800 border-teal-200',
    dark: 'bg-teal-400/15 text-teal-200 border-teal-300/30',
    icon: 'check-check'
  },
  liberada_no_show: {
    txt: 'No-Show',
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
    txt: 'Liberada',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
    dark: 'bg-slate-500/20 text-slate-300 border-slate-400/30',
    icon: 'x'
  }
};

const ESPACIOS = [
  {
    id: 'imp3d',
    nombre: 'Impresión 3D',
    icon: 'box',
    unidades: [{ id: 'imp3d', nombre: 'Impresión 3D', cat: 0 }]
  },
  {
    id: 'laser',
    nombre: 'Corte Láser',
    icon: 'zap',
    unidades: [{ id: 'laser', nombre: 'Corte Láser', cat: 1 }]
  },
  {
    id: 'salas',
    nombre: 'Salas Reunión',
    icon: 'users',
    unidades: [
      { id: 'sala1', nombre: 'Sala 1', aforo: '5 personas', cat: 2 },
      { id: 'sala4', nombre: 'Sala 4', aforo: '15 personas', cat: 3 }
    ]
  },
  {
    id: 'cowork',
    nombre: 'Cowork y Gamer',
    icon: 'laptop',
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
function toast(titulo, detalle = '', tipo = 'ok', linkUrl = null, linkText = 'Ver correo') {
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
    <div class="min-w-0 flex-1">
      <div class="font-semibold text-sm text-navy-900">${esc(titulo)}</div>
      ${detalle ? `<div class="text-xs text-slate-500 mt-0.5">${esc(detalle)}</div>` : ''}
      ${
        linkUrl
          ? `<a href="${esc(linkUrl)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 mt-1.5 text-xs font-bold text-provi-700 hover:underline">${esc(linkText)} ↗</a>`
          : ''
      }
    </div>`;
  container.appendChild(el);
  if (window.lucide) window.lucide.createIcons();
  setTimeout(() => {
    el.style.transition = 'opacity .3s';
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 300);
  }, linkUrl ? 9000 : 4200);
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

/* ---- Reiniciar Demo Global ---- */
async function resetDemoGlobal() {
  try {
    await apiFetch('/api/demo/reset', { method: 'POST' });
    setStoredRut('');
    toast('Datos restaurados', 'Base de datos reiniciada.', 'info');
    if (typeof window.onDemoReset === 'function') {
      window.onDemoReset();
    } else {
      window.location.reload();
    }
  } catch (err) {
    toast('Error al reiniciar', err.message, 'bad');
  }
}

/* ---- Cliente Socket.IO con Indicador de Estado de Conexión ---- */
let socketInstance = null;

function updateConnectionIndicators(connected) {
  const offlineBanner = $('offlineBanner');
  if (offlineBanner) {
    offlineBanner.classList.toggle('hidden', connected);
  }
  const totemOff = $('totemOfflineOverlay');
  if (totemOff) {
    totemOff.classList.toggle('hidden', connected);
  }
  const connDot = $('totemConnDot');
  const connLabel = $('totemConnLabel');
  if (connDot && connLabel) {
    connDot.className = connected
      ? 'inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400 animate-pulse'
      : 'inline-flex rounded-full h-2.5 w-2.5 bg-rose-400';
    connLabel.textContent = connected ? 'En línea' : 'Reconectando';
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

  socketInstance.on('cowork_actualizado', (payload) => {
    if (payload) syncServerTime(payload.serverTime);
    if (typeof handlers.onCoworkChange === 'function') handlers.onCoworkChange(payload);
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

  socketInstance.on('camara_stream_update', (payload) => {
    if (typeof handlers.onCamaraStream === 'function') handlers.onCamaraStream(payload);
  });

  socketInstance.on('camara_desconectada', (payload) => {
    if (typeof handlers.onCamaraStop === 'function') handlers.onCamaraStop(payload);
  });

  setInterval(() => {
    if (socketInstance && socketInstance.connected) {
      socketInstance.emit('ping_clock', (res) => {
        if (res) syncServerTime(res.serverTime, res.demoMode);
      });
    }
  }, 15000);

  return socketInstance;
}
