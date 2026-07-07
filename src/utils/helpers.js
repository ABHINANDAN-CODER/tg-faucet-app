const crypto = require('crypto');

function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomRefCode(len = 8) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}

function isValidEmail(email) {
  return typeof email === 'string' &&
    email.length <= 191 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket.remoteAddress || '';
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// Coin units -> satoshi (FaucetPay send API expects integer satoshi)
function toSatoshi(amount) {
  return Math.round(Number(amount) * 1e8);
}

function round8(n) {
  return Math.round(Number(n) * 1e8) / 1e8;
}

// Reset per-day counters if the stored date is stale. Mutates + persists.
async function ensureDailyReset(db, user) {
  const today = todayStr();
  if (user.daily_reset_date && String(user.daily_reset_date).slice(0, 10) === today) return user;
  await db.query(
    'UPDATE users SET faucet_claims_today = 0, shortlinks_today = 0, earned_today = 0, spins_today = 0, daily_reset_date = ? WHERE id = ?',
    [today, user.id]
  );
  user.faucet_claims_today = 0;
  user.shortlinks_today = 0;
  user.earned_today = 0;
  user.spins_today = 0;
  user.daily_reset_date = today;
  return user;
}

module.exports = { randomToken, randomRefCode, isValidEmail, clientIp, todayStr, toSatoshi, round8, ensureDailyReset };
