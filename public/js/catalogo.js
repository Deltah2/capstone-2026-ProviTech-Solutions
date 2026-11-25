/* =====================================================================
   ProviTech Solutions | Hub Providencia — Módulo Catálogo y Reserva Inteligente
   Conectado a /api/disponibilidad, /api/reservas y Socket.IO en tiempo real
===================================================================== */

const CatalogoState = {
  hoy: dateKey(),
  espacioSel: 'imp3d',
  subSel: { salas: 'sala1', cowork: 'cowork' },
  cupo3d: 'corto',
  fechaSel: dateKey(),
  disponibilidad: {},
  misReservas: [],
  user: null,
  pendientesGlobalCount: 0,
  loading: false
};

function unidadActualCatalogo() {
  const e = ESPACIOS.find((x) => x.id === CatalogoState.espacioSel);
  if (!e) return 'imp3d';
  return e.unidades.length > 1 ? CatalogoState.subSel[e.id] : e.unidades[0].id;
}

async function cargarDisponibilidadCatalogo() {
  try {
    const rut = CatalogoState.user?.rut || getStoredRut() || '';
    const q = new URLSearchParams({
      fecha: CatalogoState.fechaSel,
      ...(rut ? { rut } : {})
    });
    const data = await apiFetch(`/api/disponibilidad?${q.toString()}`);
    CatalogoState.hoy = data.hoy || dateKey();
    CatalogoState.disponibilidad = data.disponibilidad || {};
    CatalogoState.misReservas = data.misReservas || [];

    // Contar pendientes totales para el badge de navegación
    let pendCount = 0;
    Object.values(CatalogoState.disponibilidad).forEach((d) => {
      if (d.slots) {
        pendCount += d.slots.filter((s) => s.reserva_estado === 'pendiente_checkin').length;
      }
    });
    CatalogoState.pendientesGlobalCount = pendCount;

    renderCatalogoUI();
    renderMisReservasWidget();
  } catch (err) {
    console.error('[Catálogo] Error al cargar disponibilidad:', err.message);
  }
}

function selEspacio(id) {
  CatalogoState.espacioSel = id;
  if (id !== 'salas' && CatalogoState.fechaSel !== CatalogoState.hoy) {
    CatalogoState.fechaSel = CatalogoState.hoy;
    cargarDisponibilidadCatalogo();
    return;
  }
  renderCatalogoUI();
}

function selSub(id) {
  CatalogoState.subSel[CatalogoState.espacioSel] = id;
  renderCatalogoUI();
}

function selFecha(k) {
  CatalogoState.fechaSel = k;
  cargarDisponibilidadCatalogo();
}

function selCupo(c) {
  CatalogoState.cupo3d = c;
  renderCatalogoUI();
}

function renderCatalogoUI() {
  const espaciosEl = $('espacios');
  const agendaEl = $('agenda');
  if (!espaciosEl || !agendaEl) return;

  const HOY = CatalogoState.hoy;

  espaciosEl.innerHTML = ESPACIOS.map((e) => {
    const on = e.id === CatalogoState.espacioSel;
    // Calcular resumen rápido de disponibilidad de la unidad principal
    const uidCard = e.unidades.length > 1 ? CatalogoState.subSel[e.id] : e.unidades[0].id;
    const dispCard = CatalogoState.disponibilidad[uidCard];
    let libreBadge = '';
    if (dispCard) {
      const nLibres = dispCard.tipo === 'pase_diario' ? dispCard.cupos?.libres ?? 0 : dispCard.libres ?? 0;
      libreBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${
        nLibres > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
      }">${nLibres} ${dispCard.tipo === 'pase_diario' ? 'cupos' : 'bloques'} libres</span>`;
    }

    return `<button type="button" onclick="selEspacio('${e.id}')" aria-pressed="${on}"
      class="text-left rounded-2xl border-2 p-4 transition bg-white shadow-card hover:-translate-y-0.5 flex flex-col justify-between ${
        on ? 'border-provi-500 ring-4 ring-provi-100' : 'border-transparent hover:border-slate-200'
      }">
      <div>
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 shrink-0 rounded-xl grid place-items-center ${
              on ? 'bg-navy-800 text-white' : 'bg-navy-50 text-navy-800'
            }">
              <i data-lucide="${e.icon}" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0">
              <div class="font-semibold text-navy-900 leading-tight">${esc(e.nombre)}</div>
              ${e.sub ? `<div class="text-xs text-slate-500">${esc(e.sub)}</div>` : ''}
            </div>
          </div>
          ${libreBadge}
        </div>
        <p class="text-sm text-slate-500 mt-3">${esc(e.desc)}</p>
      </div>
      <div class="mt-3 inline-flex items-start gap-1.5 text-xs font-semibold rounded-lg px-2.5 py-1.5 ${
        on ? 'bg-provi-50 text-provi-700 border border-provi-100' : 'bg-slate-50 text-slate-600 border border-slate-200'
      }">
        <i data-lucide="scale" class="w-3.5 h-3.5 shrink-0 mt-px"></i>
        <span>${esc(e.badge)}</span>
      </div>
    </button>`;
  }).join('');

  const e = ESPACIOS.find((x) => x.id === CatalogoState.espacioSel);
  const uid = unidadActualCatalogo();
  const u = UNIDAD[uid];
  const fecha = CatalogoState.fechaSel;
  const disp = CatalogoState.disponibilidad[uid];

  const seg = (items, sel, fn) =>
    `<div class="inline-flex rounded-xl bg-slate-100 p-1">${items
      .map(
        ([id, txt]) =>
          `<button type="button" onclick="${fn}('${id}')" class="px-3.5 py-1.5 rounded-lg text-sm font-semibold transition ${
            sel === id ? 'bg-white text-navy-900 shadow-sm' : 'text-slate-500 hover:text-navy-900'
          }">${esc(txt)}</button>`
      )
      .join('')}</div>`;

  let controles = '';
  if (e.unidades.length > 1) {
    controles += seg(
      e.unidades.map((x) => [x.id, x.nombre + (x.aforo ? ` · ${x.aforo}` : '')]),
      uid,
      'selSub'
    );
  }
  if (e.id === 'imp3d') {
    controles += seg(
      [
        ['corto', 'Cupo corto · 1-2 h'],
        ['largo', 'Cupo largo · 3-5 h']
      ],
      CatalogoState.cupo3d,
      'selCupo'
    );
  }

  let fechas = '';
  if (e.id === 'salas') {
    const [hy, hm, hd] = HOY.split('-').map(Number);
    const dias = [...Array(8)].map((_, i) => {
      const d = new Date(hy, hm - 1, hd + i);
      return d;
    });
    fechas = `<div class="mt-4">
      <div class="text-xs font-medium text-slate-500 mb-2 flex items-center gap-1.5">
        <i data-lucide="calendar-range" class="w-3.5 h-3.5"></i>
        Ventana de reserva: hoy + 7 días (regla de anticipación máxima en servidor)
      </div>
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        ${dias
          .map((d, i) => {
            const k = dateKey(d);
            const on = k === fecha;
            return `<button type="button" onclick="selFecha('${k}')"
              class="shrink-0 w-16 rounded-xl border py-2 text-center transition ${
                on
                  ? 'bg-navy-800 border-navy-800 text-white'
                  : 'bg-white border-slate-200 text-slate-600 hover:border-provi-400'
              }">
              <div class="text-[11px] uppercase font-medium opacity-80">${
                i === 0 ? 'Hoy' : d.toLocaleDateString('es-CL', { weekday: 'short' }).replace('.', '')
              }</div>
              <div class="text-lg font-bold tabular leading-tight">${d.getDate()}</div>
            </button>`;
          })
          .join('')}
        <div class="shrink-0 w-16 rounded-xl border border-dashed border-slate-200 py-2 text-center text-slate-300" title="Fuera de la ventana de 7 días">
          <i data-lucide="lock" class="w-4 h-4 mx-auto mt-1"></i>
          <div class="text-[10px] mt-1">+7 días</div>
        </div>
      </div>
    </div>`;
  }

  let cuerpo = '';
  if (e.id === 'cowork') {
    const c = disp?.cupos || { total: u.cupos, usados: 0, libres: u.cupos, porcentaje: 0 };
    const mia = disp?.mi_reserva || CatalogoState.misReservas.find((r) => r.espacio_id === uid && r.fecha === HOY);
    const pct = c.porcentaje ?? Math.round((c.usados / c.total) * 100);
    cuerpo = `<div class="mt-5 grid md:grid-cols-5 gap-5 items-center">
      <div class="md:col-span-3">
        <div class="flex items-end justify-between">
          <div>
            <div class="text-sm text-slate-500">Aforo de hoy · ${esc(u.nombre)}</div>
            <div class="text-3xl font-bold text-navy-900 tabular">
              ${c.libres} <span class="text-base font-medium text-slate-500">cupos libres de ${c.total}</span>
            </div>
          </div>
          <div class="text-sm font-semibold text-slate-500 tabular">${pct}% ocupado</div>
        </div>
        <div class="mt-3 h-3 rounded-full bg-slate-100 overflow-hidden">
          <div class="h-full rounded-full bg-provi-600 transition-all" style="width:${pct}%"></div>
        </div>
        <p class="text-xs text-slate-500 mt-3 flex items-center gap-1.5">
          <i data-lucide="info" class="w-3.5 h-3.5"></i>
          Jornada 09:00–18:00 · entrada y salida libre · check-in en tótem al llegar (tolerancia 15 min).
        </p>
      </div>
      <div class="md:col-span-2">
        ${
          mia
            ? `<div class="rounded-xl border-2 border-provi-500 bg-provi-50 p-4 text-center">
                <div class="font-semibold text-provi-700 flex items-center justify-center gap-1.5">
                  <i data-lucide="ticket-check" class="w-5 h-5"></i> Ya tienes tu Pase Diario
                </div>
                <div class="text-xs text-slate-600 mt-1">${esc(ESTADO_UI[mia.estado]?.txt || mia.estado)}</div>
              </div>`
            : `<button type="button" onclick="reservarSlot('${uid}','DIA')" ${c.libres ? '' : 'disabled'}
                class="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold py-4 flex items-center justify-center gap-2 transition shadow-md">
                <i data-lucide="ticket" class="w-5 h-5"></i> Solicitar Pase Diario
              </button>`
        }
      </div>
    </div>`;
  } else {
    const slots = disp?.slots || [];
    const ui = {
      disponible: [
        'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-500 cursor-pointer',
        'circle-plus',
        'Disponible'
      ],
      ocupado: ['bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed', 'lock', 'Ocupado'],
      pendiente: ['bg-amber-50 border-amber-300 text-amber-800 cursor-not-allowed', 'hourglass', 'En espera de Check-in'],
      mine: ['bg-provi-50 border-provi-500 text-provi-700 ring-2 ring-provi-300 cursor-default', 'user-check', 'Tu reserva'],
      na: ['bg-white border-dashed border-slate-200 text-slate-300 cursor-not-allowed', 'ban', 'No aplica a este cupo']
    };

    cuerpo = `<div class="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-emerald-400"></span>Disponible</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-slate-300"></span>Ocupado</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-amber-400"></span>En espera de Check-in (15 min)</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-provi-500"></span>Tu reserva</span>
      </div>
      <div class="mt-3 grid grid-cols-2 sm:grid-cols-3 ${
        uid === 'laser' ? 'lg:grid-cols-6' : 'lg:grid-cols-5 xl:grid-cols-9'
      } gap-2.5">
      ${slots
        .map((slotObj) => {
          const s = slotObj.slot;
          let st = slotObj.estado;
          const h = Number(s.slice(0, 2));
          if (uid === 'imp3d' && st === 'disponible' && h > (CatalogoState.cupo3d === 'largo' ? 13 : 16)) {
            st = 'na';
          }
          const [cls, ic, txt] = ui[st] || ui.disponible;
          const fin = uid === 'imp3d' ? 'config. 30-45 min' : '– ' + addMin(s, uid === 'laser' ? 30 : 60);
          const remMs = slotObj.deadline_ts ? Math.max(0, slotObj.deadline_ts - serverNow()) : null;

          return `<button type="button" ${st === 'disponible' ? `onclick="reservarSlot('${uid}','${s}')"` : 'disabled'}
            title="${txt}" class="rounded-xl border p-2.5 text-left transition ${cls}">
            <div class="font-bold tabular text-[15px] leading-tight">
              ${esc(s)} <span class="font-medium text-xs opacity-70">${esc(fin)}</span>
            </div>
            <div class="text-[11px] font-semibold mt-1 flex items-center gap-1">
              <i data-lucide="${ic}" class="w-3 h-3 shrink-0"></i>
              <span class="truncate">${
                slotObj.reserva_estado === 'pendiente_checkin' && remMs !== null
                  ? `Espera <span class="tabular" data-deadline="${slotObj.deadline_ts}">${fmtTimer(remMs)}</span>`
                  : esc(txt)
              }</span>
            </div>
          </button>`;
        })
        .join('')}
      </div>
      ${
        uid === 'imp3d'
          ? `<p class="text-xs text-slate-500 mt-3 flex items-center gap-1.5">
              <i data-lucide="info" class="w-3.5 h-3.5 shrink-0"></i>
              Eliges la hora de inicio: solo debes estar presente 30-45 min para configurar. La impresión continúa sola (${
                CatalogoState.cupo3d === 'largo' ? '3-5 h · último inicio 13:00' : '1-2 h · último inicio 16:00'
              }).
            </p>`
          : ''
      }`;
  }

  agendaEl.innerHTML = `<div class="bg-white rounded-2xl shadow-card border border-slate-200/70 p-5 sm:p-6">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 class="font-semibold text-navy-900 text-lg flex items-center gap-2">
          <i data-lucide="${e.icon}" class="w-5 h-5 text-provi-600"></i>
          ${esc(e.nombre)}${e.unidades.length > 1 ? ` · ${esc(u.nombre)}` : ''}
        </h2>
        <div class="text-sm text-slate-500">
          ${fecha === HOY ? 'Hoy' : fechaCorta(fecha)} · 09:00 a 18:00 · <span class="font-medium text-provi-700">${esc(e.badge)}</span>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">${controles}</div>
    </div>
    ${fechas}
    ${cuerpo}
  </div>`;

  if (window.lucide) window.lucide.createIcons();
}

function renderMisReservasWidget() {
  const container = $('misReservas');
  if (!container) return;

  const HOY = CatalogoState.hoy;
  const mias = CatalogoState.misReservas.filter((r) => ACTIVOS.includes(r.estado));

  container.innerHTML = `
    <div class="flex items-center justify-between mb-3">
      <h3 class="font-semibold text-navy-900 flex items-center gap-2">
        <i data-lucide="calendar-check" class="w-5 h-5 text-provi-600"></i> Mis reservas activas
      </h3>
      <span class="tabular text-xs font-bold bg-navy-50 text-navy-800 rounded-full px-2.5 py-0.5">${mias.length}</span>
    </div>
    ${
      mias.length
        ? `<ul class="space-y-2.5">${mias
            .map((r) => {
              const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
              const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;
              return `<li class="rounded-xl border border-slate-200 p-3 bg-white">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-semibold text-sm text-navy-900 truncate">${esc(r.espacio_nombre)}</div>
                    <div class="text-xs text-slate-500 tabular">
                      ${r.fecha === HOY ? 'Hoy' : fechaCorta(r.fecha)} · ${
                r.slot === 'DIA' ? 'Pase diario (09:00–18:00)' : r.bloque.inicio + '–' + r.bloque.fin
              }
                    </div>
                  </div>
                  <span class="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold border rounded-full px-2 py-0.5 ${e.cls}">
                    <i data-lucide="${e.icon}" class="w-3 h-3"></i>
                    ${
                      r.estado === 'pendiente_checkin' && r.deadline_ts
                        ? `Check-in <span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>`
                        : esc(e.txt)
                    }
                  </span>
                </div>
                ${
                  r.estado !== 'en_uso'
                    ? `<div class="mt-2.5 flex gap-2">
                        <a href="/totem" class="flex-1 text-xs font-semibold text-provi-700 bg-provi-50 hover:bg-provi-100 border border-provi-200 rounded-lg py-2 flex items-center justify-center gap-1.5 transition">
                          <i data-lucide="tablet" class="w-3.5 h-3.5"></i> Ir a Check-in Tótem
                        </a>
                        <button type="button" onclick="cancelarReserva('${r._id}')"
                          class="flex-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-100 rounded-lg py-2 flex items-center justify-center gap-1.5 transition">
                          <i data-lucide="x" class="w-3.5 h-3.5"></i> Cancelar en 1 clic
                        </button>
                      </div>`
                    : `<div class="mt-2 text-[11px] text-emerald-700 font-medium flex items-center gap-1">
                        <i data-lucide="shield-check" class="w-3.5 h-3.5"></i> Asistencia validada en recepción
                      </div>`
                }
              </li>`;
            })
            .join('')}</ul>`
        : `<div class="text-sm text-slate-500 rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center">
            ${
              CatalogoState.user
                ? 'Aún no tienes reservas activas.'
                : 'Crea o selecciona tu Identidad Única para asociar tus reservas.'
            }
            <br>
            <a href="/catalogo" class="mt-1 inline-block font-semibold text-provi-700 hover:underline">Explorar catálogo de espacios →</a>
          </div>`
    }`;

  if (window.lucide) window.lucide.createIcons();
}

async function reservarSlot(uid, slot) {
  const rut = CatalogoState.user?.rut || getStoredRut();
  if (!rut) {
    toast('Primero crea tu Identidad Única', 'Regístrate una sola vez para reservar sin formularios.', 'warn');
    const regSection = $('seccionIdentidad');
    if (regSection) {
      regSection.scrollIntoView({ behavior: 'smooth' });
      $('fRut')?.focus();
    } else {
      setTimeout(() => {
        window.location.href = '/?needAuth=1';
      }, 900);
    }
    return;
  }

  const fecha = UNIDAD[uid].espacio.id === 'salas' ? CatalogoState.fechaSel : CatalogoState.hoy;

  try {
    const res = await apiFetch('/api/reservas', {
      method: 'POST',
      body: JSON.stringify({
        rut,
        espacio_id: uid,
        slot,
        fecha,
        cupo: CatalogoState.cupo3d
      })
    });

    const r = res.reserva;
    toast(
      '¡Reserva confirmada!',
      `${r.espacio_nombre} · ${fecha === CatalogoState.hoy ? 'hoy' : fechaCorta(fecha)} ${
        slot === 'DIA' ? '(pase diario)' : r.bloque.inicio
      } · ${
        fecha === CatalogoState.hoy ? 'tienes 15 min de tolerancia para el check-in en el tótem.' : 'reserva agendada.'
      }`,
      'ok'
    );

    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') {
      window.onReservaChanged(r);
    }
  } catch (err) {
    toast('No se pudo reservar', err.message, 'warn');
    await cargarDisponibilidadCatalogo();
  }
}

async function cancelarReserva(id) {
  try {
    const res = await apiFetch(`/api/reservas/${encodeURIComponent(id)}/cancelar`, {
      method: 'POST'
    });
    const r = res.reserva;
    toast('Reserva cancelada', `${r.espacio_nombre} · el bloque volvió a estar disponible de inmediato.`, 'info');
    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') {
      window.onReservaChanged(r);
    }
  } catch (err) {
    toast('No se pudo cancelar', err.message, 'bad');
  }
}

// Actualizar contadores regresivos cada segundo usando la hora sincronizada del servidor
setInterval(() => {
  const now = serverNow();
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline'));
    if (!dl) return;
    const rem = Math.max(0, dl - now);
    el.textContent = fmtTimer(rem);
  });
}, 1000);
