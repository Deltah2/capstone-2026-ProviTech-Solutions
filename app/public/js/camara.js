/* =====================================================================
   ProviTech Solutions | Hub Providencia — Cámara IA en Borde (/camara)
   - Detección real en iOS Safari / Android / Mac con TensorFlow.js COCO-SSD
   - Filtra estrictamente personas (`class === 'person'`) vs objetos (sillas, mesas, laptops)
   - Seguimiento multi-persona con ID temporal (#1, #2...) + suavizado de recuadro
   - Streaming en vivo por Socket.IO hacia /admin sin guardar video en disco ni BD (Ley 21.719)
===================================================================== */

const ESPACIOS_NOMBRES = {
  cowork: 'Cowork',
  sala1: 'Sala 1',
  sala4: 'Sala 4',
  imp3d: 'Impresión 3D',
  laser: 'Corte Láser',
  gamer: 'Lab Videojuegos'
};

const CamState = {
  running: false,
  model: null,
  stream: null,
  socket: null,
  facingMode: 'user', // 'user' (frontal para probar contigo mismo) | 'environment' (trasera para sala)
  espacioId: 'cowork',
  modoPrivacidad: 'video_recuadros', // 'video_recuadros' | 'ley_21719_blur' | 'solo_siluetas'
  mostrarObjetosIgnorados: true,
  tracks: [], // [{ id, bbox: [x,y,w,h], score, lastSeen }]
  nextTrackId: 1,
  lastStreamEmitMs: 0,
  lastFpsTs: performance.now(),
  frameCountFps: 0,
  fps: 0,
  rafId: null,
  busyDetect: false,
  personasCount: 0,
  objetosIgnorados: [],
  offscreenCanvas: null,
  offscreenCtx: null
};

function calcIoU(a, b) {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (inter <= 0) return 0;
  const areaA = a[2] * a[3];
  const areaB = b[2] * b[3];
  return inter / Math.max(1, areaA + areaB - inter);
}

function centerDistNorm(a, b, diag) {
  const ax = a[0] + a[2] / 2;
  const ay = a[1] + a[3] / 2;
  const bx = b[0] + b[2] / 2;
  const by = b[1] + b[3] / 2;
  return Math.hypot(ax - bx, ay - by) / Math.max(1, diag);
}

function actualizarTracks(deteccionesPersonas, width, height) {
  const ahora = Date.now();
  const diag = Math.hypot(width, height);
  const matchedTrackIds = new Set();
  const nuevosTracks = [];

  for (const det of deteccionesPersonas) {
    let bestTrack = null;
    let bestScore = -1;

    for (const tr of CamState.tracks) {
      if (matchedTrackIds.has(tr.id)) continue;
      const iou = calcIoU(tr.bbox, det.bbox);
      const dist = centerDistNorm(tr.bbox, det.bbox, diag);
      const score = iou * 2 - dist;
      if ((iou > 0.15 || dist < 0.22) && score > bestScore) {
        bestScore = score;
        bestTrack = tr;
      }
    }

    if (bestTrack) {
      matchedTrackIds.add(bestTrack.id);
      // Suavizado exponencial del recuadro para seguimiento fluido
      const alpha = 0.65;
      bestTrack.bbox = [
        bestTrack.bbox[0] * (1 - alpha) + det.bbox[0] * alpha,
        bestTrack.bbox[1] * (1 - alpha) + det.bbox[1] * alpha,
        bestTrack.bbox[2] * (1 - alpha) + det.bbox[2] * alpha,
        bestTrack.bbox[3] * (1 - alpha) + det.bbox[3] * alpha
      ];
      bestTrack.score = det.score;
      bestTrack.lastSeen = ahora;
      nuevosTracks.push(bestTrack);
    } else {
      nuevosTracks.push({
        id: CamState.nextTrackId++,
        bbox: det.bbox,
        score: det.score,
        lastSeen: ahora
      });
    }
  }

  // Conservar tracks perdidos brevemente (900ms) para evitar parpadeo si alguien gira
  for (const tr of CamState.tracks) {
    if (!matchedTrackIds.has(tr.id) && ahora - tr.lastSeen < 900) {
      nuevosTracks.push(tr);
    }
  }

  CamState.tracks = nuevosTracks;
  return nuevosTracks;
}

function setStatusBadge(active, text) {
  const dot = $('camLiveDot');
  const txt = $('camLiveTxt');
  if (dot) {
    dot.className = active
      ? 'w-2 h-2 rounded-full bg-rose-500 animate-pulse'
      : 'w-2 h-2 rounded-full bg-slate-400';
  }
  if (txt) txt.textContent = text;
}

function cambiarEspacioCamara() {
  const prev = CamState.espacioId;
  CamState.espacioId = $('camEspacioSel')?.value || 'cowork';
  if (CamState.socket && prev !== CamState.espacioId) {
    CamState.socket.emit('camara_detener', { espacio_id: prev });
  }
  CamState.tracks = [];
}

function cambiarModoPrivacidad() {
  CamState.modoPrivacidad = $('camModoPriv')?.value || 'video_recuadros';
}

function alternarMostrarObjetos() {
  CamState.mostrarObjetosIgnorados = !CamState.mostrarObjetosIgnorados;
  if ($('txtMostrarObj')) {
    $('txtMostrarObj').textContent = CamState.mostrarObjetosIgnorados ? 'Ver Obj.' : 'Solo Pers.';
  }
}

async function cambiarLenteCamara() {
  CamState.facingMode = CamState.facingMode === 'user' ? 'environment' : 'user';
  if ($('txtLenteCam')) {
    $('txtLenteCam').textContent = CamState.facingMode === 'user' ? 'Frontal' : 'Trasera';
  }
  if (CamState.running) {
    await detenerCamaraIA(true);
    await iniciarCamaraIA();
  }
}

async function alternarCamaraIA() {
  if (CamState.running) {
    await detenerCamaraIA(false);
  } else {
    await iniciarCamaraIA();
  }
}

async function iniciarCamaraIA() {
  const statusEl = $('camLoadStatus');
  const btnInit = $('btnIniciarCamIa');
  if (btnInit) btnInit.disabled = true;

  try {
    // 1. Cargar modelo COCO-SSD (lite_mobilenet_v2: rápido y preciso en iPhone SE 2)
    if (!CamState.model) {
      if (statusEl) statusEl.textContent = 'Cargando modelo IA de personas (primera vez ~3s)…';
      if (!window.cocoSsd) throw new Error('Librería TensorFlow COCO-SSD no cargó.');
      CamState.model = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
    }

    // 2. Abrir cámara (compatible iOS Safari inline)
    if (statusEl) statusEl.textContent = 'Activando cámara…';
    const video = $('camVideo');
    CamState.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: CamState.facingMode },
        width: { ideal: 640 },
        height: { ideal: 480 }
      },
      audio: false
    });

    video.srcObject = CamState.stream;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.muted = true;
    await video.play();

    const canvas = $('camCanvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;

    if (!CamState.offscreenCanvas) {
      CamState.offscreenCanvas = document.createElement('canvas');
      CamState.offscreenCtx = CamState.offscreenCanvas.getContext('2d');
    }

    CamState.running = true;
    CamState.tracks = [];
    $('camIdleOverlay')?.classList.add('hidden');
    if ($('txtToggleCamRun')) $('txtToggleCamRun').textContent = 'Detener';
    setStatusBadge(true, 'EN VIVO');
    if (statusEl) statusEl.textContent = '';

    toast('Cámara IA activa', `Transmitiendo aforo de ${ESPACIOS_NOMBRES[CamState.espacioId]} al Panel Admin.`, 'ok');
    loopDeteccion();
  } catch (err) {
    console.error('[CamaraIA]', err);
    if (statusEl) statusEl.textContent = `Error: ${err.message}`;
    toast('No se pudo abrir la cámara', err.message, 'bad');
    setStatusBadge(false, 'Error');
  } finally {
    if (btnInit) btnInit.disabled = false;
  }
}

async function detenerCamaraIA(silencioso = false) {
  CamState.running = false;
  if (CamState.rafId) cancelAnimationFrame(CamState.rafId);
  if (CamState.stream) {
    CamState.stream.getTracks().forEach((t) => t.stop());
    CamState.stream = null;
  }
  if (CamState.socket) {
    CamState.socket.emit('camara_detener', { espacio_id: CamState.espacioId });
  }
  if (!silencioso) {
    $('camIdleOverlay')?.classList.remove('hidden');
    if ($('txtToggleCamRun')) $('txtToggleCamRun').textContent = 'Iniciar';
    setStatusBadge(false, 'Detenida');
  }
}

function dibujarEscena(video, canvas, tracks, objetosIgnorados) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const modo = CamState.modoPrivacidad;

  ctx.save();
  ctx.clearRect(0, 0, W, H);

  // 1. Fondo según modo de privacidad (Ley 21.719)
  if (modo === 'solo_siluetas') {
    ctx.fillStyle = '#151B20';
    ctx.fillRect(0, 0, W, H);
    // Cuadrícula espacial minimalista
    ctx.strokeStyle = 'rgba(51, 154, 185, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
  } else if (modo === 'ley_21719_blur') {
    ctx.filter = 'blur(14px) brightness(0.75)';
    ctx.drawImage(video, 0, 0, W, H);
    ctx.filter = 'none';
  } else {
    ctx.drawImage(video, 0, 0, W, H);
  }

  // 2. Marco sutil de Zona de Monitoreo (ROI)
  ctx.strokeStyle = 'rgba(51, 154, 185, 0.7)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.setLineDash([]);

  // 3. Dibujar objetos ignorados (si está activo) para demostrar que los filtra
  if (CamState.mostrarObjetosIgnorados) {
    for (const obj of objetosIgnorados) {
      const [ox, oy, ow, oh] = obj.bbox;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(ox, oy, ow, oh);
      ctx.setLineDash([]);

      const tag = `Ignorado: ${obj.class}`;
      ctx.font = 'bold 12px Inter, sans-serif';
      const tw = ctx.measureText(tag).width + 10;
      ctx.fillStyle = 'rgba(30, 37, 43, 0.8)';
      ctx.fillRect(ox, Math.max(0, oy - 20), tw, 18);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText(tag, ox + 5, Math.max(13, oy - 7));
    }
  }

  // 4. Dibujar recuadros de seguimiento para PERSONAS detectadas
  for (const tr of tracks) {
    const [x, y, w, h] = tr.bbox;

    // Si está en modo solo siluetas, llenar bloque translúcido de persona
    if (modo === 'solo_siluetas') {
      ctx.fillStyle = 'rgba(51, 154, 185, 0.25)';
      ctx.fillRect(x, y, w, h);
    }

    // Recuadro principal verde esmeralda
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);

    // Esquinas reforzadas tipo cámara de analítica profesional
    const cLen = Math.min(20, w * 0.22, h * 0.22);
    ctx.strokeStyle = '#339AB9';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y + cLen); ctx.lineTo(x, y); ctx.lineTo(x + cLen, y);
    ctx.moveTo(x + w - cLen, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + cLen);
    ctx.moveTo(x, y + h - cLen); ctx.lineTo(x, y + h); ctx.lineTo(x + cLen, y + h);
    ctx.moveTo(x + w - cLen, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - cLen);
    ctx.stroke();

    // Etiqueta con ID de seguimiento y confianza
    const pct = Math.round((tr.score || 0.85) * 100);
    const label = `#${tr.id} Persona ${pct}%`;
    ctx.font = 'bold 14px Montserrat, Inter, sans-serif';
    const lw = ctx.measureText(label).width + 14;
    const ly = Math.max(24, y);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(x, ly - 24, lw, 24);
    ctx.fillStyle = '#062019';
    ctx.fillText(label, x + 7, ly - 7);
  }

  // 5. HUD superior sobre el video (se ve igual en el streaming del Admin)
  const hud = `${ESPACIOS_NOMBRES[CamState.espacioId] || CamState.espacioId} · ${tracks.length} persona${tracks.length === 1 ? '' : 's'} · EN VIVO`;
  ctx.font = 'bold 13px Montserrat, Inter, sans-serif';
  const hudW = ctx.measureText(hud).width + 26;
  ctx.fillStyle = 'rgba(21, 27, 32, 0.82)';
  ctx.fillRect(20, 20, hudW, 28);
  ctx.fillStyle = '#EF4444';
  ctx.beginPath();
  ctx.arc(32, 34, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(hud, 42, 38);

  ctx.restore();
}

function emitirFrameAlServidor(canvas, tracks, objetosIgnorados) {
  const ahora = Date.now();
  if (!CamState.socket || !CamState.socket.connected) return;
  if (ahora - CamState.lastStreamEmitMs < 380) return; // ~2.6 FPS estable y liviano en 4G/Wi-Fi
  CamState.lastStreamEmitMs = ahora;

  // Escalar frame saliente a máx 440px de ancho para streaming ultra fluido en Render
  const targetW = Math.min(440, canvas.width);
  const scale = targetW / Math.max(1, canvas.width);
  const targetH = Math.round(canvas.height * scale);

  CamState.offscreenCanvas.width = targetW;
  CamState.offscreenCanvas.height = targetH;
  CamState.offscreenCtx.drawImage(canvas, 0, 0, targetW, targetH);

  const frameDataUrl = CamState.offscreenCanvas.toDataURL('image/jpeg', 0.55);

  CamState.socket.emit('camara_stream', {
    espacio_id: CamState.espacioId,
    espacio_nombre: ESPACIOS_NOMBRES[CamState.espacioId] || CamState.espacioId,
    personas: tracks.length,
    objetos_ignorados: objetosIgnorados.length,
    clases_ignoradas: [...new Set(objetosIgnorados.map((o) => o.class))].slice(0, 5),
    modo_privacidad: CamState.modoPrivacidad,
    fps: CamState.fps,
    frame: frameDataUrl,
    ts: ahora
  });
}

async function loopDeteccion() {
  if (!CamState.running) return;
  const video = $('camVideo');
  const canvas = $('camCanvas');

  if (video && video.readyState >= 2 && CamState.model && !CamState.busyDetect) {
    CamState.busyDetect = true;
    try {
      const preds = await CamState.model.detect(video, 20, 0.42);
      const personas = preds.filter((p) => p.class === 'person' && p.score >= 0.45);
      const objetos = preds.filter((p) => p.class !== 'person' && p.score >= 0.45);

      const tracks = actualizarTracks(personas, canvas.width, canvas.height);
      CamState.personasCount = tracks.length;
      CamState.objetosIgnorados = objetos;

      dibujarEscena(video, canvas, tracks, objetos);
      emitirFrameAlServidor(canvas, tracks, objetos);

      // Calcular FPS
      CamState.frameCountFps++;
      const nowPerf = performance.now();
      if (nowPerf - CamState.lastFpsTs >= 1000) {
        CamState.fps = Math.round((CamState.frameCountFps * 1000) / (nowPerf - CamState.lastFpsTs));
        CamState.frameCountFps = 0;
        CamState.lastFpsTs = nowPerf;
        if ($('statFpsIa')) $('statFpsIa').textContent = `${CamState.fps} fps`;
      }

      if ($('statPersonasIa')) $('statPersonasIa').textContent = String(tracks.length);
      if ($('statObjetosIa')) $('statObjetosIa').textContent = String(objetos.length);
    } catch (err) {
      console.warn('[CamaraIA] Frame error:', err.message);
    } finally {
      CamState.busyDetect = false;
    }
  }

  if (CamState.running) {
    CamState.rafId = requestAnimationFrame(loopDeteccion);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) window.lucide.createIcons();

  // Permitir preseleccionar espacio por query string (?espacio=cowork)
  const params = new URLSearchParams(window.location.search);
  const espParam = params.get('espacio');
  if (espParam && ESPACIOS_NOMBRES[espParam] && $('camEspacioSel')) {
    $('camEspacioSel').value = espParam;
    CamState.espacioId = espParam;
  }

  CamState.socket = initRealtimeSocket({
    onConnect: () => {
      if (CamState.running) setStatusBadge(true, 'EN VIVO');
    },
    onDisconnect: () => {
      if (CamState.running) setStatusBadge(false, 'Reconectando');
    }
  });

  window.addEventListener('beforeunload', () => {
    if (CamState.socket && CamState.running) {
      CamState.socket.emit('camara_detener', { espacio_id: CamState.espacioId });
    }
  });
});
