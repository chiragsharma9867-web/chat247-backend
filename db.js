/**
 * Chat24/7 Database Module
 * Uses sql.js (pure JS WebAssembly SQLite) — no native compilation needed.
 */

import initSqlJs from 'sql.js';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, 'chat247.db');

let db;

// ─── Initialize ────────────────────────────────────────────────

export async function initDatabase() {
  const SQL = await initSqlJs();

  // Load existing database file if it exists
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used DATETIME,
      is_active INTEGER DEFAULT 1,
      rate_limit INTEGER DEFAULT 100,
      usage_count INTEGER DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      api_key TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      model TEXT,
      tokens_used INTEGER DEFAULT 0,
      response_time_ms INTEGER DEFAULT 0,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      status TEXT DEFAULT 'success'
    )
  `);

  saveDb();
  console.log('📦 Database initialized (sql.js)');
  return db;
}

function saveDb() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

// ─── API Key Management ────────────────────────────────────────

export function createApiKey(name) {
  const key = `chat247_${uuidv4().replace(/-/g, '')}`;

  db.run(
    `INSERT INTO api_keys (key, name) VALUES (?, ?)`,
    [key, name]
  );
  saveDb();

  return { key, name };
}

export function validateApiKey(key) {
  const stmt = db.prepare(`SELECT * FROM api_keys WHERE key = ? AND is_active = 1`);
  stmt.bind([key]);

  if (stmt.step()) {
    const row = stmt.getAsObject();
    stmt.free();

    // Update last_used and usage_count
    db.run(
      `UPDATE api_keys SET last_used = CURRENT_TIMESTAMP, usage_count = usage_count + 1 WHERE key = ?`,
      [key]
    );
    saveDb();

    return row;
  }

  stmt.free();
  return null;
}

export function listApiKeys() {
  const stmt = db.prepare(`SELECT id, key, name, created_at, last_used, is_active, rate_limit, usage_count FROM api_keys ORDER BY created_at DESC`);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

export function revokeApiKey(keyId) {
  db.run(`UPDATE api_keys SET is_active = 0 WHERE id = ?`, [keyId]);
  saveDb();
}

export function deleteApiKey(keyId) {
  db.run(`DELETE FROM api_keys WHERE id = ?`, [keyId]);
  saveDb();
}

// ─── Usage Logging ─────────────────────────────────────────────

export function logUsage(apiKey, endpoint, model = null, tokensUsed = 0, responseTimeMs = 0, status = 'success') {
  db.run(
    `INSERT INTO usage_logs (api_key, endpoint, model, tokens_used, response_time_ms, status) VALUES (?, ?, ?, ?, ?, ?)`,
    [apiKey, endpoint, model, tokensUsed, responseTimeMs, status]
  );
  saveDb();
}

export function getUsageStats(apiKey = null, days = 30) {
  let whereClause = `timestamp >= datetime('now', '-${days} days')`;
  let params = [];

  if (apiKey) {
    whereClause += ` AND api_key = ?`;
    params.push(apiKey);
  }

  // Total requests
  const totalStmt = db.prepare(`SELECT COUNT(*) as total FROM usage_logs WHERE ${whereClause}`);
  if (params.length) totalStmt.bind(params);
  totalStmt.step();
  const totalRequests = totalStmt.getAsObject().total;
  totalStmt.free();

  // By endpoint
  const endpointStmt = db.prepare(`SELECT endpoint, COUNT(*) as count FROM usage_logs WHERE ${whereClause} GROUP BY endpoint ORDER BY count DESC`);
  if (params.length) endpointStmt.bind(params);
  const byEndpoint = [];
  while (endpointStmt.step()) {
    byEndpoint.push(endpointStmt.getAsObject());
  }
  endpointStmt.free();

  // By model
  const modelStmt = db.prepare(`SELECT model, COUNT(*) as count FROM usage_logs WHERE ${whereClause} AND model IS NOT NULL GROUP BY model ORDER BY count DESC`);
  if (params.length) modelStmt.bind(params);
  const byModel = [];
  while (modelStmt.step()) {
    byModel.push(modelStmt.getAsObject());
  }
  modelStmt.free();

  // By day
  const dailyStmt = db.prepare(`SELECT date(timestamp) as day, COUNT(*) as count FROM usage_logs WHERE ${whereClause} GROUP BY date(timestamp) ORDER BY day`);
  if (params.length) dailyStmt.bind(params);
  const daily = [];
  while (dailyStmt.step()) {
    daily.push(dailyStmt.getAsObject());
  }
  dailyStmt.free();

  // Total tokens
  const tokensStmt = db.prepare(`SELECT COALESCE(SUM(tokens_used), 0) as total FROM usage_logs WHERE ${whereClause}`);
  if (params.length) tokensStmt.bind(params);
  tokensStmt.step();
  const totalTokens = tokensStmt.getAsObject().total;
  tokensStmt.free();

  return {
    totalRequests,
    totalTokens,
    byEndpoint,
    byModel,
    daily,
  };
}

export function getRecentUsage(limit = 50) {
  const stmt = db.prepare(`SELECT * FROM usage_logs ORDER BY timestamp DESC LIMIT ?`);
  stmt.bind([limit]);
  const results = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}
