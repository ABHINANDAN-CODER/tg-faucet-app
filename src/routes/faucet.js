const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { query } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { getNumber, getSetting } = require('../config/settings');
const { creditUser } = require('../services/payments');
const fraud = require('../services/fraud');

// In-memory anti-bot math challenges (fallback when Turnstile is not configured)
const challenges = new Map(); // id -> { answer, userId, issuedAt }
const CHALLENGE_TTL = 5 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [id, c] of challenges) {
    if (now - c.issuedAt > CHALLENGE_TTL) challenges.delete(id);
  }
}, 60 * 1000);

// GET /api/faucet/status
router.get('/status', userAuth, async (req, res, next) => {
  try {
    const interval = await getNumber('faucet_interval_minutes', 30);
    const dailyLimit = await getNumber('faucet_daily_limit', 20);
    const reward = await getNumber('faucet_reward', 0);

    let nextClaimIn = 0;
    if (req.user.last_faucet_claim) {
      const elapsed = (Date.now() - new Date(req.user.last_faucet_claim).getTime()) / 1000;
      nextClaimIn = Math.max(0, Math.ceil(interval * 60 - elapsed));
    }

    res.json({
      reward,
      intervalMinutes: interval,
      dailyLimit,
      claimsToday: req.user.faucet_claims_today,
      nextClaimIn,
      canClaim: nextClaimIn === 0 && req.user.faucet_claims_today < dailyLimit
    });
  } catch (err) { next(err); }
});

// GET /api/faucet/challenge - anti-bot math question
router.get('/challenge', userAuth, (req, res) => {
  const a = crypto.randomInt(1, 20);
  const b = crypto.randomInt(1, 20);
  const id = crypto.randomBytes(16).toString('hex');
  challenges.set(id, { answer: a + b, userId: req.user.id, issuedAt: Date.now() });
  res.json({ id, question: `${a} + ${b} = ?` });
});

// POST /api/faucet/claim  { challengeId, answer, turnstileToken }
router.post('/claim', userAuth, async (req, res, next) => {
  try {
    const { challengeId, answer, turnstileToken } = req.body || {};
    const user = req.user;

    if (!user.faucetpay_email) return res.status(400).json({ error: 'Set your FaucetPay email first' });

    // Anti-bot: Turnstile if configured, otherwise math challenge
    const turnstileSecret = await getSetting('turnstile_secret', '');
    if (turnstileSecret) {
      if (!(await fraud.verifyTurnstile(turnstileToken, req.clientIp))) {
        return res.status(400).json({ error: 'Captcha verification failed' });
      }
    } else {
      const ch = challenges.get(challengeId);
      if (!ch || ch.userId !== user.id) return res.status(400).json({ error: 'Invalid challenge. Try again.' });
      challenges.delete(challengeId);
      if (Date.now() - ch.issuedAt < 2000) {
        await fraud.logFraud(user.id, user.telegram_id, req.clientIp, 'bot_speed', 'Challenge answered too fast');
        return res.status(400).json({ error: 'Too fast. Try again.' });
      }
      if (Number(answer) !== ch.answer) return res.status(400).json({ error: 'Wrong answer. Try again.' });
    }

    const interval = await getNumber('faucet_interval_minutes', 30);
    const dailyLimit = await getNumber('faucet_daily_limit', 20);
    const reward = await getNumber('faucet_reward', 0);

    if (user.faucet_claims_today >= dailyLimit) {
      return res.status(429).json({ error: 'Daily claim limit reached. Come back tomorrow!' });
    }
    if (user.last_faucet_claim) {
      const elapsed = (Date.now() - new Date(user.last_faucet_claim).getTime()) / 1000;
      if (elapsed < interval * 60) {
        return res.status(429).json({ error: 'Faucet not ready yet', nextClaimIn: Math.ceil(interval * 60 - elapsed) });
      }
    }
    if (await fraud.dailyLimitReached(user, reward)) {
      return res.status(429).json({ error: 'Daily earning limit reached' });
    }
    if (await fraud.isVpnOrProxy(req.clientIp)) {
      await fraud.logFraud(user.id, user.telegram_id, req.clientIp, 'vpn_proxy_blocked', 'Faucet claim');
      return res.status(403).json({ error: 'VPN/Proxy detected' });
    }

    await query(
      'UPDATE users SET last_faucet_claim = NOW(), faucet_claims_today = faucet_claims_today + 1 WHERE id = ?',
      [user.id]
    );
    const credited = await creditUser(user.id, 'faucet', reward, { reference: 'faucet_claim' });
    await query('INSERT INTO activity_logs (user_id, action, detail, ip) VALUES (?, "faucet_claim", ?, ?)',
      [user.id, String(reward), req.clientIp]);

    res.json({
      ok: true,
      reward: credited ? credited.amount : reward,
      currency: user.currency,
      nextClaimIn: interval * 60,
      claimsToday: user.faucet_claims_today + 1
    });
  } catch (err) { next(err); }
});

module.exports = router;
