const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const DATA_PATH = process.env.RENDER_DISK_PATH || path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_PATH)) fs.mkdirSync(DATA_PATH, { recursive: true });

const DB_PATH = path.join(DATA_PATH, 'stasya_bank.db');
let db = null;

async function initDatabase() {
  const SQL = await initSqlJs();
  
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log('📂 База данных загружена');
  } else {
    db = new SQL.Database();
    console.log('🆕 Новая база данных');
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL, display_name TEXT DEFAULT '',
      balance INTEGER DEFAULT 0, card_number TEXT UNIQUE, card_cvv TEXT,
      card_expiry TEXT, card_holder TEXT,
      api_key TEXT UNIQUE, api_enabled INTEGER DEFAULT 0,
      is_admin INTEGER DEFAULT 0, is_blocked INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL,
      amount INTEGER NOT NULL, description TEXT DEFAULT '',
      from_user TEXT, to_user TEXT, from_card TEXT, to_card TEXT,
      external_id TEXT, status TEXT DEFAULT 'completed',
      metadata TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS yookassa_payments (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, amount_rub REAL NOT NULL,
      amount_sc INTEGER NOT NULL, status TEXT DEFAULT 'pending',
      payment_id TEXT, confirmation_url TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT DEFAULT '',
      key TEXT UNIQUE NOT NULL, scopes TEXT DEFAULT 'read,pay',
      is_active INTEGER DEFAULT 1, last_used TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run('CREATE INDEX IF NOT EXISTS idx_transactions_user ON transactions(user_id, created_at)');
  db.run('CREATE INDEX IF NOT EXISTS idx_transactions_between ON transactions(from_user, to_user)');
  db.run('CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key)');

  // Админ
  createAdmin();

  saveDatabase();
  return db;
}

function createAdmin() {
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(['arsenii']);
  if (!existing) {
    const id = generateId();
    const hash = bcrypt.hashSync('Arsenii2024!CEO', 10);
    const cardNumber = '2200 ' + crypto.randomBytes(4).toString('hex').toUpperCase().match(/.{1,4}/g).join(' ');
    const cvv = String(Math.floor(Math.random() * 900) + 100);
    const expiry = '12/' + (new Date().getFullYear() + 3);
    
    db.run('INSERT INTO users (id, username, email, password, display_name, balance, card_number, card_cvv, card_expiry, card_holder, is_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, 'arsenii', 'arsenii_vorobev@petalmail.com', hash, 'Arsenii Vorobev', 1000000, cardNumber, cvv, expiry, 'ARSENII VOROBEV', 1]);
    console.log('👑 Админ @arsenii создан (баланс: 1 000 000 SC)');
  }
}

function saveDatabase() {
  if (!db) return;
  const data = db.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

setInterval(() => saveDatabase(), 30000);
process.on('exit', () => saveDatabase());
process.on('SIGTERM', () => { saveDatabase(); process.exit(0); });
process.on('SIGINT', () => { saveDatabase(); process.exit(0); });

function generateId() { return crypto.randomBytes(16).toString('hex'); }
function generateApiKey() { return 'sk_' + crypto.randomBytes(24).toString('hex'); }
function generateCardNumber() {
  const prefix = '2200';
  const body = crypto.randomBytes(5).toString('hex').toUpperCase().match(/.{1,4}/g).join(' ');
  return prefix + ' ' + body;
}

// Обёртки
function prepare(sql) {
  return {
    get: (...params) => {
      try {
        const stmt = db.prepare(sql); stmt.bind(params);
        if (stmt.step()) { const cols = stmt.getColumnNames(); const vals = stmt.get(); const obj = {}; cols.forEach((c,i) => obj[c]=vals[i]); stmt.free(); return obj; }
        stmt.free(); return undefined;
      } catch(e) { console.error('SQL get:', e.message); return undefined; }
    },
    all: (...params) => {
      try {
        const stmt = db.prepare(sql); stmt.bind(params);
        const results = []; const cols = stmt.getColumnNames();
        while (stmt.step()) { const vals = stmt.get(); const obj = {}; cols.forEach((c,i) => obj[c]=vals[i]); results.push(obj); }
        stmt.free(); return results;
      } catch(e) { console.error('SQL all:', e.message); return []; }
    },
    run: (...params) => {
      try { db.run(sql, params); saveDatabase(); return { changes: 1 }; }
      catch(e) { console.error('SQL run:', e.message); return { changes: 0 }; }
    }
  };
}

module.exports = { initDatabase, getDb: () => db, prepare, generateId, generateApiKey, generateCardNumber, saveDatabase, DATA_PATH, DB_PATH };
