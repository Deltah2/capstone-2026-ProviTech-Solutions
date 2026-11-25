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
  pingTimeout: 5000
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Montar API REST
app.use('/api', createApiRouter(io));

// Servir archivos estáticos desde public/
app.use(express.static(PUBLIC_DIR));

// Rutas de páginas multipágina (MPA)
app.get('/', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/catalogo', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'catalogo.html'));
});

app.get('/totem', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'totem.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.get('/poster', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'poster.html'));
});

// Socket.IO: sincronización de reloj del servidor y eventos en tiempo real
io.on('connection', (socket) => {
  socket.emit('server_sync', {
    serverTime: Date.now(),
    demoMode: getDemoMode(),
    engine: getEngineInfo()
  });

  socket.on('ping_clock', (cb) => {
    if (typeof cb === 'function') {
      cb({ serverTime: Date.now(), demoMode: getDemoMode() });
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
    console.log(`🌐 Portal Usuario (Identidad): http://localhost:${PORT}/`);
    console.log(`📅 Catálogo y Agenda:          http://localhost:${PORT}/catalogo`);
    console.log(`📱 Tótem iPad (Local):         http://localhost:${PORT}/totem`);
    console.log(`📶 Tótem iPad (Red Wi-Fi):     http://${ip}:${PORT}/totem`);
    console.log(`📊 Panel Admin Municipal:      http://localhost:${PORT}/admin (PIN: ${process.env.ADMIN_PIN || '2026'})`);
    console.log('====================================================================\n');
  });
}

bootstrap().catch((err) => {
  console.error('❌ Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
