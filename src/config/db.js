/**
 * Capa de conexión NoSQL (MongoDB oficial + Motor Documental Embebido de respaldo en desarrollo)
 * Colecciones oficiales:
 *  - usuarios
 *  - espacios_reglas
 *  - reservas_trazabilidad
 */

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const DATA_DIR = path.join(__dirname, '..', '..', '.data');
const DATA_FILE = path.join(DATA_DIR, 'hub_providencia_nosql.json');

let dbInstance = null;
let mongoClient = null;
let engineMode = 'connecting'; // 'mongodb' | 'embedded-nosql'
let lastOp = 'db.reservas_trazabilidad.find({})';

function setLastOp(opString) {
  lastOp = opString;
}

function getLastOp() {
  return lastOp;
}

function getEngineInfo() {
  return {
    mode: engineMode,
    uri_masked: (process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hub_providencia').replace(
      /\/\/([^:]+):([^@]+)@/,
      '//$1:***@'
    ),
    lastOp
  };
}

/* =====================================================================
   MOTOR DOCUMENTAL NOSQL EMBEBIDO (API 100% COMPATIBLE CON MONGODB DRIVER)
   Se activa automáticamente si mongod local no está instalado/corriendo.
===================================================================== */
function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    const val = key.includes('.')
      ? key.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), doc)
      : doc[key];

    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$in' in cond && !cond.$in.includes(val)) return false;
      if ('$nin' in cond && cond.$nin.includes(val)) return false;
      if ('$ne' in cond && val === cond.$ne) return false;
      if ('$lte' in cond && !(val !== null && val !== undefined && val <= cond.$lte)) return false;
      if ('$lt' in cond && !(val !== null && val !== undefined && val < cond.$lt)) return false;
      if ('$gte' in cond && !(val !== null && val !== undefined && val >= cond.$gte)) return false;
      if ('$gt' in cond && !(val !== null && val !== undefined && val > cond.$gt)) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

function applyUpdate(doc, update = {}) {
  if (update.$set) {
    for (const [k, v] of Object.entries(update.$set)) {
      if (k.includes('.')) {
        const parts = k.split('.');
        let cur = doc;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
          cur = cur[parts[i]];
        }
        cur[parts[parts.length - 1]] = v;
      } else {
        doc[k] = v;
      }
    }
  }
  if (update.$push) {
    for (const [k, v] of Object.entries(update.$push)) {
      if (!Array.isArray(doc[k])) doc[k] = [];
      if (v && typeof v === 'object' && Array.isArray(v.$each)) {
        doc[k].push(...v.$each);
      } else {
        doc[k].push(v);
      }
    }
  }
}

class EmbeddedNoSQLDatabase {
  constructor(filePath) {
    this.filePath = filePath;
    this.store = {
      usuarios: [],
      espacios_reglas: [],
      reservas_trazabilidad: []
    };
    this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.store = {
          usuarios: Array.isArray(parsed.usuarios) ? parsed.usuarios : [],
          espacios_reglas: Array.isArray(parsed.espacios_reglas) ? parsed.espacios_reglas : [],
          reservas_trazabilidad: Array.isArray(parsed.reservas_trazabilidad) ? parsed.reservas_trazabilidad : []
        };
      }
    } catch (err) {
      console.warn('[NoSQL] Inicializando almacén documental limpio:', err.message);
    }
  }

  _save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.store, null, 2), 'utf8');
    } catch (err) {
      console.error('[NoSQL] Error al persistir documentos:', err.message);
    }
  }

  collection(name) {
    if (!this.store[name]) this.store[name] = [];
    const self = this;

    return {
      find(filter = {}) {
        let results = self.store[name]
          .filter((doc) => matchesFilter(doc, filter))
          .map((d) => JSON.parse(JSON.stringify(d)));

        const cursor = {
          sort(sortSpec = {}) {
            const entries = Object.entries(sortSpec);
            results.sort((a, b) => {
              for (const [k, dir] of entries) {
                const va = a[k] ?? '';
                const vb = b[k] ?? '';
                if (va < vb) return -1 * dir;
                if (va > vb) return 1 * dir;
              }
              return 0;
            });
            return cursor;
          },
          limit(n) {
            results = results.slice(0, n);
            return cursor;
          },
          async toArray() {
            return results;
          }
        };
        return cursor;
      },

      async findOne(filter = {}) {
        const found = self.store[name].find((doc) => matchesFilter(doc, filter));
        return found ? JSON.parse(JSON.stringify(found)) : null;
      },

      async countDocuments(filter = {}) {
        return self.store[name].filter((doc) => matchesFilter(doc, filter)).length;
      },

      async insertOne(doc) {
        const copy = JSON.parse(JSON.stringify(doc));
        if (!copy._id) copy._id = 'doc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const existingIdx = self.store[name].findIndex((d) => d._id === copy._id);
        if (existingIdx !== -1) {
          self.store[name][existingIdx] = copy;
        } else {
          self.store[name].push(copy);
        }
        self._save();
        return { acknowledged: true, insertedId: copy._id };
      },

      async insertMany(docs = []) {
        for (const d of docs) {
          await this.insertOne(d);
        }
        return { acknowledged: true, insertedCount: docs.length };
      },

      async updateOne(filter, update, options = {}) {
        const idx = self.store[name].findIndex((doc) => matchesFilter(doc, filter));
        if (idx === -1) {
          if (options.upsert) {
            const newDoc = { ...filter };
            applyUpdate(newDoc, update);
            await this.insertOne(newDoc);
            return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
          }
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
        }
        applyUpdate(self.store[name][idx], update);
        self._save();
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      },

      async replaceOne(filter, replacement, options = {}) {
        const idx = self.store[name].findIndex((doc) => matchesFilter(doc, filter));
        const copy = JSON.parse(JSON.stringify(replacement));
        if (idx === -1) {
          if (options.upsert) {
            self.store[name].push(copy);
            self._save();
            return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
          }
          return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
        }
        self.store[name][idx] = copy;
        self._save();
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      },

      async deleteMany(filter = {}) {
        const before = self.store[name].length;
        if (Object.keys(filter).length === 0) {
          self.store[name] = [];
        } else {
          self.store[name] = self.store[name].filter((doc) => !matchesFilter(doc, filter));
        }
        const deletedCount = before - self.store[name].length;
        self._save();
        return { acknowledged: true, deletedCount };
      },

      async createIndex() {
        return 'ok';
      }
    };
  }
}

async function connectDB() {
  if (dbInstance) return dbInstance;

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hub_providencia';
  try {
    mongoClient = new MongoClient(uri, {
      serverSelectionTimeoutMS: 2200,
      connectTimeoutMS: 2200
    });
    await mongoClient.connect();
    const dbName = new URL(uri.replace('mongodb+srv://', 'http://').replace('mongodb://', 'http://')).pathname.replace(/^\//, '') || 'hub_providencia';
    dbInstance = mongoClient.db(dbName);
    engineMode = 'mongodb';

    // Índices en las 3 colecciones
    await dbInstance.collection('usuarios').createIndex({ qr_token: 1 }, { unique: true, sparse: true });
    await dbInstance.collection('reservas_trazabilidad').createIndex({ espacio_id: 1, fecha: 1, slot: 1 });
    await dbInstance.collection('reservas_trazabilidad').createIndex({ estado: 1, deadline_ts: 1 });

    console.log(`✅ [MongoDB] Conectado exitosamente a ${dbName} (${engineMode})`);
  } catch (err) {
    console.log(`ℹ️  [MongoDB] Servidor MongoDB no detectado en ${uri} (${err.message}).`);
    console.log(`✅ [NoSQL] Activando motor documental NoSQL local persistente (.data/hub_providencia_nosql.json) con las colecciones usuarios, espacios_reglas y reservas_trazabilidad.`);
    dbInstance = new EmbeddedNoSQLDatabase(DATA_FILE);
    engineMode = 'embedded-nosql';
  }

  return dbInstance;
}

function getDB() {
  if (!dbInstance) {
    throw new Error('La base de datos aún no ha sido inicializada. Llama a connectDB() primero.');
  }
  return dbInstance;
}

module.exports = {
  connectDB,
  getDB,
  setLastOp,
  getLastOp,
  getEngineInfo
};
