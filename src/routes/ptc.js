const express = require('express');
const router = express.Router();
const { query, queryOne } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { creditUser } = require('../services/payments');
const { randomToken } = require('../utils/helpers');
const fraud = require('../services/fraud');

// GET /api/ptc - active ads not yet completed by this user today
router.get('/', userAuth, async (req, res, next) => {
  try {
    const ads = await query(
      `SELECT a.id, a.title, a.description, a.url, a.reward, a.duration_seconds
       FROM ptc_ads a
       WHERE a.is_active = 1
         AND (a.max_views = 0 OR a.total_views < a.max_views)
         AND NOT EXISTS (
           SELECT 1 FROM ptc_views v
           WHERE v.user_id = ? AND v.ptc_id = a.id AND v.status = 'completed' AND DATE(v.completed_at) = CURDATE()
         )
       ORDER BY a.reward DESC`,
      [req.user.id]
    );
    res.json({ ads });
  } catch (err) { next(err); }
});

// POST /api/ptc/:id/start -> { token, url, duration }
router.post('/:id/start', userAuth, async (req, res, next) => {
  try {
    const ad = await queryOne('SELECT * FROM ptc_ads WHERE id = ? AND is_active = 1', [req.params.id]);
    if (!ad) return res.status(404).json({ error: 'Ad not found' });
    if (ad.max_views > 0 && ad.total_views >= ad.max_views) {
      return res.status(410).json({ error: 'Ad no longer available' });
    }
    const done = await queryOne(
      `SELECT id FROM ptc_views WHERE user_id = ? AND ptc_id = ? AND status = 'completed' AND DATE(completed_at) = CURDATE()`,
      [req.user.id, ad.id]
    );
    if (done) return res.status(409).json({ error: 'Already completed today' });

    const token = randomToken();
    await query('INSERT INTO ptc_views (user_id, ptc_id, token) VALUES (?, ?, ?)', [req.user.id, ad.id, token]);
    res.json({ token, url: ad.url, duration: ad.duration_seconds, reward: Number(ad.reward) });
  } catch (err) { next(err); }
});

// POST /api/ptc/complete { token } - server-side verification of the stay timer
router.post('/complete', userAuth, async (req, res, next) => {
  try {
    const { token } = req.body || {};
    const view = await queryOne(
      `SELECT v.*, a.reward, a.duration_seconds, a.is_active
       FROM ptc_views v JOIN ptc_ads a ON a.id = v.ptc_id
       WHERE v.token = ? AND v.user_id = ? AND v.status = 'started'`,
      [String(token || ''), req.user.id]
    );
    if (!view) return res.status(404).json({ error: 'Invalid or expired session' });

    const elapsed = (Date.now() - new Date(view.started_at).getTime()) / 1000;
    if (elapsed < view.duration_seconds) {
      await fraud.logFraud(req.user.id, req.user.telegram_id, req.clientIp, 'ptc_early_complete',
        `elapsed ${elapsed.toFixed(1)}s < ${view.duration_seconds}s`);
      return res.status(400).json({ error: 'You did not watch the ad long enough' });
    }
    if (elapsed > 30 * 60) {
      await query('UPDATE ptc_views SET status = "expired" WHERE id = ?', [view.id]);
      return res.status(410).json({ error: 'Session expired, start again' });
    }
    if (await fraud.dailyLimitReached(req.user, view.reward)) {
      return res.status(429).json({ error: 'Daily earning limit reached' });
    }

    const upd = await query(
      'UPDATE ptc_views SET status = "completed", completed_at = NOW() WHERE id = ? AND status = "started"',
      [view.id]
    );
    if (!upd.affectedRows) return res.status(409).json({ error: 'Already credited' });

    await query('UPDATE ptc_ads SET total_views = total_views + 1 WHERE id = ?', [view.ptc_id]);
    await creditUser(req.user.id, 'ptc', Number(view.reward), { reference: `ptc#${view.ptc_id}` });

    res.json({ ok: true, reward: Number(view.reward), currency: req.user.currency });
  } catch (err) { next(err); }
});

module.exports = router;
