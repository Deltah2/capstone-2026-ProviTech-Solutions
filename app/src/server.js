/**
 * Servidor Principal HTTP + Express + Socket.IO
 * ProviTech Solutions | Hub Providencia (Municipalidad de Providencia · Universidad Mayor)
 */

require('dotenv').config();
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const { Server } = require('socket.io');
const { WebSocketServer } = require('ws');

const { connectDB, getEngineInfo } = require('./config/db');
const { seedDatabase } = require('./services/seed');
const { startToleranceWorker, getDemoMode } = require('./services/toleranceWorker');
const { createApiRouter } = require('./routes/api');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 10000,
  pingTimeout: 5000,
  maxHttpBufferSize: 4e6, // Hasta 4 MB para frames HD binarios efímeros en RAM
  destroyUpgrade: false   // Permite que /ws/camara (App iOS nativa) conviva sin conflictos con /socket.io/
});

// Estado efímero en RAM de cámaras IA activas (Ley 21.719: NUNCA se guarda video ni imágenes en BD)
const camarasEnVivoMap = new Map();
const CAM_TTL_MS = 12000;

function getCamarasEnVivo() {
  const ahora = Date.now();
  const activas = [];
  for (const [espId, info] of camarasEnVivoMap.entries()) {
    if (ahora - info.ultimo_ts > CAM_TTL_MS) {
      camarasEnVivoMap.delete(espId);
    } else {
      activas.push({ ...info });
    }
  }
  return activas;
}

function sanitizarYTransmitirCamara(ownerId, payload = {}, frameBin = null, frameBase64 = null, emitter = io) {
  const espacio_id = String(payload.espacio_id || 'cowork').slice(0, 32);
  const personas = Math.max(0, Math.min(200, Number(payload.personas) || 0));
  const manos_ignoradas = Math.max(0, Math.min(200, Number(payload.manos_ignoradas) || 0));
  const objetos_ignorados = Math.max(0, Math.min(200, Number(payload.objetos_ignorados) || 0));
  const clases_ignoradas = Array.isArray(payload.clases_ignoradas)
    ? payload.clases_ignoradas.slice(0, 6).map((c) => String(c).slice(0, 28))
    : [];
  const modo_privacidad = String(payload.modo_privacidad || 'video_recuadros').slice(0, 32);
  const espacio_nombre = String(payload.espacio_nombre || espacio_id).slice(0, 48);
  const fuente = String(payload.fuente || 'web_movil').slice(0, 32);
  const resolucion = String(payload.resolucion || '').slice(0, 24);
  const fps = Math.max(0, Math.min(60, Number(payload.fps) || 0));
  const ahora = Date.now();

  // Si esta cámara cambió de espacio, limpiar el espacio anterior que pertenecía al mismo owner
  for (const [prevEspId, info] of camarasEnVivoMap.entries()) {
    if (info.owner_id === ownerId && prevEspId !== espacio_id) {
      camarasEnVivoMap.delete(prevEspId);
      io.emit('camara_desconectada', { espacio_id: prevEspId, serverTime: ahora });
    }
  }

  const meta = {
    espacio_id,
    espacio_nombre,
    personas,
    manos_ignoradas,
    objetos_ignorados,
    clases_ignoradas,
    modo_privacidad,
    fuente,
    resolucion,
    fps,
    ultimo_ts: ahora,
    owner_id: ownerId
  };

  camarasEnVivoMap.set(espacio_id, meta);

  // Reenviar en tiempo real hacia Panel Admin (efímero en RAM, preferentemente binario HD)
  const validBin =
    Buffer.isBuffer(frameBin) && frameBin.length >= 2 && frameBin[0] === 0xff && frameBin[1] === 0xd8
      ? frameBin
      : null;
  const validB64 =
    !validBin && typeof frameBase64 === 'string' && frameBase64.startsWith('data:image/jpeg')
      ? frameBase64
      : null;

  emitter.emit('camara_stream_update', {
    ...meta,
    frameBin: validBin,
    frame: validB64
  });
}

function limpiarCamarasPorOwner(ownerId, soloEspacioId = null) {
  for (const [espId, info] of camarasEnVivoMap.entries()) {
    if (info.owner_id === ownerId && (!soloEspacioId || espId === soloEspacioId)) {
      camarasEnVivoMap.delete(espId);
      io.emit('camara_desconectada', { espacio_id: espId, serverTime: Date.now() });
    }
  }
}

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Montar API REST
app.use('/api', createApiRouter(io, getCamarasEnVivo));

// Servir archivos estáticos desde public/ sin caché obsoleto en móviles/iPad WKWebView
app.use(
  express.static(PUBLIC_DIR, {
    etag: true,
    maxAge: 0,
    setHeaders: (res, filePath) => {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }
  })
);

function sendFreshHtml(res, filename) {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(PUBLIC_DIR, filename));
}

// Rutas de páginas multipágina (MPA)
app.get('/', (req, res) => sendFreshHtml(res, 'index.html'));
app.get('/catalogo', (req, res) => sendFreshHtml(res, 'catalogo.html'));
app.get('/totem', (req, res) => sendFreshHtml(res, 'totem.html'));
app.get('/admin', (req, res) => sendFreshHtml(res, 'admin.html'));
app.get('/camara', (req, res) => sendFreshHtml(res, 'camara.html'));
app.get('/poster', (req, res) => sendFreshHtml(res, 'poster.html'));

// Socket.IO: sincronización de reloj, eventos en tiempo real y streaming efímero de Cámara IA
io.on('connection', (socket) => {
  socket.emit('server_sync', {
    serverTime: Date.now(),
    demoMode: getDemoMode(),
    engine: getEngineInfo(),
    camarasEnVivo: getCamarasEnVivo()
  });

  socket.on('ping_clock', (cb) => {
    if (typeof cb === 'function') {
      cb({ serverTime: Date.now(), demoMode: getDemoMode() });
    }
  });

  // Recepción efímera de frame + conteo desde respaldo Cámara IA móvil web (Cero almacenamiento en BD)
  socket.on('camara_stream', (payload = {}) => {
    const rawBin = payload.frameBin
      ? Buffer.isBuffer(payload.frameBin)
        ? payload.frameBin
        : Buffer.from(payload.frameBin)
      : null;
    sanitizarYTransmitirCamara(`sio:${socket.id}`, payload, rawBin, payload.frame || null, socket.broadcast);
  });

  socket.on('camara_detener', (payload = {}) => {
    const espId = String(payload.espacio_id || '');
    limpiarCamarasPorOwner(`sio:${socket.id}`, espId || null);
  });

  socket.on('disconnect', () => {
    limpiarCamarasPorOwner(`sio:${socket.id}`);
  });
});

// WebSocket binario nativo de alta velocidad para la App iOS (ProviTechCam · Xcode / Apple Vision)
// Protocolo binario: [4 bytes UInt32BE longitud JSON][UTF-8 JSON telemetría][bytes JPEG HD puros]
const wssCamara = new WebSocketServer({
  noServer: true,
  maxPayload: 4 * 1024 * 1024 // 4 MB máx por frame HD
});

let wsCamSeq = 0;

server.on('upgrade', (request, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    return;
  }
  if (pathname === '/ws/camara') {
    wssCamara.handleUpgrade(request, socket, head, (ws) => {
      wssCamara.emit('connection', ws, request);
    });
  }
});

wssCamara.on('connection', (ws) => {
  const ownerId = `ios:${++wsCamSeq}:${Date.now()}`;
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  // Confirmación inmediata a la app iOS
  try {
    ws.send(JSON.stringify({ type: 'welcome', ownerId, serverTime: Date.now() }));
  } catch {
    // ignore
  }

  ws.on('message', (data, isBinary) => {
    ws.isAlive = true;
    try {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
        if (buf.length < 8) return;
        const headerLen = buf.readUInt32BE(0);
        if (headerLen <= 0 || headerLen > 65536 || 4 + headerLen > buf.length) return;
        const metaStr = buf.subarray(4, 4 + headerLen).toString('utf8');
        const meta = JSON.parse(metaStr);
        const jpegBuf = buf.subarray(4 + headerLen);
        sanitizarYTransmitirCamara(ownerId, { ...meta, fuente: meta.fuente || 'ios_nativa' }, jpegBuf, null, io);
      } else {
        const msg = JSON.parse(data.toString('utf8'));
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
        } else if (msg.type === 'stop') {
          limpiarCamarasPorOwner(ownerId, msg.espacio_id ? String(msg.espacio_id) : null);
        } else if (msg.type === 'frame') {
          const b64 = typeof msg.frame === 'string' ? msg.frame : null;
          sanitizarYTransmitirCamara(ownerId, { ...msg, fuente: msg.fuente || 'ios_nativa' }, null, b64, io);
        }
      }
    } catch {
      // Descartar frame malformado sin cortar la conexión
    }
  });

  ws.on('close', () => {
    limpiarCamarasPorOwner(ownerId);
  });

  ws.on('error', () => {
    limpiarCamarasPorOwner(ownerId);
  });
});

// Latido cada 20s para evitar cortes del proxy en Render
setInterval(() => {
  wssCamara.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      // ignore
    }
  });
}, 20000).unref();

function getLocalIPv4() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

async function bootstrap() {
  await connectDB();
  await seedDatabase({ forceReset: false });
  startToleranceWorker(io);

  server.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIPv4();
    console.log('\n====================================================================');
    console.log('🏛️  PROVITECH SOLUTIONS | HUB PROVIDENCIA — SERVIDOR ACTIVO');
    console.log('====================================================================');
    console.log(`🌐 Portal Usuario (Móvil/Web): http://localhost:${PORT}/`);
    console.log(`📱 Tótem iPad (Local):         http://localhost:${PORT}/totem`);
    console.log(`📶 Tótem iPad (Red Wi-Fi):     http://${ip}:${PORT}/totem`);
    console.log(`🎥 Cámara IA Aforo (iPhone):   http://localhost:${PORT}/camara`);
    console.log(`📊 Panel Admin Municipal:      http://localhost:${PORT}/admin (PIN: ${process.env.ADMIN_PIN || '2026'})`);
    console.log('====================================================================\n');
  });
}

bootstrap().catch((err) => {
  console.error('❌ Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
