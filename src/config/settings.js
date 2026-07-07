// Settings cached in memory, backed by the `settings` table.
const { query } = require('./db');

let cache = {};
let loadedAt = 0;
const TTL_MS = 30 * 1000;

async function loadSettings(force = false) {
  if (!force && Date.now() - loadedAt < TTL_MS) return cache;
  const rows = await query('SELECT `key`, `value` FROM settings');
  const next = {};
  for (const row of rows) next[row.key] = row.value;
  cache = next;
  loadedAt = Date.now();
  return cache;
}

async function getSetting(key, fallback = '') {
  const all = await loadSettings();
  return all[key] !== undefined && all[key] !== null ? all[key] : fallback;
}

async function getNumber(key, fallback = 0) {
  const v = await getSetting(key, String(fallback));
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function getJSON(key, fallback = null) {
  const v = await getSetting(key, '');
  if (!v) return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
}

async function setSetting(key, value) {
  await query(
    'INSERT INTO settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
    [key, String(value)]
  );
  cache[key] = String(value);
}

module.exports = { loadSettings, getSetting, getNumber, getJSON, setSetting };
