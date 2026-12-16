const express = require('express');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const app = express();
const PORT = process.env.PORT || 3000;
const DEFAULT_MASTER_PASSWORD = process.env.MASTER_PASSWORD || 'bombero1234';

const publicIndex = path.join(__dirname, 'public', 'index.html');
const rootFallbackHtml = path.join(__dirname, 'CRM EL MUNDO DEL BOMBERO - copia.html');
const entryHtmlPath = fs.existsSync(publicIndex) ? publicIndex : rootFallbackHtml;

app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  etag: false,
  lastModified: false,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// Conexión a PostgreSQL (Railway provee DATABASE_URL automáticamente al vincular Postgres)
const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);
const pool = hasDatabaseUrl
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSLMODE === 'disable'
        ? false
        : { rejectUnauthorized: false }
    })
  : null;

// Respaldo en memoria por si se prueba localmente sin DATABASE_URL
const memoryState = {};
let memoryMasterPassword = DEFAULT_MASTER_PASSWORD;

async function initDatabase() {
  if (!pool) {
    console.warn('⚠️  DATABASE_URL no definida. Ejecutando en modo memoria temporal (sin persistencia Postgres).');
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS crm_state (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS crm_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pool.query(
    `INSERT INTO crm_settings (key, value)
     VALUES ('master_password', $1)
     ON CONFLICT (key) DO NOTHING;`,
    [DEFAULT_MASTER_PASSWORD]
  );

  console.log('✅ PostgreSQL conectado y tablas inicializadas.');
}

app.get('/health', async (_req, res) => {
  try {
    if (pool) {
      await pool.query('SELECT 1');
    }
    res.json({ ok: true, postgres: Boolean(pool) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Obtener todo el estado guardado para sincronizar el navegador al iniciar
app.get('/api/state', async (_req, res) => {
  try {
    if (!pool) {
      return res.json({ ok: true, data: memoryState });
    }
    const { rows } = await pool.query('SELECT key, value FROM crm_state');
    const data = {};
    for (const row of rows) {
      data[row.key] = row.value;
    }
    res.json({ ok: true, data });
  } catch (err) {
    console.error('Error en GET /api/state:', err);
    res.status(500).json({ ok: false, error: 'Error al leer la base de datos.' });
  }
});

// Guardar cambios parciales o completos en PostgreSQL
app.post('/api/state', async (req, res) => {
  try {
    const incoming = req.body && req.body.data;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return res.status(400).json({ ok: false, error: 'Payload inválido.' });
    }

    const entries = Object.entries(incoming).filter(([, val]) => val !== undefined);

    if (!pool) {
      for (const [k, v] of entries) {
        memoryState[k] = v;
      }
      return res.json({ ok: true });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const [k, v] of entries) {
        await client.query(
          `INSERT INTO crm_state (key, value, updated_at)
           VALUES ($1, $2::jsonb, NOW())
           ON CONFLICT (key) DO UPDATE
           SET value = EXCLUDED.value, updated_at = NOW();`,
          [k, JSON.stringify(v)]
        );
      }
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/state:', err);
    res.status(500).json({ ok: false, error: 'Error al guardar en la base de datos.' });
  }
});

// Verificar Contraseña Maestra (prioridad: variable MASTER_PASSWORD en Railway -> Postgres)
app.post('/api/verify-master-password', async (req, res) => {
  try {
    const candidate = String((req.body && req.body.masterPassword) || '');
    if (!candidate) {
      return res.json({ ok: true, valid: false });
    }

    if (process.env.MASTER_PASSWORD) {
      return res.json({ ok: true, valid: candidate === process.env.MASTER_PASSWORD });
    }

    if (!pool) {
      return res.json({ ok: true, valid: candidate === memoryMasterPassword });
    }

    const { rows } = await pool.query(
      "SELECT value FROM crm_settings WHERE key = 'master_password' LIMIT 1"
    );
    const current = rows[0] ? rows[0].value : DEFAULT_MASTER_PASSWORD;
    res.json({ ok: true, valid: candidate === current });
  } catch (err) {
    console.error('Error en POST /api/verify-master-password:', err);
    res.status(500).json({ ok: false, error: 'Error al verificar la Contraseña Maestra.' });
  }
});

// Actualizar Contraseña Maestra en PostgreSQL
app.post('/api/change-master-password', async (req, res) => {
  try {
    if (process.env.MASTER_PASSWORD) {
      return res.status(400).json({
        ok: false,
        error: 'La Contraseña Maestra está fijada por la variable MASTER_PASSWORD en Railway. Cambiala desde el panel Variables de Railway.'
      });
    }

    const currentPwd = String((req.body && req.body.currentMasterPassword) || '');
    const newPwd = String((req.body && req.body.newMasterPassword) || '').trim();

    if (!newPwd || newPwd.length < 4) {
      return res.status(400).json({ ok: false, error: 'La nueva Contraseña Maestra debe tener al menos 4 caracteres.' });
    }

    if (!pool) {
      if (currentPwd !== memoryMasterPassword) {
        return res.status(401).json({ ok: false, error: '🚫 La Contraseña Maestra actual es incorrecta.' });
      }
      memoryMasterPassword = newPwd;
      return res.json({ ok: true });
    }

    const { rows } = await pool.query(
      "SELECT value FROM crm_settings WHERE key = 'master_password' LIMIT 1"
    );
    const stored = rows[0] ? rows[0].value : DEFAULT_MASTER_PASSWORD;
    if (currentPwd !== stored) {
      return res.status(401).json({ ok: false, error: '🚫 La Contraseña Maestra actual es incorrecta.' });
    }

    await pool.query(
      `INSERT INTO crm_settings (key, value, updated_at)
       VALUES ('master_password', $1, NOW())
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = NOW();`,
      [newPwd]
    );

    res.json({ ok: true });
  } catch (err) {
    console.error('Error en POST /api/change-master-password:', err);
    res.status(500).json({ ok: false, error: 'Error al actualizar la Contraseña Maestra.' });
  }
});

// Evitar fallback HTML si falta algún archivo estático de /op
app.use('/op', (_req, res) => {
  res.status(404).send('Falta subir la carpeta /public/op al repositorio.');
});

// Cualquier otra ruta devuelve el frontend principal sin caché
app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(fs.existsSync(publicIndex) ? publicIndex : rootFallbackHtml);
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`🔥 elmundodelbombero CRM escuchando en puerto ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ No se pudo inicializar PostgreSQL:', err);
    process.exit(1);
  });
