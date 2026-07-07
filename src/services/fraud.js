// Anti-fraud: VPN/proxy detection, duplicate detection, IP monitoring
const { query, queryOne } = require('../config/db');
const { getSetting, getNumber } = require('../config/settings');

const ipCache = new Map(); // ip -> { result, at }
const IP_CACHE_TTL = 6 * 60 * 60 * 1000;

async function logFraud(userId, telegramId, ip, reason, detail = '') {
  await query(
    'INSERT INTO fraud_logs (user_id, telegram_id, ip, reason, detail) VALUES (?, ?, ?, ?, ?)',
    [userId || null, telegramId || null, ip || null, reason, typeof detail === 'string' ? detail : JSON.stringify(detail)]
  );
}

// VPN/proxy check via proxycheck.io (free tier works without a key, key raises limits)
async function isVpnOrProxy(ip) {
  const blockVpn = await getSetting('block_vpn', '0');
  if (blockVpn !== '1' || !ip || ip === '127.0.0.1' || ip === '::1') return false;

  const cached = ipCache.get(ip);
  if (cached && Date.now() - cached.at < IP_CACHE_TTL) return cached.result;

  try {
    const key = await getSetting('proxycheck_api_key', '');
    const url = `https://proxycheck.io/v2/${encodeURIComponent(ip)}?vpn=1&risk=1${key ? `&key=${key}` : ''}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const data = await res.json();
    const info = data[ip];
    const bad = !!info && (info.proxy === 'yes' || info.vpn === 'yes' || Number(info.risk || 0) >= 75);
    ipCache.set(ip, { result: bad, at: Date.now() });
    return bad;
  } catch {
    return false; // fail open - do not block users on detector outage
  }
}

// Too many accounts sharing one IP?
async function ipAccountLimitExceeded(ip, excludeUserId) {
  if (!ip) return false;
  const max = await getNumber('max_accounts_per_ip', 3);
  if (max <= 0) return false;
  const row = await queryOne(
    'SELECT COUNT(*) AS c FROM users WHERE last_ip = ? AND id != ? AND is_banned = 0',
    [ip, excludeUserId || 0]
  );
  return row.c >= max;
}

async function duplicateFingerprint(fingerprint, excludeUserId) {
  if (!fingerprint) return false;
  const row = await queryOne(
    'SELECT COUNT(*) AS c FROM users WHERE fingerprint = ? AND id != ? AND is_banned = 0',
    [fingerprint, excludeUserId || 0]
  );
  return row.c >= 2;
}

async function emailInUse(email, excludeUserId) {
  const row = await queryOne(
    'SELECT id FROM users WHERE faucetpay_email = ? AND id != ?',
    [email, excludeUserId || 0]
  );
  return !!row;
}

// Cloudflare Turnstile verification (used when keys are configured)
async function verifyTurnstile(token, ip) {
  const secret = await getSetting('turnstile_secret', '');
  if (!secret) return true; // not configured -> skip
  if (!token) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip || '' })
    });
    const data = await res.json();
    return !!data.success;
  } catch {
    return false;
  }
}

// Has the user hit the configured daily earning cap?
async function dailyLimitReached(user, addAmount = 0) {
  const limit = await getNumber('daily_earn_limit', 0);
  if (limit <= 0) return false;
  return Number(user.earned_today) + Number(addAmount) > limit;
}

module.exports = {
  logFraud, isVpnOrProxy, ipAccountLimitExceeded,
  duplicateFingerprint, emailInUse, verifyTurnstile, dailyLimitReached
};
