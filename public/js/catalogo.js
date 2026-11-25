/* =====================================================================
   ProviTech Solutions | Hub Providencia — Módulo Catálogo, Agenda e Historial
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
  miHistorial: [],
  user: null,
  pendientesGlobalCount: 0,
  modoTotem: false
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
    CatalogoState.miHistorial = Array.isArray(data.miHistorial)
      ? data.miHistorial
      : CatalogoState.user?.reservas || data.misReservas || [];

    let pendCount = 0;
    Object.values(CatalogoState.disponibilidad).forEach((d) => {
      if (d.slots) {
        pendCount += d.slots.filter((s) => s.reserva_estado === 'pendiente_checkin').length;
      }
    });
    CatalogoState.pendientesGlobalCount = pendCount;

    renderCatalogoUI();
    renderMisReservasWidget();
    renderHistorialCompletoUI();
    actualizarContadoresReservaHeader();
  } catch (err) {
    console.error('[Catálogo] Error al cargar disponibilidad:', err.message);
  }
}

function actualizarContadoresReservaHeader() {
  const activasCount = CatalogoState.misReservas.filter((r) => ACTIVOS.includes(r.estado)).length;
  const totalCount = CatalogoState.miHistorial.length;

  const badge = $('badgeMisActivas');
  if (badge) {
    badge.textContent = String(activasCount);
    badge.classList.toggle('hidden', activasCount === 0);
  }
  const topCount = $('topCountReservas');
  if (topCount) {
    topCount.textContent = String(totalCount);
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
    const uidCard = e.unidades.length > 1 ? CatalogoState.subSel[e.id] : e.unidades[0].id;
    const dispCard = CatalogoState.disponibilidad[uidCard];
    let libreBadge = '';
    if (dispCard) {
      const nLibres = dispCard.tipo === 'pase_diario' ? dispCard.cupos?.libres ?? 0 : dispCard.libres ?? 0;
      libreBadge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${
        nLibres > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
      }">${nLibres} ${dispCard.tipo === 'pase_diario' ? 'cupos' : 'libres'}</span>`;
    }

    return `<button type="button" onclick="selEspacio('${e.id}')" aria-pressed="${on}"
      class="touch-btn text-left rounded-2xl border-2 p-4 transition bg-white shadow-card hover:-translate-y-0.5 flex flex-col justify-between ${
        on ? 'border-provi-500 ring-4 ring-provi-100' : 'border-transparent hover:border-slate-200'
      }">
      <div>
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 shrink-0 rounded-xl grid place-items-center ${
              on ? 'bg-navy-800 text-white' : 'bg-navy-50 text-navy-800'
            }">
              <i data-lucide="${e.icon}" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0">
              <div class="font-semibold text-navy-900 leading-tight text-sm sm:text-base">${esc(e.nombre)}</div>
              ${e.sub ? `<div class="text-xs text-slate-500">${esc(e.sub)}</div>` : ''}
            </div>
          </div>
          ${libreBadge}
        </div>
        <p class="text-xs sm:text-sm text-slate-500 mt-2.5">${esc(e.desc)}</p>
      </div>
      <div class="mt-3 inline-flex items-start gap-1.5 text-[11px] font-semibold rounded-lg px-2.5 py-1.5 ${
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
          `<button type="button" onclick="${fn}('${id}')" class="touch-btn px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition ${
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
    const dias = [...Array(8)].map((_, i) => new Date(hy, hm - 1, hd + i));
    fechas = `<div class="mt-4">
      <div class="text-xs font-medium text-slate-500 mb-2 flex items-center gap-1.5">
        <i data-lucide="calendar-range" class="w-3.5 h-3.5"></i>
        Ventana de reserva: hoy + 7 días (máximo permitido)
      </div>
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        ${dias
          .map((d, i) => {
            const k = dateKey(d);
            const on = k === fecha;
            return `<button type="button" onclick="selFecha('${k}')"
              class="touch-btn shrink-0 w-15 sm:w-16 rounded-xl border py-2 text-center transition ${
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
        <div class="shrink-0 w-15 sm:w-16 rounded-xl border border-dashed border-slate-200 py-2 text-center text-slate-300" title="Fuera de la ventana de 7 días">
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
            <div class="text-sm text-slate-500">Aforo disponible hoy · ${esc(u.nombre)}</div>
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
          Jornada 09:00–18:00 · uso libre · confirma tu entrada en el tótem dentro de 15 min.
        </p>
      </div>
      <div class="md:col-span-2">
        ${
          mia
            ? `<div class="rounded-xl border-2 border-provi-500 bg-provi-50 p-4 text-center">
                <div class="font-semibold text-provi-700 flex items-center justify-center gap-1.5">
                  <i data-lucide="ticket-check" class="w-5 h-5"></i> Pase Diario Activo
                </div>
                <div class="text-xs text-slate-600 mt-1">${esc(ESTADO_UI[mia.estado]?.txt || mia.estado)}</div>
              </div>`
            : `<button type="button" onclick="reservarSlot('${uid}','DIA')" ${c.libres ? '' : 'disabled'}
                class="touch-btn w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold py-4 flex items-center justify-center gap-2 transition shadow-md">
                <i data-lucide="ticket" class="w-5 h-5"></i> ${
                  CatalogoState.modoTotem ? 'Obtener Pase y Hacer Check-in Ahora' : 'Solicitar Pase Diario'
                }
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
        CatalogoState.modoTotem ? 'Reservar aquí' : 'Disponible'
      ],
      ocupado: ['bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed', 'lock', 'Ocupado'],
      pendiente: ['bg-amber-50 border-amber-300 text-amber-800 cursor-not-allowed', 'hourglass', 'En espera Check-in'],
      mine: ['bg-provi-50 border-provi-500 text-provi-700 ring-2 ring-provi-300 cursor-default', 'user-check', 'Tu reserva'],
      na: ['bg-white border-dashed border-slate-200 text-slate-300 cursor-not-allowed', 'ban', 'No aplica']
    };

    cuerpo = `<div class="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-600">
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>Disponible</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-slate-300"></span>Ocupado</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-amber-400"></span>En espera Check-in (15m)</span>
        <span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-provi-500"></span>Tu reserva</span>
      </div>
      <div class="mt-3 grid grid-cols-2 sm:grid-cols-3 ${
        uid === 'laser' ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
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
          const fin = uid === 'imp3d' ? 'config. 30-45m' : '– ' + addMin(s, uid === 'laser' ? 30 : 60);
          const remMs = slotObj.deadline_ts ? Math.max(0, slotObj.deadline_ts - serverNow()) : null;

          return `<button type="button" ${st === 'disponible' ? `onclick="reservarSlot('${uid}','${s}')"` : 'disabled'}
            title="${txt}" class="touch-btn rounded-xl border p-2.5 text-left transition ${cls}">
            <div class="font-bold tabular text-sm sm:text-[15px] leading-tight">
              ${esc(s)} <span class="font-medium text-[11px] opacity-75">${esc(fin)}</span>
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
              Solo necesitas estar presente 30-45 min para configurar (${
                CatalogoState.cupo3d === 'largo' ? '3-5 h · último inicio 13:00' : '1-2 h · último inicio 16:00'
              }).
            </p>`
          : ''
      }`;
  }

  agendaEl.innerHTML = `<div class="bg-white rounded-2xl shadow-card border border-slate-200/70 p-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 class="font-bold text-navy-900 text-base sm:text-lg flex items-center gap-2">
          <i data-lucide="${e.icon}" class="w-5 h-5 text-provi-600"></i>
          ${esc(e.nombre)}${e.unidades.length > 1 ? ` · ${esc(u.nombre)}` : ''}
        </h3>
        <div class="text-xs sm:text-sm text-slate-500">
          ${fecha === HOY ? 'Hoy' : fechaCorta(fecha)} · 09:00 a 18:00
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
      <h3 class="font-semibold text-navy-900 flex items-center gap-2 text-sm sm:text-base">
        <i data-lucide="calendar-check" class="w-4 h-4 text-provi-600"></i> Mis reservas activas
      </h3>
      <span class="tabular text-xs font-bold bg-navy-50 text-navy-800 rounded-full px-2.5 py-0.5">${mias.length}</span>
    </div>
    ${
      mias.length
        ? `<ul class="space-y-2.5">${mias
            .map((r) => {
              const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
              const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;
              return `<li class="rounded-xl border border-slate-200 p-3 bg-slate-50/50">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-semibold text-sm text-navy-900 truncate">${esc(r.espacio_nombre)}</div>
                    <div class="text-xs text-slate-500 tabular">
                      ${r.fecha === HOY ? 'Hoy' : fechaCorta(r.fecha)} · ${
                r.slot === 'DIA' ? 'Pase diario' : r.bloque.inicio + '–' + r.bloque.fin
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
                        <button type="button" onclick="abrirModalQr()"
                          class="flex-1 text-xs font-semibold text-provi-700 bg-provi-50 hover:bg-provi-100 border border-provi-200 rounded-lg py-1.5 flex items-center justify-center gap-1 transition">
                          <i data-lucide="qr-code" class="w-3.5 h-3.5"></i> Ver mi QR
                        </button>
                        <button type="button" onclick="cancelarReserva('${r._id}')"
                          class="flex-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-100 rounded-lg py-1.5 flex items-center justify-center gap-1 transition">
                          <i data-lucide="x" class="w-3.5 h-3.5"></i> Cancelar
                        </button>
                      </div>`
                    : `<div class="mt-2 text-[11px] text-emerald-700 font-medium flex items-center gap-1">
                        <i data-lucide="circle-check" class="w-3.5 h-3.5"></i> Check-in confirmado en recepción
                      </div>`
                }
              </li>`;
            })
            .join('')}</ul>`
        : `<div class="text-xs text-slate-500 rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center">
            No tienes reservas activas en este momento. Selecciona un bloque disponible en el catálogo.
          </div>`
    }
    ${
      CatalogoState.miHistorial.length > mias.length
        ? `<button type="button" onclick="cambiarSeccionPortal('historial')" class="mt-3 w-full text-xs font-semibold text-provi-700 hover:underline text-center block">
            Ver mi historial completo (${CatalogoState.miHistorial.length} registros) →
          </button>`
        : ''
    }`;

  if (window.lucide) window.lucide.createIcons();
}

function renderHistorialCompletoUI() {
  const container = $('historialCompletoContainer');
  if (!container) return;

  const HOY = CatalogoState.hoy;
  const lista = CatalogoState.miHistorial || [];

  if (!lista.length) {
    container.innerHTML = `
      <div class="bg-white rounded-2xl shadow-card border border-slate-200/70 p-8 text-center">
        <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 grid place-items-center mx-auto mb-3">
          <i data-lucide="calendar-x" class="w-6 h-6"></i>
        </div>
        <div class="font-semibold text-navy-900">Aún no registras reservas en tu historial</div>
        <p class="text-xs text-slate-500 mt-1">Tus reservas activas, confirmadas, canceladas o expiradas aparecerán aquí con su trazabilidad.</p>
      </div>`;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const etiquetaEvento = {
    reserva_creada: ['calendar-plus', 'Reserva creada'],
    check_in_confirmado: ['circle-check-big', 'Check-in confirmado en recepción'],
    tolerancia_expirada: ['clock-alert', 'Tolerancia de 15 min expirada'],
    bloque_liberado_automaticamente: ['recycle', 'Bloque liberado automáticamente (No-Show)'],
    cancelada_por_usuario: ['x-circle', 'Cancelada por el usuario']
  };

  container.innerHTML = `<div class="grid gap-3">
    ${lista
      .map((r) => {
        const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
        const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;
        const eventos = Array.isArray(r.eventos) ? r.eventos : [];

        return `<div class="bg-white rounded-2xl shadow-card border border-slate-200/80 p-4 sm:p-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <span class="font-mono text-xs text-slate-400">${esc(r._id)}</span>
                <h3 class="font-bold text-navy-900 text-base">${esc(r.espacio_nombre)}</h3>
              </div>
              <div class="text-xs text-slate-500 tabular mt-0.5">
                ${r.fecha === HOY ? 'Hoy (' + r.fecha + ')' : fechaCorta(r.fecha) + ' (' + r.fecha + ')'} · ${
          r.slot === 'DIA' ? 'Pase diario libre (09:00–18:00)' : `Bloque ${r.bloque?.inicio} a ${r.bloque?.fin}`
        }
              </div>
            </div>

            <div class="flex items-center gap-2">
              <span class="inline-flex items-center gap-1.5 text-xs font-semibold border rounded-full px-3 py-1 ${e.cls}">
                <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>
                ${
                  r.estado === 'pendiente_checkin' && r.deadline_ts
                    ? `En espera de Check-in (<span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>)`
                    : esc(e.txt)
                }
              </span>
              ${
                r.estado === 'pendiente_checkin' || r.estado === 'agendada'
                  ? `<button type="button" onclick="cancelarReserva('${r._id}')"
                      class="rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3 py-1 text-xs font-semibold transition">
                      Cancelar
                    </button>`
                  : ''
              }
            </div>
          </div>

          <!-- Línea de tiempo de eventos de trazabilidad -->
          <div class="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
            ${eventos
              .map((ev) => {
                const [ic, label] = etiquetaEvento[ev.tipo] || ['activity', ev.tipo];
                const hora = ev.ts ? new Date(ev.ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
                return `<span class="inline-flex items-center gap-1.5 text-[11px] bg-slate-50 text-slate-600 border border-slate-200/80 rounded-lg px-2.5 py-1">
                  <i data-lucide="${ic}" class="w-3 h-3 text-provi-600"></i>
                  <span>${esc(label)}</span>
                  ${hora ? `<span class="font-mono text-[10px] text-slate-400">${esc(hora)}</span>` : ''}
                </span>`;
              })
              .join('')}
          </div>
        </div>`;
      })
      .join('')}
  </div>`;

  if (window.lucide) window.lucide.createIcons();
}

async function reservarSlot(uid, slot) {
  const rut = CatalogoState.user?.rut || getStoredRut();
  if (!rut) {
    toast('Inicia sesión primero', 'Ingresa tu RUT o crea tu cuenta para reservar.', 'warn');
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
        cupo: CatalogoState.cupo3d,
        checkin_inmediato: Boolean(CatalogoState.modoTotem && fecha === CatalogoState.hoy)
      })
    });

    const r = res.reserva;
    if (CatalogoState.modoTotem && r.estado === 'en_uso') {
      toast(
        '¡Reserva y Check-in confirmados!',
        `${r.espacio_nombre} · ${slot === 'DIA' ? 'Pase diario' : r.bloque.inicio} → Ya puedes ingresar al espacio.`,
        'ok'
      );
    } else {
      toast(
        '¡Reserva confirmada!',
        `${r.espacio_nombre} · ${fecha === CatalogoState.hoy ? 'hoy' : fechaCorta(fecha)} ${
          slot === 'DIA' ? '(pase diario)' : r.bloque.inicio
        } · ${
          fecha === CatalogoState.hoy ? 'tienes 15 min de tolerancia para confirmar en el tótem.' : 'agendada.'
        }`,
        'ok'
      );
    }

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
    toast('Reserva cancelada', `${r.espacio_nombre} · el bloque volvió a estar disponible.`, 'info');
    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') {
      window.onReservaChanged(r);
    }
  } catch (err) {
    toast('No se pudo cancelar', err.message, 'bad');
  }
}

setInterval(() => {
  const now = serverNow();
  document.querySelectorAll('[data-deadline]').forEach((el) => {
    const dl = Number(el.getAttribute('data-deadline'));
    if (!dl) return;
    const rem = Math.max(0, dl - now);
    el.textContent = fmtTimer(rem);
  });
}, 1000);
