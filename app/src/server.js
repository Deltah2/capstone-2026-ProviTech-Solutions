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
  maxHttpBufferSize: 2e6 // 2 MB para frames JPEG livianos de cámara IA en memoria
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

  // Recepción efímera de frame + conteo desde Cámara IA móvil (Cero almacenamiento en BD)
  socket.on('camara_stream', (payload = {}) => {
    const espacio_id = String(payload.espacio_id || 'cowork').slice(0, 32);
    const personas = Math.max(0, Math.min(200, Number(payload.personas) || 0));
    const objetos_ignorados = Math.max(0, Math.min(200, Number(payload.objetos_ignorados) || 0));
    const clases_ignoradas = Array.isArray(payload.clases_ignoradas)
      ? payload.clases_ignoradas.slice(0, 5).map((c) => String(c).slice(0, 24))
      : [];
    const modo_privacidad = String(payload.modo_privacidad || 'video_recuadros');
    const espacio_nombre = String(payload.espacio_nombre || espacio_id).slice(0, 48);
    const fps = Math.max(0, Math.min(60, Number(payload.fps) || 0));
    const ahora = Date.now();

    const meta = {
      espacio_id,
      espacio_nombre,
      personas,
      objetos_ignorados,
      clases_ignoradas,
      modo_privacidad,
      fps,
      ultimo_ts: ahora,
      socket_id: socket.id
    };

    camarasEnVivoMap.set(espacio_id, meta);

    // Reenviar en tiempo real hacia Panel Admin (efímero en memoria)
    socket.broadcast.emit('camara_stream_update', {
      ...meta,
      frame: typeof payload.frame === 'string' && payload.frame.startsWith('data:image/jpeg') ? payload.frame : null
    });
  });

  socket.on('camara_detener', (payload = {}) => {
    const espId = String(payload.espacio_id || '');
    if (espId && camarasEnVivoMap.get(espId)?.socket_id === socket.id) {
      camarasEnVivoMap.delete(espId);
      io.emit('camara_desconectada', { espacio_id: espId, serverTime: Date.now() });
    }
  });

  socket.on('disconnect', () => {
    for (const [espId, info] of camarasEnVivoMap.entries()) {
      if (info.socket_id === socket.id) {
        camarasEnVivoMap.delete(espId);
        io.emit('camara_desconectada', { espacio_id: espId, serverTime: Date.now() });
      }
    }
  });
});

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
