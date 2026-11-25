/* =====================================================================
   ProviTech Solutions | Hub Providencia — Catálogo Minimalista
   - Tarjetas de espacio limpias: SOLO ícono y título grande
   - Agenda en 2 columnas:
     * Izquierda: Calendario mensual siguiendo la ventana de días de cada espacio
       (Hoy y mañana abiertos en espacios diarios; Hoy + 7 días abiertos en Salas; resto bloqueados)
     * Derecha: Lista vertical lineal de horas (09:00, 10:00... hacia abajo)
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

function maxDiasAbiertos(grupoId) {
  return grupoId === 'salas' ? 7 : 1; // Salas: hoy + 7 días; demás espacios: hoy y día siguiente (0 y 1)
}

function diffDiasCalendario(fechaStr, hoyStr) {
  const [y1, m1, d1] = hoyStr.split('-').map(Number);
  const [y2, m2, d2] = fechaStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t2 - t1) / (1000 * 60 * 60 * 24));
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
  const badge = $('badgeMisActivas');
  if (badge) {
    badge.textContent = String(activasCount);
    badge.classList.toggle('hidden', activasCount === 0);
  }
}

function selEspacio(id) {
  CatalogoState.espacioSel = id;
  const maxD = maxDiasAbiertos(id);
  const diff = diffDiasCalendario(CatalogoState.fechaSel, CatalogoState.hoy);
  if (diff < 0 || diff > maxD) {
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

/* ---- Construir Grilla de Calendario (Columna Izquierda) ---- */
function buildCalendarioIzquierdoHTML(grupoId, fechaSel, HOY) {
  const maxDias = maxDiasAbiertos(grupoId);
  const [hy, hm, hd] = HOY.split('-').map(Number);
  const hoyDate = new Date(hy, hm - 1, hd);

  // Encontrar el lunes de la semana actual para alinear la grilla Lu..Do
  const dow = hoyDate.getDay(); // 0=Dom, 1=Lun...
  const offsetLunes = dow === 0 ? -6 : 1 - dow;
  const inicioGrilla = new Date(hy, hm - 1, hd + offsetLunes);

  const celdas = [];
  for (let i = 0; i < 35; i++) {
    const d = new Date(inicioGrilla.getFullYear(), inicioGrilla.getMonth(), inicioGrilla.getDate() + i);
    const k = dateKey(d);
    const diff = diffDiasCalendario(k, HOY);
    const abierto = diff >= 0 && diff <= maxDias;
    const seleccionado = k === fechaSel;
    const esHoy = diff === 0;

    if (abierto) {
      celdas.push(`
        <button type="button" onclick="selFecha('${k}')"
          class="touch-btn relative h-14 rounded-2xl border-2 font-extrabold text-lg tabular transition flex flex-col items-center justify-center ${
            seleccionado
              ? 'bg-navy-900 border-navy-900 text-white shadow-md scale-[1.03]'
              : 'bg-emerald-50/80 border-emerald-300 text-navy-900 hover:bg-emerald-100 hover:border-emerald-500'
          }">
          <span>${d.getDate()}</span>
          ${
            esHoy
              ? `<span class="text-[10px] uppercase font-bold ${seleccionado ? 'text-provi-300' : 'text-emerald-700'}">Hoy</span>`
              : `<span class="w-1.5 h-1.5 rounded-full ${seleccionado ? 'bg-provi-300' : 'bg-emerald-500'} mt-0.5"></span>`
          }
        </button>`);
    } else {
      celdas.push(`
        <button type="button" disabled title="Día bloqueado"
          class="h-14 rounded-2xl border border-slate-200/70 bg-slate-100/80 text-slate-300 font-bold text-base tabular flex flex-col items-center justify-center cursor-not-allowed">
          <span>${d.getDate()}</span>
          <i data-lucide="lock" class="w-3 h-3 opacity-60 mt-0.5"></i>
        </button>`);
    }
  }

  const mesTitulo = hoyDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });

  return `
    <div class="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-5">
      <div class="flex items-center justify-between gap-2 mb-4">
        <div class="text-lg font-extrabold text-navy-900 capitalize">${esc(mesTitulo)}</div>
        <span class="text-xs font-bold bg-white border border-slate-200 text-slate-600 rounded-full px-3 py-1">
          ${maxDias === 1 ? 'Hoy y mañana abiertos' : '7 días abiertos'}
        </span>
      </div>

      <div class="grid grid-cols-7 gap-2 text-center text-xs font-extrabold uppercase text-slate-400 mb-2">
        <div>Lu</div><div>Ma</div><div>Mi</div><div>Ju</div><div>Vi</div><div>Sá</div><div>Do</div>
      </div>

      <div class="grid grid-cols-7 gap-2">
        ${celdas.join('')}
      </div>

      <div class="mt-4 flex items-center justify-between text-xs font-bold text-slate-500 pt-3 border-t border-slate-200/70">
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-emerald-400"></span> Día abierto</span>
        <span class="flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-navy-900"></span> Seleccionado</span>
        <span class="flex items-center gap-1.5"><i data-lucide="lock" class="w-3.5 h-3.5 text-slate-400"></i> Bloqueado</span>
      </div>
    </div>`;
}

/* ---- Construir Lista Lineal Vertical de Horas (Columna Derecha) ---- */
function buildHorasLinealesDerechaHTML(e, uid, u, disp, fecha, HOY) {
  const tituloFecha = fecha === HOY ? 'Hoy' : fechaCorta(fecha);

  // Caso Pase Diario (Cowork 40 / Videojuegos 12): también en formato lineal vertical de horas (09:00 a 18:00)
  if (e.id === 'cowork') {
    const c = disp?.cupos || { total: u.cupos, usados: 0, libres: u.cupos, porcentaje: 0 };
    const mia = disp?.mi_reserva || CatalogoState.misReservas.find((r) => r.espacio_id === uid && r.fecha === fecha);

    return `
      <div class="flex flex-col h-full justify-between">
        <div>
          <div class="flex items-center justify-between mb-4">
            <div class="text-lg font-extrabold text-navy-900 capitalize">Horario · ${esc(tituloFecha)}</div>
            <span class="text-sm font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3.5 py-1 tabular">
              ${c.libres} de ${c.total} cupos libres
            </span>
          </div>

          <div class="space-y-2.5">
            <div class="rounded-2xl border-2 ${
              mia ? 'border-provi-500 bg-provi-50/70' : 'border-emerald-300 bg-white'
            } p-5 flex items-center justify-between gap-4 shadow-sm">
              <div>
                <div class="text-2xl font-extrabold tabular text-navy-900">09:00 – 18:00</div>
                <div class="text-sm font-bold text-slate-500 mt-0.5">${esc(u.nombre)} · Jornada completa</div>
              </div>
              <div>
                ${
                  mia
                    ? `<span class="inline-flex items-center gap-2 rounded-xl bg-provi-600 text-white font-extrabold text-base px-5 py-3">
                        <i data-lucide="circle-check" class="w-5 h-5"></i> Reservado
                      </span>`
                    : `<button type="button" onclick="reservarSlot('${uid}','DIA')" ${c.libres ? '' : 'disabled'}
                        class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-base px-6 py-3.5 transition shadow">
                        Reservar
                      </button>`
                }
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  // Caso Bloques Horarios Lineales Verticales (09:00, 10:00... hacia abajo)
  const slots = disp?.slots || [];

  const filasHTML = slots
    .map((slotObj) => {
      const s = slotObj.slot;
      let st = slotObj.estado;
      const h = Number(s.slice(0, 2));
      if (uid === 'imp3d' && st === 'disponible' && h > (CatalogoState.cupo3d === 'largo' ? 13 : 16)) {
        st = 'na';
      }

      const fin = uid === 'laser' ? addMin(s, 30) : uid === 'imp3d' ? addMin(s, CatalogoState.cupo3d === 'largo' ? 300 : 120) : addMin(s, 60);
      const remMs = slotObj.deadline_ts ? Math.max(0, slotObj.deadline_ts - serverNow()) : null;

      if (st === 'disponible') {
        return `
          <div class="rounded-2xl border-2 border-slate-200 hover:border-emerald-400 bg-white px-5 py-3.5 flex items-center justify-between gap-4 transition">
            <div class="flex items-baseline gap-2.5">
              <span class="text-xl sm:text-2xl font-extrabold tabular text-navy-900">${esc(s)}</span>
              <span class="text-sm font-bold tabular text-slate-400">a ${esc(fin)}</span>
            </div>
            <button type="button" onclick="reservarSlot('${uid}','${s}')"
              class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-base px-5 py-2.5 flex items-center gap-1.5 transition shadow-sm">
              <i data-lucide="plus" class="w-4 h-4"></i>
              <span>Reservar</span>
            </button>
          </div>`;
      }

      if (st === 'mine') {
        return `
          <div class="rounded-2xl border-2 border-provi-500 bg-provi-50/70 px-5 py-3.5 flex items-center justify-between gap-4">
            <div class="flex items-baseline gap-2.5">
              <span class="text-xl sm:text-2xl font-extrabold tabular text-navy-900">${esc(s)}</span>
              <span class="text-sm font-bold tabular text-provi-700">a ${esc(fin)}</span>
            </div>
            <span class="rounded-xl bg-provi-600 text-white font-extrabold text-sm sm:text-base px-4 py-2 flex items-center gap-1.5">
              <i data-lucide="user-check" class="w-4 h-4"></i> Tu reserva
            </span>
          </div>`;
      }

      if (st === 'pendiente') {
        return `
          <div class="rounded-2xl border border-amber-300 bg-amber-50/70 px-5 py-3.5 flex items-center justify-between gap-4">
            <div class="flex items-baseline gap-2.5">
              <span class="text-xl sm:text-2xl font-extrabold tabular text-amber-900">${esc(s)}</span>
              <span class="text-sm font-bold tabular text-amber-700">a ${esc(fin)}</span>
            </div>
            <span class="rounded-xl bg-amber-200/80 text-amber-900 font-extrabold text-sm sm:text-base px-4 py-2 tabular flex items-center gap-1.5">
              <i data-lucide="hourglass" class="w-4 h-4"></i>
              ${remMs !== null ? `<span data-deadline="${slotObj.deadline_ts}">${fmtTimer(remMs)}</span>` : 'En espera'}
            </span>
          </div>`;
      }

      if (st === 'na') {
        return `
          <div class="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-5 py-3 flex items-center justify-between gap-4 opacity-60">
            <span class="text-xl font-bold tabular text-slate-400">${esc(s)}</span>
            <span class="text-sm font-bold text-slate-400">Bloqueado</span>
          </div>`;
      }

      // Ocupado
      return `
        <div class="rounded-2xl border border-slate-200 bg-slate-100/80 px-5 py-3 flex items-center justify-between gap-4">
          <div class="flex items-baseline gap-2.5">
            <span class="text-xl font-bold tabular text-slate-400">${esc(s)}</span>
            <span class="text-sm font-semibold tabular text-slate-400">a ${esc(fin)}</span>
          </div>
          <span class="text-sm font-bold text-slate-400 flex items-center gap-1.5">
            <i data-lucide="lock" class="w-4 h-4"></i> Ocupado
          </span>
        </div>`;
    })
    .join('');

  return `
    <div>
      <div class="flex items-center justify-between mb-4">
        <div class="text-lg font-extrabold text-navy-900 capitalize">Horarios · ${esc(tituloFecha)}</div>
        <span class="text-xs font-bold text-slate-400 uppercase tracking-wider">09:00 a 18:00</span>
      </div>
      <div class="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
        ${filasHTML}
      </div>
    </div>`;
}

function renderCatalogoUI() {
  const espaciosEl = $('espacios');
  const agendaEl = $('agenda');
  if (!espaciosEl || !agendaEl) return;

  const HOY = CatalogoState.hoy;

  // 1. RECTÁNGULOS DE ESPACIOS: SOLO EL ÍCONO Y EL TÍTULO GRANDE (sin subtítulos ni párrafos)
  espaciosEl.innerHTML = ESPACIOS.map((e) => {
    const on = e.id === CatalogoState.espacioSel;
    return `<button type="button" onclick="selEspacio('${e.id}')" aria-pressed="${on}"
      class="touch-btn text-left rounded-2xl border-2 px-5 py-5 transition bg-white shadow-card hover:-translate-y-0.5 flex items-center gap-4 ${
        on ? 'border-provi-500 ring-4 ring-provi-100' : 'border-slate-200/80 hover:border-slate-300'
      }">
      <div class="w-13 h-13 w-12 h-12 shrink-0 rounded-2xl grid place-items-center ${
        on ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-800'
      }">
        <i data-lucide="${e.icon}" class="w-6 h-6"></i>
      </div>
      <div class="font-extrabold text-navy-900 text-lg sm:text-xl leading-snug">${esc(e.nombre)}</div>
    </button>`;
  }).join('');

  const e = ESPACIOS.find((x) => x.id === CatalogoState.espacioSel);
  const uid = unidadActualCatalogo();
  const u = UNIDAD[uid];
  const fecha = CatalogoState.fechaSel;
  const disp = CatalogoState.disponibilidad[uid];

  const seg = (items, sel, fn) =>
    `<div class="inline-flex rounded-2xl bg-slate-100 p-1.5">${items
      .map(
        ([id, txt]) =>
          `<button type="button" onclick="${fn}('${id}')" class="touch-btn px-4 py-2 rounded-xl text-sm sm:text-base font-extrabold transition ${
            sel === id ? 'bg-navy-900 text-white shadow-sm' : 'text-slate-600 hover:text-navy-900'
          }">${esc(txt)}</button>`
      )
      .join('')}</div>`;

  let controles = '';
  if (e.unidades.length > 1) {
    controles += seg(
      e.unidades.map((x) => [x.id, x.nombre]),
      uid,
      'selSub'
    );
  }
  if (e.id === 'imp3d') {
    controles += seg(
      [
        ['corto', '1–2 horas'],
        ['largo', '3–5 horas']
      ],
      CatalogoState.cupo3d,
      'selCupo'
    );
  }

  const colCalendario = buildCalendarioIzquierdoHTML(e.id, fecha, HOY);
  const colHoras = buildHorasLinealesDerechaHTML(e, uid, u, disp, fecha, HOY);

  agendaEl.innerHTML = `
    <div class="bg-white rounded-3xl shadow-card border border-slate-200/80 p-6">
      <div class="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <h3 class="font-extrabold text-navy-900 text-xl sm:text-2xl flex items-center gap-3">
          <i data-lucide="${e.icon}" class="w-6 h-6 text-provi-600"></i>
          <span>${esc(e.nombre)}${e.unidades.length > 1 ? ` · ${esc(u.nombre)}` : ''}</span>
        </h3>
        <div class="flex flex-wrap gap-2">${controles}</div>
      </div>

      <!-- Diseño en 2 Columnas: Calendario a la izquierda (5 cols) + Horas lineales a la derecha (7 cols) -->
      <div class="grid lg:grid-cols-12 gap-6 mt-6 items-start">
        <div class="lg:col-span-5">
          ${colCalendario}
        </div>
        <div class="lg:col-span-7">
          ${colHoras}
        </div>
      </div>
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
      <h3 class="font-extrabold text-navy-900 text-lg flex items-center gap-2">
        <i data-lucide="calendar-check" class="w-5 h-5 text-provi-600"></i> Mis reservas activas
      </h3>
      <span class="tabular text-sm font-extrabold bg-navy-50 text-navy-800 rounded-full px-3 py-0.5">${mias.length}</span>
    </div>
    ${
      mias.length
        ? `<ul class="space-y-3">${mias
            .map((r) => {
              const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
              const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;
              return `<li class="rounded-2xl border border-slate-200 p-4 bg-slate-50/60">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <div class="font-extrabold text-base text-navy-900">${esc(r.espacio_nombre)}</div>
                    <div class="text-sm font-semibold text-slate-500 tabular mt-0.5">
                      ${r.fecha === HOY ? 'Hoy' : fechaCorta(r.fecha)} · ${
                r.slot === 'DIA' ? '09:00–18:00' : r.bloque.inicio + '–' + r.bloque.fin
              }
                    </div>
                  </div>
                  <span class="shrink-0 inline-flex items-center gap-1 text-xs font-extrabold border rounded-full px-3 py-1 ${e.cls}">
                    <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>
                    ${
                      r.estado === 'pendiente_checkin' && r.deadline_ts
                        ? `<span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>`
                        : esc(e.txt)
                    }
                  </span>
                </div>
                ${
                  r.estado !== 'en_uso'
                    ? `<button type="button" onclick="cancelarReserva('${r._id}')"
                        class="mt-3 w-full text-sm font-extrabold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl py-2.5 flex items-center justify-center gap-1.5 transition">
                        <i data-lucide="x" class="w-4 h-4"></i> Cancelar
                      </button>`
                    : ''
                }
              </li>`;
            })
            .join('')}</ul>`
        : `<div class="text-sm text-slate-400 rounded-2xl bg-slate-50 border border-dashed border-slate-200 p-5 text-center font-medium">
            Sin reservas activas
          </div>`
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
      <div class="bg-white rounded-3xl shadow-card border border-slate-200/70 p-10 text-center">
        <div class="font-extrabold text-xl text-navy-900">Sin reservas registradas</div>
      </div>`;
    return;
  }

  container.innerHTML = `<div class="grid gap-3.5">
    ${lista
      .map((r) => {
        const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
        const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;

        return `<div class="bg-white rounded-2xl shadow-card border border-slate-200/80 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div class="text-lg font-extrabold text-navy-900">${esc(r.espacio_nombre)}</div>
            <div class="text-sm font-bold text-slate-500 tabular mt-0.5">
              ${r.fecha === HOY ? 'Hoy' : fechaCorta(r.fecha)} · ${
          r.slot === 'DIA' ? '09:00 a 18:00' : `${r.bloque?.inicio} a ${r.bloque?.fin}`
        }
            </div>
          </div>

          <div class="flex items-center gap-3">
            <span class="inline-flex items-center gap-1.5 text-sm font-extrabold border rounded-full px-3.5 py-1.5 ${e.cls}">
              <i data-lucide="${e.icon}" class="w-4 h-4"></i>
              ${
                r.estado === 'pendiente_checkin' && r.deadline_ts
                  ? `Check-in <span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>`
                  : esc(e.txt)
              }
            </span>
            ${
              r.estado === 'pendiente_checkin' || r.estado === 'agendada'
                ? `<button type="button" onclick="cancelarReserva('${r._id}')"
                    class="rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-4 py-2 text-sm font-extrabold transition">
                    Cancelar
                  </button>`
                : ''
            }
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
    toast('Inicia sesión primero', '', 'warn');
    return;
  }

  const fecha = CatalogoState.fechaSel || CatalogoState.hoy;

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
    toast(
      CatalogoState.modoTotem && r.estado === 'en_uso' ? '¡Reserva y Check-in listos!' : '¡Reserva confirmada!',
      `${r.espacio_nombre} · ${slot === 'DIA' ? '09:00–18:00' : r.bloque.inicio}`,
      'ok'
    );

    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') {
      window.onReservaChanged(r);
    }
  } catch (err) {
    toast('No disponible', err.message, 'warn');
    await cargarDisponibilidadCatalogo();
  }
}

async function cancelarReserva(id) {
  try {
    const res = await apiFetch(`/api/reservas/${encodeURIComponent(id)}/cancelar`, {
      method: 'POST'
    });
    toast('Reserva cancelada', res.reserva.espacio_nombre, 'info');
    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') {
      window.onReservaChanged(res.reserva);
    }
  } catch (err) {
    toast('Error', err.message, 'bad');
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
