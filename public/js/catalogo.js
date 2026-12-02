/* =====================================================================
   ProviTech Solutions | Hub Providencia — Catálogo Minimalista
   - Tarjetas limpias: SOLO ícono y título grande
   - Soporta bloqueo en tiempo real de salas por Admin
   - Calendario a la izquierda + Horas lineales hacia abajo a la derecha
   - Mis Reservas limitadas a últimos 30 días + botón Liberar / Registrar Salida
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
  cargarDisponibilidadCatalogo();
}

function selCupo(c) {
  CatalogoState.cupo3d = c;
  renderCatalogoUI();
}

function buildCalendarioIzquierdoHTML(grupoId, fechaSel, HOY) {
  const maxDias = maxDiasAbiertos(grupoId);
  const [hy, hm, hd] = HOY.split('-').map(Number);
  const hoyDate = new Date(hy, hm - 1, hd);
  const dow = hoyDate.getDay();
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
          class="touch-btn relative h-11 sm:h-14 rounded-xl sm:rounded-2xl border-2 font-extrabold text-sm sm:text-lg tabular transition flex flex-col items-center justify-center ${
            seleccionado
              ? 'bg-navy-900 border-navy-900 text-white shadow-md scale-[1.03]'
              : 'bg-emerald-50/80 border-emerald-300 text-navy-900 hover:bg-emerald-100 hover:border-emerald-500'
          }">
          <span>${d.getDate()}</span>
          ${
            esHoy
              ? `<span class="text-[9px] sm:text-[10px] uppercase font-bold ${seleccionado ? 'text-provi-300' : 'text-emerald-700'}">Hoy</span>`
              : `<span class="w-1.5 h-1.5 rounded-full ${seleccionado ? 'bg-provi-300' : 'bg-emerald-500'} mt-0.5"></span>`
          }
        </button>`);
    } else {
      celdas.push(`
        <button type="button" disabled title="Día bloqueado"
          class="h-11 sm:h-14 rounded-xl sm:rounded-2xl border border-slate-200/70 bg-slate-100/80 text-slate-300 font-bold text-sm sm:text-base tabular flex flex-col items-center justify-center cursor-not-allowed">
          <span>${d.getDate()}</span>
          <i data-lucide="lock" class="w-3 h-3 opacity-60 mt-0.5"></i>
        </button>`);
    }
  }

  const mesTitulo = hoyDate.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });

  return `
    <div class="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-3.5 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3.5">
        <div class="text-base sm:text-lg font-extrabold text-navy-900 capitalize">${esc(mesTitulo)}</div>
        <span class="text-[11px] sm:text-xs font-bold bg-white border border-slate-200 text-slate-600 rounded-full px-2.5 py-1">
          ${maxDias === 1 ? 'Hoy y mañana' : '7 días'}
        </span>
      </div>

      <div class="grid grid-cols-7 gap-1 sm:gap-2 text-center text-[11px] sm:text-xs font-extrabold uppercase text-slate-400 mb-2">
        <div>Lu</div><div>Ma</div><div>Mi</div><div>Ju</div><div>Vi</div><div>Sá</div><div>Do</div>
      </div>

      <div class="grid grid-cols-7 gap-1 sm:gap-2">${celdas.join('')}</div>
    </div>`;
}

function buildHorasLinealesDerechaHTML(e, uid, u, disp, fecha, HOY) {
  const tituloFecha = fecha === HOY ? 'Hoy' : fechaCorta(fecha);

  if (disp && disp.habilitado === false) {
    return `
      <div class="rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-8 text-center space-y-2">
        <i data-lucide="lock" class="w-10 h-10 text-rose-500 mx-auto"></i>
        <div class="text-xl font-extrabold text-rose-900">Espacio bloqueado temporalmente</div>
        <div class="text-sm font-semibold text-rose-700">${esc(disp.motivo_bloqueo || 'Mantenimiento o actividad municipal.')}</div>
      </div>`;
  }

  if (e.id === 'cowork') {
    const c = disp?.cupos || { total: u.cupos, usados: 0, libres: u.cupos, porcentaje: 0 };
    const yaEnCowork = uid === 'cowork' && fecha === HOY && Boolean(CatalogoState.visitaCoworkActiva);
    const mia = disp?.mi_reserva || CatalogoState.misReservas.find((r) => r.espacio_id === uid && r.fecha === fecha);

    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div class="text-lg font-extrabold text-navy-900 capitalize">Horario · ${esc(tituloFecha)}</div>
          <span class="text-sm font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-3.5 py-1 tabular">
            ${c.libres} de ${c.total} libres
          </span>
        </div>

        <div class="rounded-2xl border-2 ${
          mia || yaEnCowork ? 'border-provi-500 bg-provi-50/70' : 'border-emerald-300 bg-white'
        } p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
          <div>
            <div class="text-2xl font-extrabold tabular text-navy-900">09:00 – 18:00</div>
            <div class="text-sm font-bold text-slate-500 mt-0.5">${esc(u.nombre)} · Uso libre</div>
          </div>
          <div>
            ${
              yaEnCowork
                ? `<button type="button" onclick="registrarSalidaCoworkWeb()"
                    class="touch-btn rounded-xl bg-amber-500 hover:bg-amber-400 text-white font-extrabold text-base px-5 py-3 flex items-center gap-2">
                    <i data-lucide="log-out" class="w-5 h-5"></i> Registrar Salida
                  </button>`
                : mia
                  ? `<span class="inline-flex items-center gap-2 rounded-xl bg-provi-600 text-white font-extrabold text-base px-5 py-3">
                      <i data-lucide="circle-check" class="w-5 h-5"></i> Reservado
                    </span>`
                  : uid === 'cowork' && fecha === HOY
                    ? `<button type="button" onclick="ingresarCoworkDirectoWeb()" ${c.libres ? '' : 'disabled'}
                        class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-base px-6 py-3.5 transition shadow flex items-center gap-2">
                        <i data-lucide="log-in" class="w-5 h-5"></i> Entrar ahora
                      </button>`
                    : `<button type="button" onclick="reservarSlot('${uid}','DIA')" ${c.libres ? '' : 'disabled'}
                        class="touch-btn rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-extrabold text-base px-6 py-3.5 transition shadow">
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
            <span class="text-sm font-bold text-slate-400">No disponible</span>
          </div>`;
      }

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
        <span class="text-xs font-bold text-slate-400 uppercase tracking-wider">09:00 – 18:00</span>
      </div>
      <div class="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">${filasHTML}</div>
    </div>`;
}

function renderCatalogoUI() {
  const espaciosEl = $('espacios');
  const agendaEl = $('agenda');
  if (!espaciosEl || !agendaEl) return;

  const HOY = CatalogoState.hoy;

  espaciosEl.innerHTML = ESPACIOS.map((e) => {
    const on = e.id === CatalogoState.espacioSel;
    return `<button type="button" onclick="selEspacio('${e.id}')" aria-pressed="${on}"
      class="touch-btn text-left rounded-2xl border-2 px-5 py-5 transition bg-white shadow-card hover:-translate-y-0.5 flex items-center gap-4 ${
        on ? 'border-provi-500 ring-4 ring-provi-100' : 'border-slate-200/80 hover:border-slate-300'
      }">
      <div class="w-12 h-12 shrink-0 rounded-2xl grid place-items-center ${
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

      <div class="grid lg:grid-cols-12 gap-6 mt-6 items-start">
        <div class="lg:col-span-5">${colCalendario}</div>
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
      <div class="bg-white rounded-3xl shadow-card border border-slate-200/70 p-10 text-center">
        <div class="font-extrabold text-xl text-navy-900">Sin reservas en los últimos 30 días</div>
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
        }${r.duracion_min ? ` · ${fmtDuracion(r.duracion_min)}` : ''}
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
                    Liberar
                  </button>`
                : r.estado === 'en_uso'
                  ? `<button type="button" onclick="cancelarReserva('${r._id}', true)"
                      class="rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-4 py-2 text-sm font-extrabold transition">
                      Registrar Salida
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
      body: JSON.stringify({ rut, metodo: CatalogoState.modoTotem ? 'totem_cowork' : 'portal_web' })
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
