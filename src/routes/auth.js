const express = require('express');
const router = express.Router();
const { query, queryOne } = require('../config/db');
const { validateInitData } = require('../services/telegram');
const { signUserToken } = require('../middleware/userAuth');
const { randomRefCode, clientIp, isValidEmail } = require('../utils/helpers');
const { getSetting } = require('../config/settings');
const fraud = require('../services/fraud');

/**
 * POST /api/auth/telegram
 * Body: { initData, fingerprint?, ref? }
 * Validates Telegram WebApp initData, creates the user on first launch,
 * returns a session JWT + profile.
 */
router.post('/telegram', async (req, res, next) => {
  try {
    const { initData, fingerprint, ref } = req.body || {};
    const ip = clientIp(req);

    let tgUser = null;
    let startParam = null;

    if (process.env.DEV_MODE === '1' && !initData) {
      // Local testing without Telegram
      tgUser = { id: 1000001, username: 'dev_user', first_name: 'Dev' };
    } else {
      const validated = validateInitData(initData);
      if (!validated) return res.status(401).json({ error: 'Invalid Telegram session. Open this app from Telegram.' });
      tgUser = validated.user;
      startParam = validated.startParam;
    }

    // Anti-fraud gate on login
    if (await fraud.isVpnOrProxy(ip)) {
      await fraud.logFraud(null, tgUser.id, ip, 'vpn_proxy_blocked', 'Login blocked');
      return res.status(403).json({ error: 'VPN/Proxy detected. Please disable it to use this app.' });
    }

    let user = await queryOne('SELECT * FROM users WHERE telegram_id = ?', [tgUser.id]);

    if (!user) {
      if (await fraud.ipAccountLimitExceeded(ip, 0)) {
        await fraud.logFraud(null, tgUser.id, ip, 'ip_account_limit', 'Registration blocked');
        return res.status(403).json({ error: 'Too many accounts from your network.' });
      }

      // Resolve referrer from start_param or explicit ref code
      let referredBy = null;
      const refCode = (startParam || ref || '').trim();
      if (refCode) {
        const referrer = await queryOne('SELECT id FROM users WHERE referral_code = ?', [refCode]);
        if (referrer) referredBy = referrer.id;
      }

      let code = randomRefCode();
      while (await queryOne('SELECT id FROM users WHERE referral_code = ?', [code])) code = randomRefCode();

      const currency = await getSetting('currency', 'LTC');
      const result = await query(
        `INSERT INTO users (telegram_id, username, first_name, referral_code, referred_by, currency, last_ip, fingerprint, last_active, daily_reset_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW(), CURDATE())`,
        [tgUser.id, tgUser.username || null, tgUser.first_name || null, code, referredBy, currency, ip, fingerprint || null]
      );
      user = await queryOne('SELECT * FROM users WHERE id = ?', [result.insertId]);
      await query('INSERT INTO activity_logs (user_id, action, detail, ip) VALUES (?, "register", ?, ?)',
        [user.id, referredBy ? `ref by #${referredBy}` : null, ip]);
    } else {
      // Keep Telegram profile + fingerprint fresh
      await query(
        'UPDATE users SET username = ?, first_name = ?, fingerprint = COALESCE(?, fingerprint), last_ip = ?, last_active = NOW() WHERE id = ?',
        [tgUser.username || null, tgUser.first_name || null, fingerprint || null, ip, user.id]
      );
      if (fingerprint && await fraud.duplicateFingerprint(fingerprint, user.id)) {
        await fraud.logFraud(user.id, tgUser.id, ip, 'duplicate_fingerprint', fingerprint);
      }
    }

    if (user.is_banned) {
      return res.status(403).json({ error: 'Account banned', reason: user.ban_reason || '' });
    }

    const token = signUserToken(user.id);
    res.json({
      token,
      needsEmail: !user.faucetpay_email,
      user: publicProfile(user),
      settings: await publicSettings()
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/email  (called with the auth token from /telegram)
 * Body: { email } - first-launch FaucetPay email capture / change.
 */
const { userAuth } = require('../middleware/userAuth');
router.post('/email', userAuth, async (req, res, next) => {
  try {
    const email = String((req.body || {}).email || '').trim().toLowerCase();
    if (!isValidEmail(email)) return res.status(400).json({ error: 'Invalid email format' });

    if (await fraud.emailInUse(email, req.user.id)) {
      await fraud.logFraud(req.user.id, req.user.telegram_id, req.clientIp, 'duplicate_email', email);
      return res.status(409).json({ error: 'This FaucetPay email is already used by another account.' });
    }

    await query('UPDATE users SET faucetpay_email = ? WHERE id = ?', [email, req.user.id]);
    await query('INSERT INTO activity_logs (user_id, action, detail, ip) VALUES (?, "set_email", ?, ?)',
      [req.user.id, email, req.clientIp]);
    res.json({ ok: true, email });
  } catch (err) {
    next(err);
  }
});

function publicProfile(u) {
  return {
    id: u.id,
    telegramId: u.telegram_id,
    username: u.username,
    firstName: u.first_name,
    faucetpayEmail: u.faucetpay_email,
    balance: Number(u.balance),
    totalEarned: Number(u.total_earned),
    totalWithdrawn: Number(u.total_withdrawn),
    totalClaims: u.total_claims,
    ptcCompleted: u.ptc_completed,
    shortlinksCompleted: u.shortlinks_completed,
    offerwallEarned: Number(u.offerwall_earned),
    referralEarned: Number(u.referral_earned),
    earnedToday: Number(u.earned_today),
    referralCode: u.referral_code,
    currency: u.currency,
    language: u.language,
    bonusStreak: u.bonus_streak,
    createdAt: u.created_at
  };
}

async function publicSettings() {
  const { getSetting, getNumber } = require('../config/settings');
  return {
    siteName: await getSetting('site_name', 'TG Faucet'),
    announcement: await getSetting('announcement', ''),
    currency: await getSetting('currency', 'LTC'),
    faucetReward: await getNumber('faucet_reward', 0),
    faucetIntervalMinutes: await getNumber('faucet_interval_minutes', 30),
    faucetDailyLimit: await getNumber('faucet_daily_limit', 20),
    referralCommissionPct: await getNumber('referral_commission_pct', 10),
    wheelEnabled: (await getSetting('wheel_enabled', '1')) === '1',
    wheelSpinsPerDay: await getNumber('wheel_spins_per_day', 3),
    turnstileSiteKey: await getSetting('turnstile_site_key', ''),
    botUsername: process.env.BOT_USERNAME || ''
  };
}

module.exports = { router, publicProfile };
