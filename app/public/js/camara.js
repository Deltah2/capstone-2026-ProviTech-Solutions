/* =====================================================================
   ProviTech Solutions | Hub Providencia — Sensor Móvil IA (/camara)
   - Bloqueado en escritorio (PC solo monitorea en /admin)
   - Validación anatómica con MoveNet MultiPose + COCO-SSD:
     * Persona REAL: requiere anatomía cabeza/hombros confirmada (NUNCA cuenta una mano como persona)
     * Manos / extremidades aisladas: marcadas en cian como "Mano (ignorada)"
     * Objetos (celular, silla, botella, notebook...): marcados en ámbar y descartados
   - Streaming HD binario (ArrayBuffer JPEG) sin almacenamiento en BD (Ley 21.719)
===================================================================== */

const ESPACIOS_NOMBRES = {
  cowork: 'Cowork',
  sala1: 'Sala 1',
  sala4: 'Sala 4',
  imp3d: 'Impresión 3D',
  laser: 'Corte Láser',
  gamer: 'Lab Videojuegos'
};

const OBJETOS_ES = {
  'cell phone': 'celular',
  laptop: 'notebook',
  bottle: 'botella',
  cup: 'taza',
  chair: 'silla',
  couch: 'sofá',
  backpack: 'mochila',
  handbag: 'bolso',
  book: 'libro',
  keyboard: 'teclado',
  mouse: 'mouse',
  tv: 'pantalla',
  clock: 'reloj',
  scissors: 'tijeras',
  remote: 'control',
  'dining table': 'mesa',
  'potted plant': 'planta'
};

const CamState = {
  esMovil: false,
  running: false,
  cocoModel: null,
  poseDetector: null,
  stream: null,
  socket: null,
  facingMode: 'user',
  espacioId: 'cowork',
  modoPrivacidad: 'video_recuadros',
  mostrarObjetosIgnorados: true,
  tracks: [], // [{ id, bbox, score, keypoints, lastSeen, hits }]
  nextTrackId: 1,
  lastStreamEmitMs: 0,
  encodingFrame: false,
  lastFpsTs: performance.now(),
  frameCountFps: 0,
  fps: 0,
  rafId: null,
  busyDetect: false,
  personasCount: 0,
  manosIgnoradas: [],
  objetosIgnorados: [],
  offscreenCanvas: null,
  offscreenCtx: null
};

function esDispositivoMovil() {
  const ua = navigator.userAgent || '';
  const mobileUa = /iPhone|iPad|iPod|Android|Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const ipadDesktopMode = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return mobileUa || ipadDesktopMode;
}

function traducirObjeto(cls) {
  return OBJETOS_ES[cls] || cls;
}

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

function kpPorNombre(keypoints) {
  const map = {};
  for (const kp of keypoints || []) {
    if (kp.name) map[kp.name] = kp;
  }
  return map;
}

// Convierte una pose de MoveNet en Persona REAL solo si confirma cabeza + hombros/torso
function extraerPersonasDesdePoses(poses, W, H) {
  const personas = [];
  for (const pose of poses || []) {
    const kps = kpPorNombre(pose.keypoints);
    const cabezaKps = ['nose', 'left_eye', 'right_eye', 'left_ear', 'right_ear']
      .map((k) => kps[k])
      .filter((k) => k && (k.score || 0) >= 0.32);
    const hombrosKps = ['left_shoulder', 'right_shoulder']
      .map((k) => kps[k])
      .filter((k) => k && (k.score || 0) >= 0.30);
    const torsoKps = ['left_hip', 'right_hip']
      .map((k) => kps[k])
      .filter((k) => k && (k.score || 0) >= 0.28);

    // Regla anatómica estricta: requiere (cabeza + al menos 1 hombro) O (ambos hombros + torso/cabeza)
    const anatomiaValida =
      (cabezaKps.length >= 1 && hombrosKps.length >= 1) ||
      (hombrosKps.length === 2 && (cabezaKps.length >= 1 || torsoKps.length >= 1)) ||
      cabezaKps.length >= 3;

    if (!anatomiaValida) continue;

    // Construir caja anatómica usando cabeza + hombros + torso (excluyendo muñecas lejanas para no deformar)
    const coreKps = [...cabezaKps, ...hombrosKps, ...torsoKps];
    let minX = W;
    let minY = H;
    let maxX = 0;
    let maxY = 0;
    for (const kp of coreKps) {
      minX = Math.min(minX, kp.x);
      minY = Math.min(minY, kp.y);
      maxX = Math.max(maxX, kp.x);
      maxY = Math.max(maxY, kp.y);
    }

    const coreW = Math.max(40, maxX - minX);
    const coreH = Math.max(50, maxY - minY);
    const padX = coreW * 0.42;
    const padTop = coreH * 0.45;
    const padBot = torsoKps.length ? coreH * 0.35 : coreH * 0.85;

    const bx = Math.max(4, minX - padX);
    const by = Math.max(4, minY - padTop);
    const bw = Math.min(W - bx - 4, coreW + padX * 2);
    const bh = Math.min(H - by - 4, coreH + padTop + padBot);

    const avgScore =
      coreKps.reduce((acc, k) => acc + (k.score || 0.5), 0) / Math.max(1, coreKps.length);

    personas.push({
      bbox: [bx, by, bw, bh],
      score: Math.min(0.99, Math.max(0.55, avgScore)),
      keypoints: pose.keypoints,
      kpsMap: kps
    });
  }
  return personas;
}

// Fusiona detecciones de Pose (esqueleto) + COCO-SSD para separar Personas vs Manos vs Objetos
function fusionarDetecciones(poses, cocoPreds, W, H) {
  const personasPose = extraerPersonasDesdePoses(poses, W, H);
  const cocoPersonas = (cocoPreds || []).filter((p) => p.class === 'person' && p.score >= 0.45);
  const objetos = (cocoPreds || [])
    .filter((p) => p.class !== 'person' && p.score >= 0.45)
    .map((o) => ({ ...o, labelEs: traducirObjeto(o.class) }));

  const personasConfirmadas = [];
  const manosIgnoradas = [];
  const cocoUsadas = new Set();

  if (CamState.poseDetector) {
    // 1. Cada persona confirmada por esqueleto puede refinar su caja con la mejor caja COCO que la contenga
    for (const pp of personasPose) {
      let bestBox = pp.bbox;
      let bestScore = pp.score;
      let bestIdx = -1;
      let bestIoU = 0;

      cocoPersonas.forEach((cp, idx) => {
        if (cocoUsadas.has(idx)) return;
        const iou = calcIoU(pp.bbox, cp.bbox);
        if (iou > bestIoU && iou >= 0.18) {
          bestIoU = iou;
          bestIdx = idx;
        }
      });

      if (bestIdx >= 0) {
        cocoUsadas.add(bestIdx);
        const cp = cocoPersonas[bestIdx];
        // Promedio ponderado: prioriza estabilidad de COCO pero anclada a la anatomía real
        bestBox = [
          cp.bbox[0] * 0.55 + pp.bbox[0] * 0.45,
          cp.bbox[1] * 0.55 + pp.bbox[1] * 0.45,
          cp.bbox[2] * 0.55 + pp.bbox[2] * 0.45,
          cp.bbox[3] * 0.55 + pp.bbox[3] * 0.45
        ];
        bestScore = Math.max(pp.score, cp.score);
      }

      personasConfirmadas.push({
        bbox: bestBox,
        score: bestScore,
        keypoints: pp.keypoints
      });

      // Detectar muñecas levantadas fuera del torso como referencia visual de mano separada
      ['left_wrist', 'right_wrist'].forEach((wk) => {
        const wkp = pp.kpsMap[wk];
        if (wkp && (wkp.score || 0) >= 0.48) {
          const hombro = pp.kpsMap[wk === 'left_wrist' ? 'left_shoulder' : 'right_shoulder'];
          if (hombro && wkp.y < hombro.y + 40) {
            const boxSize = Math.max(48, Math.min(110, bestBox[2] * 0.34));
            manosIgnoradas.push({
              bbox: [
                Math.max(4, wkp.x - boxSize / 2),
                Math.max(4, wkp.y - boxSize / 2),
                boxSize,
                boxSize
              ],
              label: 'Mano (ignorada)'
            });
          }
        }
      });
    }

    // 2. Cualquier caja COCO "person" que NO tiene esqueleto cabeza/hombros -> es una mano/brazo aislado (IGNORADA!)
    cocoPersonas.forEach((cp, idx) => {
      if (cocoUsadas.has(idx)) return;
      // Si se superpone fuertemente a una persona ya confirmada, es duplicado del mismo cuerpo
      const solapaPersona = personasConfirmadas.some((pc) => calcIoU(pc.bbox, cp.bbox) > 0.25);
      if (!solapaPersona) {
        manosIgnoradas.push({
          bbox: cp.bbox,
          label: 'Mano / Extremidad (ignorada)'
        });
      }
    });
  } else {
    // Respaldo si MoveNet no cargó: filtro estricto de confianza y proporción
    for (const cp of cocoPersonas) {
      if (cp.score < 0.65) continue;
      const areaRatio = (cp.bbox[2] * cp.bbox[3]) / Math.max(1, W * H);
      if (areaRatio < 0.04) {
        manosIgnoradas.push({ bbox: cp.bbox, label: 'Mano / Parcial (ignorada)' });
      } else {
        personasConfirmadas.push({ bbox: cp.bbox, score: cp.score, keypoints: [] });
      }
    }
  }

  return { personasConfirmadas, manosIgnoradas, objetos };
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
      if ((iou > 0.14 || dist < 0.24) && score > bestScore) {
        bestScore = score;
        bestTrack = tr;
      }
    }

    if (bestTrack) {
      matchedTrackIds.add(bestTrack.id);
      const alpha = 0.58;
      bestTrack.bbox = [
        bestTrack.bbox[0] * (1 - alpha) + det.bbox[0] * alpha,
        bestTrack.bbox[1] * (1 - alpha) + det.bbox[1] * alpha,
        bestTrack.bbox[2] * (1 - alpha) + det.bbox[2] * alpha,
        bestTrack.bbox[3] * (1 - alpha) + det.bbox[3] * alpha
      ];
      bestTrack.score = det.score;
      bestTrack.keypoints = det.keypoints || [];
      bestTrack.lastSeen = ahora;
      bestTrack.hits = Math.min(10, (bestTrack.hits || 1) + 1);
      nuevosTracks.push(bestTrack);
    } else {
      nuevosTracks.push({
        id: CamState.nextTrackId++,
        bbox: det.bbox,
        score: det.score,
        keypoints: det.keypoints || [],
        lastSeen: ahora,
        hits: 1
      });
    }
  }

  for (const tr of CamState.tracks) {
    if (!matchedTrackIds.has(tr.id) && ahora - tr.lastSeen < 750) {
      nuevosTracks.push(tr);
    }
  }

  CamState.tracks = nuevosTracks;
  // Histéresis: confirmar persona tras 2 frames consecutivos para evitar falsos positivos momentáneos
  return nuevosTracks.filter((t) => (t.hits || 1) >= 2 || ahora - t.lastSeen < 100);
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
  if (!CamState.esMovil) return;
  if (CamState.running) {
    await detenerCamaraIA(false);
  } else {
    await iniciarCamaraIA();
  }
}

async function iniciarCamaraIA() {
  if (!CamState.esMovil) {
    toast('Solo disponible en celular', 'En escritorio utiliza el Panel Admin para ver el streaming.', 'warn');
    return;
  }

  const statusEl = $('camLoadStatus');
  const btnInit = $('btnIniciarCamIa');
  if (btnInit) btnInit.disabled = true;

  try {
    // 1. Cargar MoveNet MultiPose (validación anatómica real: evita confundir manos con personas)
    if (!CamState.poseDetector && window.poseDetection) {
      if (statusEl) statusEl.textContent = 'Cargando IA anatómica MoveNet (personas vs manos)…';
      try {
        CamState.poseDetector = await window.poseDetection.createDetector(
          window.poseDetection.SupportedModels.MoveNet,
          {
            modelType: window.poseDetection.movenet.modelType.MULTIPOSE_LIGHTNING,
            enableSmoothing: true,
            minPoseScore: 0.25
          }
        );
      } catch (e) {
        console.warn('[CamaraIA] MoveNet fallback:', e.message);
      }
    }

    // 2. Cargar COCO-SSD para detección de objetos ignorados
    if (!CamState.cocoModel) {
      if (statusEl) statusEl.textContent = 'Cargando detector de objetos…';
      if (!window.cocoSsd) throw new Error('TensorFlow COCO-SSD no cargó.');
      CamState.cocoModel = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
    }

    // 3. Abrir cámara HD (1280×720 en iPhone)
    if (statusEl) statusEl.textContent = 'Activando cámara HD…';
    const video = $('camVideo');
    CamState.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: CamState.facingMode },
        width: { ideal: 1280 },
        height: { ideal: 720 }
      },
      audio: false
    });

    video.srcObject = CamState.stream;
    video.setAttribute('playsinline', 'true');
    video.setAttribute('webkit-playsinline', 'true');
    video.muted = true;
    await video.play();

    const canvas = $('camCanvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 540;

    if (!CamState.offscreenCanvas) {
      CamState.offscreenCanvas = document.createElement('canvas');
      CamState.offscreenCtx = CamState.offscreenCanvas.getContext('2d');
    }

    CamState.running = true;
    CamState.tracks = [];
    $('camIdleOverlay')?.classList.add('hidden');
    if ($('txtToggleCamRun')) $('txtToggleCamRun').textContent = 'Detener';
    setStatusBadge(true, 'EN VIVO HD');
    if (statusEl) statusEl.textContent = '';

    toast('Sensor Móvil HD activo', `Transmitiendo ${ESPACIOS_NOMBRES[CamState.espacioId]} al Panel Admin.`, 'ok');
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

function dibujarEscena(video, canvas, tracks, manosIgnoradas, objetosIgnorados) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const modo = CamState.modoPrivacidad;
  const scaleFont = Math.max(1, W / 640);

  ctx.save();
  ctx.clearRect(0, 0, W, H);

  if (modo === 'solo_siluetas') {
    ctx.fillStyle = '#151B20';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(51, 154, 185, 0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
  } else if (modo === 'ley_21719_blur') {
    ctx.filter = 'blur(18px) brightness(0.78)';
    ctx.drawImage(video, 0, 0, W, H);
    ctx.filter = 'none';
  } else {
    ctx.drawImage(video, 0, 0, W, H);
  }

  // Objetos ignorados (ámbar)
  if (CamState.mostrarObjetosIgnorados) {
    for (const obj of objetosIgnorados) {
      const [ox, oy, ow, oh] = obj.bbox;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.lineWidth = 2 * scaleFont;
      ctx.setLineDash([6, 5]);
      ctx.strokeRect(ox, oy, ow, oh);
      ctx.setLineDash([]);

      const tag = `Objeto: ${obj.labelEs || obj.class}`;
      ctx.font = `bold ${Math.round(12 * scaleFont)}px Inter, sans-serif`;
      const tw = ctx.measureText(tag).width + 12;
      const th = Math.round(20 * scaleFont);
      ctx.fillStyle = 'rgba(30, 37, 43, 0.85)';
      ctx.fillRect(ox, Math.max(0, oy - th), tw, th);
      ctx.fillStyle = '#FCD34D';
      ctx.fillText(tag, ox + 6, Math.max(th - 5, oy - 5));
    }

    // Manos / extremidades ignoradas (celeste)
    for (const mano of manosIgnoradas) {
      const [mx, my, mw, mh] = mano.bbox;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
      ctx.lineWidth = 2 * scaleFont;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(mx, my, mw, mh);
      ctx.setLineDash([]);

      const tag = mano.label || 'Mano (ignorada)';
      ctx.font = `bold ${Math.round(11 * scaleFont)}px Inter, sans-serif`;
      const tw = ctx.measureText(tag).width + 12;
      const th = Math.round(19 * scaleFont);
      ctx.fillStyle = 'rgba(12, 74, 110, 0.88)';
      ctx.fillRect(mx, Math.max(0, my - th), tw, th);
      ctx.fillStyle = '#7DD3FC';
      ctx.fillText(tag, mx + 6, Math.max(th - 5, my - 5));
    }
  }

  // Personas REALES confirmadas por anatomía (verde esmeralda)
  for (const tr of tracks) {
    const [x, y, w, h] = tr.bbox;
    if (modo === 'solo_siluetas') {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
      ctx.fillRect(x, y, w, h);
    }

    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 3 * scaleFont;
    ctx.strokeRect(x, y, w, h);

    // Puntos clave cabeza/hombros sutiles (demuestran validación anatómica)
    for (const kp of tr.keypoints || []) {
      if ((kp.score || 0) >= 0.35 && ['nose', 'left_shoulder', 'right_shoulder'].includes(kp.name)) {
        ctx.fillStyle = '#34D399';
        ctx.beginPath();
        ctx.arc(kp.x, kp.y, 4 * scaleFont, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const pct = Math.round((tr.score || 0.9) * 100);
    const label = `#${tr.id} Persona ${pct}%`;
    ctx.font = `bold ${Math.round(13 * scaleFont)}px Montserrat, Inter, sans-serif`;
    const lw = ctx.measureText(label).width + 16;
    const lh = Math.round(24 * scaleFont);
    const ly = Math.max(lh, y);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(x, ly - lh, lw, lh);
    ctx.fillStyle = '#052E16';
    ctx.fillText(label, x + 8, ly - Math.round(7 * scaleFont));
  }

  ctx.restore();
}

function emitirFrameBinarioAlServidor(canvas, tracks, manosIgnoradas, objetosIgnorados) {
  const ahora = Date.now();
  if (!CamState.socket || !CamState.socket.connected) return;
  if (CamState.encodingFrame || ahora - CamState.lastStreamEmitMs < 180) return; // ~5.5 FPS HD binario
  CamState.lastStreamEmitMs = ahora;
  CamState.encodingFrame = true;

  const targetW = Math.min(854, canvas.width);
  const scale = targetW / Math.max(1, canvas.width);
  const targetH = Math.round(canvas.height * scale);

  CamState.offscreenCanvas.width = targetW;
  CamState.offscreenCanvas.height = targetH;
  CamState.offscreenCtx.drawImage(canvas, 0, 0, targetW, targetH);

  CamState.offscreenCanvas.toBlob(
    async (blob) => {
      try {
        if (!blob || !CamState.socket?.connected) return;
        const arrBuf = await blob.arrayBuffer();
        CamState.socket.emit('camara_stream', {
          espacio_id: CamState.espacioId,
          espacio_nombre: ESPACIOS_NOMBRES[CamState.espacioId] || CamState.espacioId,
          personas: tracks.length,
          manos_ignoradas: manosIgnoradas.length,
          objetos_ignorados: objetosIgnorados.length,
          clases_ignoradas: [...new Set(objetosIgnorados.map((o) => o.labelEs || o.class))].slice(0, 5),
          modo_privacidad: CamState.modoPrivacidad,
          fuente: 'web_movil',
          resolucion: `${targetW}×${targetH}`,
          fps: CamState.fps,
          frameBin: arrBuf,
          ts: ahora
        });
      } finally {
        CamState.encodingFrame = false;
      }
    },
    'image/jpeg',
    0.8
  );
}

async function loopDeteccion() {
  if (!CamState.running) return;
  const video = $('camVideo');
  const canvas = $('camCanvas');

  if (video && video.readyState >= 2 && CamState.cocoModel && !CamState.busyDetect) {
    CamState.busyDetect = true;
    try {
      const [poses, cocoPreds] = await Promise.all([
        CamState.poseDetector ? CamState.poseDetector.estimatePoses(video).catch(() => []) : Promise.resolve([]),
        CamState.cocoModel.detect(video, 15, 0.42).catch(() => [])
      ]);

      const { personasConfirmadas, manosIgnoradas, objetos } = fusionarDetecciones(
        poses,
        cocoPreds,
        canvas.width,
        canvas.height
      );

      const tracks = actualizarTracks(personasConfirmadas, canvas.width, canvas.height);
      CamState.personasCount = tracks.length;
      CamState.manosIgnoradas = manosIgnoradas;
      CamState.objetosIgnorados = objetos;

      dibujarEscena(video, canvas, tracks, manosIgnoradas, objetos);
      emitirFrameBinarioAlServidor(canvas, tracks, manosIgnoradas, objetos);

      CamState.frameCountFps++;
      const nowPerf = performance.now();
      if (nowPerf - CamState.lastFpsTs >= 1000) {
        CamState.fps = Math.round((CamState.frameCountFps * 1000) / (nowPerf - CamState.lastFpsTs));
        CamState.frameCountFps = 0;
        CamState.lastFpsTs = nowPerf;
        if ($('statFpsIa')) $('statFpsIa').textContent = String(CamState.fps);
      }

      if ($('statPersonasIa')) $('statPersonasIa').textContent = String(tracks.length);
      if ($('statManosIa')) $('statManosIa').textContent = String(manosIgnoradas.length);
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

  CamState.esMovil = esDispositivoMovil();

  // Bloqueo estricto en escritorio: el PC solo recibe streaming desde /admin
  if (!CamState.esMovil) {
    $('camMobileMain')?.classList.add('hidden');
    $('camDesktopBlock')?.classList.remove('hidden');
    setStatusBadge(false, 'Solo Móvil');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const espParam = params.get('espacio');
  if (espParam && ESPACIOS_NOMBRES[espParam] && $('camEspacioSel')) {
    $('camEspacioSel').value = espParam;
    CamState.espacioId = espParam;
  }

  CamState.socket = initRealtimeSocket({
    onConnect: () => {
      if (CamState.running) setStatusBadge(true, 'EN VIVO HD');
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
