/* =====================================================================
   ProviTech Solutions | Hub Providencia — Catálogo Mobile-First (iPhone SE 2+)
   - En celular (< lg): tarjetas compactas 2x2 sin recorte + selector rápido
     de días disponibles (y botón opcional para expandir calendario mensual)
   - En escritorio (lg+): calendario mensual izquierdo + horas lineales derecha
   - Soporta bloqueo en tiempo real de salas por Admin
===================================================================== */

const CatalogoState = {
  hoy: dateKey(),
  espacioSel: 'imp3d',
  subSel: { salas: 'sala1', cowork: 'cowork' },
  cupo3d: 'corto',
  fechaSel: dateKey(),
  mostrarCalMovil: false,
  disponibilidad: {},
  misReservas: [],
  miHistorial: [],
  visitaCoworkActiva: null,
  user: null,
  modoTotem: false
};

function unidadActualCatalogo() {
  const e = ESPACIOS.find((x) => x.id === CatalogoState.espacioSel);
  if (!e) return 'imp3d';
  return e.unidades.length > 1 ? CatalogoState.subSel[e.id] : e.unidades[0].id;
}

function maxDiasAbiertos(grupoId) {
  return grupoId === 'salas' ? 7 : 1;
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
    CatalogoState.visitaCoworkActiva = data.visitaCoworkActiva || null;

    renderCatalogoUI();
    renderHistorialCompletoUI();
    actualizarContadoresReservaHeader();
    if (typeof renderPortalCoworkBanner === 'function') renderPortalCoworkBanner();
  } catch (err) {
    console.error('[Catálogo] Error al cargar disponibilidad:', err.message);
  }
}

function actualizarContadoresReservaHeader() {
  const activasCount = CatalogoState.misReservas.filter((r) => ACTIVOS.includes(r.estado)).length;
  ['badgeMisActivas', 'mobBadgeMisActivas'].forEach((id) => {
    const badge = $(id);
    if (badge) {
      badge.textContent = String(activasCount);
      badge.classList.toggle('hidden', activasCount === 0);
    }
  });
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
  CatalogoState.mostrarCalMovil = false;
  cargarDisponibilidadCatalogo();
}

function selCupo(c) {
  CatalogoState.cupo3d = c;
  renderCatalogoUI();
}

function toggleCalMovil() {
  CatalogoState.mostrarCalMovil = !CatalogoState.mostrarCalMovil;
  renderCatalogoUI();
}

/* ---- Selector Compacto de Días para Celular (iPhone SE 2 friendly) ---- */
function buildSelectorDiasMovilHTML(grupoId, fechaSel, HOY) {
  const maxDias = maxDiasAbiertos(grupoId);
  const [hy, hm, hd] = HOY.split('-').map(Number);

  const pills = [];
  for (let i = 0; i <= maxDias; i++) {
    const d = new Date(hy, hm - 1, hd + i);
    const k = dateKey(d);
    const sel = k === fechaSel;
    const diaSem = i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : d.toLocaleDateString('es-CL', { weekday: 'short' }).replace('.', '');
    const mesC = d.toLocaleDateString('es-CL', { month: 'short' }).replace('.', '');

    pills.push(`
      <button type="button" onclick="selFecha('${k}')"
        class="touch-btn shrink-0 min-w-[68px] rounded-xl border-2 px-2.5 py-2 text-center transition ${
          sel
            ? 'bg-navy-900 border-navy-900 text-white shadow-sm'
            : 'bg-emerald-50/80 border-emerald-300 text-navy-900'
        }">
        <div class="text-[10px] font-extrabold uppercase tracking-wide ${sel ? 'text-provi-300' : 'text-emerald-700'}">${esc(diaSem)}</div>
        <div class="text-base font-black tabular leading-tight mt-0.5">${d.getDate()} <span class="text-[11px] font-bold opacity-75">${esc(mesC)}</span></div>
      </button>`);
  }

  return `
    <div class="lg:hidden space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-extrabold uppercase tracking-wider text-slate-500">Elige el día</span>
        <button type="button" onclick="toggleCalMovil()"
          class="text-xs font-extrabold text-provi-600 flex items-center gap-1">
          <i data-lucide="calendar" class="w-3.5 h-3.5"></i>
          <span>${CatalogoState.mostrarCalMovil ? 'Ocultar mes' : 'Ver mes'}</span>
        </button>
      </div>
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">${pills.join('')}</div>
    </div>`;
}

function buildCalendarioIzquierdoHTML(grupoId, fechaSel, HOY) {
  const maxDias = maxDiasAbiertos(grupoId);
  const [hy, hm, hd] = HOY.split('-').map(Number);
  const hoyDate = new Date(hy, hm - 1, hd);
  const dow = hoyDate.getDay();
  const offsetLunes = dow === 0 ? -6 : 1 - dow;
  const inicioGrilla = new Date(hy, hm - 1, hd + offsetLunes);

  // En pantallas pequeñas mostrar solo 3 semanas (21 días) cuando se despliega; en desktop 5 semanas (35 días)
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
          class="touch-btn relative h-10 sm:h-12 lg:h-14 rounded-xl border-2 font-extrabold text-xs sm:text-base tabular transition flex flex-col items-center justify-center ${
            seleccionado
              ? 'bg-navy-900 border-navy-900 text-white shadow-md'
              : 'bg-emerald-50/80 border-emerald-300 text-navy-900 hover:bg-emerald-100'
          }">
          <span>${d.getDate()}</span>
          ${
            esHoy
              ? `<span class="text-[8px] sm:text-[10px] uppercase font-bold leading-none ${seleccionado ? 'text-provi-300' : 'text-emerald-700'}">Hoy</span>`
              : `<span class="w-1.5 h-1.5 rounded-full ${seleccionado ? 'bg-provi-300' : 'bg-emerald-500'} mt-0.5"></span>`
          }
        </button>`);
    } else {
      celdas.push(`
        <button type="button" disabled title="Día bloqueado"
          class="h-10 sm:h-12 lg:h-14 rounded-xl border border-slate-200/70 bg-slate-100/80 text-slate-300 font-bold text-xs sm:text-sm tabular flex flex-col items-center justify-center cursor-not-allowed">
          <span>${d.getDate()}</span>
        </button>`);
    }
  }

  const mesTitulo = hoyDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });

  return `
    <div class="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-3 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div class="text-sm sm:text-lg font-extrabold text-navy-900 capitalize">${esc(mesTitulo)}</div>
        <span class="text-[11px] font-bold bg-white border border-slate-200 text-slate-600 rounded-full px-2.5 py-0.5">
          ${maxDias === 1 ? 'Hoy y mañana' : '7 días'}
        </span>
      </div>

      <div class="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[10px] sm:text-xs font-extrabold uppercase text-slate-400 mb-1.5">
        <div>Lu</div><div>Ma</div><div>Mi</div><div>Ju</div><div>Vi</div><div>Sá</div><div>Do</div>
      </div>

      <div class="grid grid-cols-7 gap-1 sm:gap-2">${celdas.join('')}</div>
    </div>`;
}

function buildHorasLinealesDerechaHTML(e, uid, u, disp, fecha, HOY) {
  const tituloFecha = fecha === HOY ? 'Hoy' : fechaCorta(fecha);

  if (disp && disp.habilitado === false) {
    return `
      <div class="rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-6 text-center space-y-2">
        <i data-lucide="lock" class="w-9 h-9 text-rose-500 mx-auto"></i>
        <div class="text-lg font-extrabold text-rose-900">Espacio bloqueado</div>
        <div class="text-xs sm:text-sm font-semibold text-rose-700">${esc(disp.motivo_bloqueo || 'Mantenimiento o actividad municipal.')}</div>
      </div>`;
  }

  if (e.id === 'cowork') {
    const c = disp?.cupos || { total: u.cupos, usados: 0, libres: u.cupos, porcentaje: 0 };
    const yaEnCowork = uid === 'cowork' && fecha === HOY && Boolean(CatalogoState.visitaCoworkActiva);
    const mia = disp?.mi_reserva || CatalogoState.misReservas.find((r) => r.espacio_id === uid && r.fecha === fecha);

    return `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div class="text-base sm:text-lg font-extrabold text-navy-900 capitalize">Horario · ${esc(tituloFecha)}</div>
          <span class="text-xs sm:text-sm font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3 py-0.5 tabular">
            ${c.libres}/${c.total} libres
          </span>
        </div>

        <div class="rounded-2xl border-2 ${
          mia || yaEnCowork ? 'border-provi-500 bg-provi-50/70' : 'border-emerald-300 bg-white'
        } p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div>
            <div class="text-xl sm:text-2xl font-extrabold tabular text-navy-900">09:00 – 18:00</div>
            <div class="text-xs sm:text-sm font-bold text-slate-500 mt-0.5">${esc(u.nombre)} · Uso libre</div>
          </div>
          <div>
            ${
              yaEnCowork
                ? `<button type="button" onclick="registrarSalidaCoworkWeb()"
                    class="touch-btn rounded-xl bg-amber-500 hover:bg-amber-400 text-white font-extrabold text-sm sm:text-base px-4 py-2.5 flex items-center gap-1.5">
                    <i data-lucide="log-out" class="w-4 h-4"></i> Salida
                  </button>`
                : mia
                  ? `<span class="inline-flex items-center gap-1.5 rounded-xl bg-provi-600 text-white font-extrabold text-sm px-4 py-2.5">
                      <i data-lucide="circle-check" class="w-4 h-4"></i> Reservado
                    </span>`
                  : uid === 'cowork' && fecha === HOY
                    ? `<button type="button" onclick="ingresarCoworkDirectoWeb()" ${c.libres ? '' : 'disabled'}
                        class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-sm sm:text-base px-5 py-3 transition shadow flex items-center gap-1.5">
                        <i data-lucide="log-in" class="w-4 h-4"></i> Entrar ahora
                      </button>`
                    : `<button type="button" onclick="reservarSlot('${uid}','DIA')" ${c.libres ? '' : 'disabled'}
                        class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-sm sm:text-base px-5 py-3 transition shadow">
                        Reservar
                      </button>`
            }
          </div>
        </div>
      </div>`;
  }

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
          <div class="rounded-xl sm:rounded-2xl border-2 border-slate-200 hover:border-emerald-400 bg-white px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2 transition">
            <div class="min-w-0">
              <span class="text-base sm:text-xl font-black tabular text-navy-900">${esc(s)}</span>
              <span class="text-xs sm:text-sm font-bold tabular text-slate-400 ml-1">– ${esc(fin)}</span>
            </div>
            <button type="button" onclick="reservarSlot('${uid}','${s}')"
              class="touch-btn shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs sm:text-base px-3.5 py-2 sm:px-5 sm:py-2.5 flex items-center gap-1 transition shadow-sm">
              <i data-lucide="plus" class="w-4 h-4"></i>
              <span>Reservar</span>
            </button>
          </div>`;
      }

      if (st === 'mine') {
        return `
          <div class="rounded-xl sm:rounded-2xl border-2 border-provi-500 bg-provi-50/70 px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="text-base sm:text-xl font-black tabular text-navy-900">${esc(s)}</span>
              <span class="text-xs sm:text-sm font-bold tabular text-provi-700 ml-1">– ${esc(fin)}</span>
            </div>
            <span class="shrink-0 rounded-xl bg-provi-600 text-white font-extrabold text-xs sm:text-sm px-3 py-1.5 flex items-center gap-1">
              <i data-lucide="user-check" class="w-3.5 h-3.5"></i> Tuya
            </span>
          </div>`;
      }

      if (st === 'pendiente') {
        return `
          <div class="rounded-xl sm:rounded-2xl border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 sm:px-5 sm:py-3.5 flex items-center justify-between gap-2">
            <div class="min-w-0">
              <span class="text-base sm:text-xl font-black tabular text-amber-900">${esc(s)}</span>
              <span class="text-xs sm:text-sm font-bold tabular text-amber-700 ml-1">– ${esc(fin)}</span>
            </div>
            <span class="shrink-0 rounded-xl bg-amber-200/80 text-amber-900 font-extrabold text-xs sm:text-sm px-3 py-1.5 tabular flex items-center gap-1">
              <i data-lucide="hourglass" class="w-3.5 h-3.5"></i>
              ${remMs !== null ? `<span data-deadline="${slotObj.deadline_ts}">${fmtTimer(remMs)}</span>` : 'Espera'}
            </span>
          </div>`;
      }

      if (st === 'na') {
        return `
          <div class="rounded-xl sm:rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-2.5 sm:px-5 sm:py-3 flex items-center justify-between gap-2 opacity-60">
            <span class="text-base sm:text-lg font-bold tabular text-slate-400">${esc(s)}</span>
            <span class="text-xs font-bold text-slate-400">No disp.</span>
          </div>`;
      }

      return `
        <div class="rounded-xl sm:rounded-2xl border border-slate-200 bg-slate-100/80 px-3.5 py-2.5 sm:px-5 sm:py-3 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="text-base sm:text-lg font-bold tabular text-slate-400">${esc(s)}</span>
            <span class="text-xs sm:text-sm font-semibold tabular text-slate-400 ml-1">– ${esc(fin)}</span>
          </div>
          <span class="shrink-0 text-xs sm:text-sm font-bold text-slate-400 flex items-center gap-1">
            <i data-lucide="lock" class="w-3.5 h-3.5"></i> Ocupado
          </span>
        </div>`;
    })
    .join('');

  return `
    <div>
      <div class="flex items-center justify-between gap-2 mb-3">
        <div class="text-base sm:text-lg font-extrabold text-navy-900 capitalize truncate">Horarios · ${esc(tituloFecha)}</div>
        <span class="shrink-0 text-[11px] font-bold text-slate-400 uppercase tracking-wider">09:00–18:00</span>
      </div>
      <div class="space-y-2 max-h-[420px] sm:max-h-[480px] overflow-y-auto pr-0.5">${filasHTML}</div>
    </div>`;
}

function renderCatalogoUI() {
  const espaciosEl = $('espacios');
  const agendaEl = $('agenda');
  if (!espaciosEl || !agendaEl) return;

  const HOY = CatalogoState.hoy;

  // En celular (iPhone SE 2 375px): ícono arriba + texto centrado compacto para que NUNCA se corte
  espaciosEl.innerHTML = ESPACIOS.map((e) => {
    const on = e.id === CatalogoState.espacioSel;
    return `<button type="button" onclick="selEspacio('${e.id}')" aria-pressed="${on}"
      class="touch-btn rounded-2xl border-2 p-3 sm:px-5 sm:py-4 transition bg-white shadow-card flex flex-col sm:flex-row items-center text-center sm:text-left gap-2 sm:gap-3.5 min-w-0 ${
        on ? 'border-provi-500 ring-2 sm:ring-4 ring-provi-100' : 'border-slate-200/80 hover:border-slate-300'
      }">
      <div class="w-10 h-10 sm:w-12 sm:h-12 shrink-0 rounded-xl sm:rounded-2xl grid place-items-center ${
        on ? 'bg-navy-900 text-white' : 'bg-navy-50 text-navy-800'
      }">
        <i data-lucide="${e.icon}" class="w-5 h-5 sm:w-6 sm:h-6"></i>
      </div>
      <div class="font-extrabold text-navy-900 text-xs sm:text-base lg:text-lg leading-tight break-words w-full">${esc(e.nombre)}</div>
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
          `<button type="button" onclick="${fn}('${id}')" class="touch-btn px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg text-xs sm:text-sm font-extrabold transition ${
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
        ['corto', '1–2 h'],
        ['largo', '3–5 h']
      ],
      CatalogoState.cupo3d,
      'selCupo'
    );
  }

  const selectorDiasMovil = buildSelectorDiasMovilHTML(e.id, fecha, HOY);
  const colCalendario = buildCalendarioIzquierdoHTML(e.id, fecha, HOY);
  const colHoras = buildHorasLinealesDerechaHTML(e, uid, u, disp, fecha, HOY);

  agendaEl.innerHTML = `
    <div class="bg-white rounded-2xl sm:rounded-3xl shadow-card border border-slate-200/80 p-3.5 sm:p-6 space-y-4 sm:space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-2.5 pb-3.5 sm:pb-5 border-b border-slate-100">
        <h3 class="font-extrabold text-navy-900 text-base sm:text-2xl flex items-center gap-2 min-w-0">
          <i data-lucide="${e.icon}" class="w-5 h-5 sm:w-6 sm:h-6 text-provi-600 shrink-0"></i>
          <span class="truncate">${esc(e.nombre)}${e.unidades.length > 1 ? ` · ${esc(u.nombre)}` : ''}</span>
        </h3>
        <div class="flex flex-wrap gap-1.5">${controles}</div>
      </div>

      <!-- En celular: selector compacto horizontal de días (y calendario mensual colapsable) -->
      ${selectorDiasMovil}

      <div class="grid lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        <div class="${CatalogoState.mostrarCalMovil ? 'block' : 'hidden'} lg:block lg:col-span-5">${colCalendario}</div>
        <div class="lg:col-span-7">${colHoras}</div>
      </div>
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

function renderHistorialCompletoUI() {
  const container = $('historialCompletoContainer');
  if (!container) return;

  const HOY = CatalogoState.hoy;
  const lista = CatalogoState.miHistorial || [];

  if (!lista.length) {
    container.innerHTML = `
      <div class="bg-white rounded-3xl shadow-card border border-slate-200/70 p-8 text-center">
        <div class="font-extrabold text-lg text-navy-900">Sin reservas en los últimos 30 días</div>
      </div>`;
    return;
  }

  container.innerHTML = `<div class="grid gap-3">
    ${lista
      .map((r) => {
        const e = ESTADO_UI[r.estado] || ESTADO_UI.agendada;
        const remMs = r.deadline_ts ? Math.max(0, r.deadline_ts - serverNow()) : 0;

        return `<div class="bg-white rounded-2xl shadow-card border border-slate-200/80 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="text-base sm:text-lg font-extrabold text-navy-900 truncate">${esc(r.espacio_nombre)}</div>
            <div class="text-xs sm:text-sm font-bold text-slate-500 tabular mt-0.5">
              ${r.fecha === HOY ? 'Hoy' : fechaCorta(r.fecha)} · ${
          r.slot === 'DIA' ? '09:00 a 18:00' : `${r.bloque?.inicio} a ${r.bloque?.fin}`
        }${r.duracion_min ? ` · ${fmtDuracion(r.duracion_min)}` : ''}
            </div>
          </div>

          <div class="flex items-center gap-2">
            <span class="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold border rounded-full px-3 py-1 ${e.cls}">
              <i data-lucide="${e.icon}" class="w-3.5 h-3.5"></i>
              ${
                r.estado === 'pendiente_checkin' && r.deadline_ts
                  ? `Check-in <span class="tabular" data-deadline="${r.deadline_ts}">${fmtTimer(remMs)}</span>`
                  : esc(e.txt)
              }
            </span>
            ${
              r.estado === 'pendiente_checkin' || r.estado === 'agendada'
                ? `<button type="button" onclick="cancelarReserva('${r._id}')"
                    class="touch-btn rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3 py-1.5 text-xs sm:text-sm font-extrabold transition">
                    Liberar
                  </button>`
                : r.estado === 'en_uso'
                  ? `<button type="button" onclick="cancelarReserva('${r._id}', true)"
                      class="touch-btn rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-3 py-1.5 text-xs sm:text-sm font-extrabold transition">
                      Salida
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

async function ingresarCoworkDirectoWeb() {
  const rut = CatalogoState.user?.rut || getStoredRut();
  if (!rut) return;
  try {
    await apiFetch('/api/cowork/entrada', {
      method: 'POST',
      body: JSON.stringify({ rut, metodo: 'portal_web' })
    });
    toast('¡Ingreso a Cowork registrado!', 'Puedes marcar tu salida cuando te retires.', 'ok');
    await cargarDisponibilidadCatalogo();
    if (typeof window.onReservaChanged === 'function') window.onReservaChanged();
  } catch (err) {
    toast('Cowork', err.message, 'warn');
  }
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
        checkin_inmediato: false
      })
    });

    const r = res.reserva;
    toast(
      '¡Reserva creada!',
      `${r.espacio_nombre} · Haz Check-in en el Tótem dentro de 15 min.`,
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

async function cancelarReserva(id, esSalida = false) {
  try {
    const res = await apiFetch(`/api/reservas/${encodeURIComponent(id)}/liberar`, {
      method: 'POST',
      body: JSON.stringify({ metodo: esSalida ? 'portal_web_salida' : 'portal_web_liberar' })
    });
    toast(esSalida ? 'Salida registrada' : 'Reserva liberada', res.reserva.espacio_nombre, 'info');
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
    el.textContent = fmtTimer(Math.max(0, dl - now));
  });
}, 1000);
