// Profile, dashboard, history, notifications, referrals, leaderboard, ads
const express = require('express');
const router = express.Router();
const { query, queryOne } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { publicProfile } = require('./auth');
const { getNumber } = require('../config/settings');

// GET /api/user/me - full dashboard payload
router.get('/me', userAuth, async (req, res, next) => {
  try {
    const badges = await query(
      `SELECT b.code, b.name, b.description, b.icon, ub.awarded_at
       FROM user_badges ub JOIN badges b ON b.id = ub.badge_id
       WHERE ub.user_id = ? ORDER BY ub.awarded_at DESC`, [req.user.id]);
    const referralCount = await queryOne('SELECT COUNT(*) AS c FROM users WHERE referred_by = ?', [req.user.id]);
    res.json({
      user: publicProfile(req.user),
      badges,
      referralCount: referralCount.c
    });
  } catch (err) { next(err); }
});

// GET /api/user/payments - payment history
router.get('/payments', userAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const rows = await query(
      `SELECT id, amount, currency, status, payout_id, created_at, paid_at
       FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 20 OFFSET ?`,
      [req.user.id, (page - 1) * 20]);
    res.json({ payments: rows });
  } catch (err) { next(err); }
});

// GET /api/user/earnings - earning history
router.get('/earnings', userAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const rows = await query(
      `SELECT id, type, amount, currency, reference, created_at
       FROM earnings WHERE user_id = ? ORDER BY id DESC LIMIT 20 OFFSET ?`,
      [req.user.id, (page - 1) * 20]);
    res.json({ earnings: rows });
  } catch (err) { next(err); }
});

// GET /api/user/notifications
router.get('/notifications', userAuth, async (req, res, next) => {
  try {
    const rows = await query(
      `SELECT id, title, body, is_read, created_at FROM notifications
       WHERE user_id = ? OR user_id IS NULL ORDER BY id DESC LIMIT 30`, [req.user.id]);
    res.json({ notifications: rows });
  } catch (err) { next(err); }
});

// POST /api/user/notifications/read
router.post('/notifications/read', userAuth, async (req, res, next) => {
  try {
    await query('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [req.user.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// POST /api/user/language { language }
router.post('/language', userAuth, async (req, res, next) => {
  try {
    const lang = String((req.body || {}).language || 'en').slice(0, 8);
    await query('UPDATE users SET language = ? WHERE id = ?', [lang, req.user.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// GET /api/user/referrals - stats + leaderboard
router.get('/referrals', userAuth, async (req, res, next) => {
  try {
    const stats = await queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN DATE(created_at) = CURDATE() THEN 1 ELSE 0 END) AS today
       FROM users WHERE referred_by = ?`, [req.user.id]);
    const recent = await query(
      `SELECT first_name, username, created_at FROM users
       WHERE referred_by = ? ORDER BY id DESC LIMIT 10`, [req.user.id]);
    const commissionPct = await getNumber('referral_commission_pct', 10);
    const botUsername = process.env.BOT_USERNAME || '';
    res.json({
      code: req.user.referral_code,
      link: botUsername ? `https://t.me/${botUsername}?startapp=${req.user.referral_code}` : '',
      commissionPct,
      earned: Number(req.user.referral_earned),
      total: stats.total,
      today: stats.today,
      recent: recent.map(r => ({ name: r.first_name || r.username || 'User', joined: r.created_at }))
    });
  } catch (err) { next(err); }
});

// GET /api/user/leaderboard - top earners + top referrers
router.get('/leaderboard', userAuth, async (req, res, next) => {
  try {
    const topEarners = await query(
      `SELECT first_name, username, total_earned FROM users
       WHERE is_banned = 0 ORDER BY total_earned DESC LIMIT 20`);
    const topReferrers = await query(
      `SELECT u.first_name, u.username, COUNT(r.id) AS refs
       FROM users u JOIN users r ON r.referred_by = u.id
       WHERE u.is_banned = 0 GROUP BY u.id ORDER BY refs DESC LIMIT 20`);
    res.json({
      topEarners: topEarners.map((u, i) => ({
        rank: i + 1, name: maskName(u), earned: Number(u.total_earned)
      })),
      topReferrers: topReferrers.map((u, i) => ({
        rank: i + 1, name: maskName(u), referrals: u.refs
      }))
    });
  } catch (err) { next(err); }
});

// GET /api/user/ads?placement=home - active ads for a placement
router.get('/ads', userAuth, async (req, res, next) => {
  try {
    const placement = String(req.query.placement || 'home');
    const ads = await query(
      `SELECT id, type, content, image_url, target_url, reward FROM ads
       WHERE is_active = 1 AND placement = ? ORDER BY RAND() LIMIT 3`, [placement]);
    if (ads.length) {
      await query(`UPDATE ads SET impressions = impressions + 1 WHERE id IN (${ads.map(() => '?').join(',')})`,
        ads.map(a => a.id));
    }
    res.json({ ads });
  } catch (err) { next(err); }
});

// POST /api/user/ads/:id/click
router.post('/ads/:id/click', userAuth, async (req, res, next) => {
  try {
    await query('UPDATE ads SET clicks = clicks + 1 WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// POST /api/user/ads/:id/reward - credit reward-type ads (once per day per ad)
const { creditUser } = require('../services/payments');
router.post('/ads/:id/reward', userAuth, async (req, res, next) => {
  try {
    const ad = await queryOne('SELECT * FROM ads WHERE id = ? AND is_active = 1 AND type = "reward"', [req.params.id]);
    if (!ad || Number(ad.reward) <= 0) return res.status(404).json({ error: 'Ad not found' });
    const already = await queryOne(
      `SELECT id FROM earnings WHERE user_id = ? AND type = 'admin' AND reference = ? AND DATE(created_at) = CURDATE()`,
      [req.user.id, `rewardad#${ad.id}`]);
    if (already) return res.status(429).json({ error: 'Already rewarded today' });
    await creditUser(req.user.id, 'admin', Number(ad.reward), { reference: `rewardad#${ad.id}` });
    res.json({ ok: true, reward: Number(ad.reward) });
  } catch (err) { next(err); }
});

function maskName(u) {
  const name = u.first_name || u.username || 'User';
  return name.length <= 2 ? name + '***' : name.slice(0, 2) + '***';
}

module.exports = router;
