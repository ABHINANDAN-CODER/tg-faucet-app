const express = require('express');
const router = express.Router();
const { query, queryOne } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { creditUser } = require('../services/payments');
const { randomToken } = require('../utils/helpers');
const { getNumber } = require('../config/settings');
const fraud = require('../services/fraud');

// GET /api/shortlinks - providers + user's remaining daily quota
router.get('/', userAuth, async (req, res, next) => {
  try {
    const globalDaily = await getNumber('shortlink_daily_limit', 30);
    const links = await query(
      `SELECT s.id, s.name, s.reward, s.daily_limit,
        (SELECT COUNT(*) FROM shortlink_visits v
          WHERE v.shortlink_id = s.id AND v.user_id = ? AND v.status = 'completed' AND DATE(v.completed_at) = CURDATE()
        ) AS done_today
       FROM shortlinks s WHERE s.is_active = 1 ORDER BY s.reward DESC`,
      [req.user.id]
    );
    res.json({
      links: links.map(l => ({ ...l, reward: Number(l.reward), remaining: Math.max(0, l.daily_limit - l.done_today) })),
      completedToday: req.user.shortlinks_today,
      globalDailyLimit: globalDaily
    });
  } catch (err) { next(err); }
});

// POST /api/shortlinks/:id/start -> { url } (provider link wrapping our callback)
router.post('/:id/start', userAuth, async (req, res, next) => {
  try {
    const link = await queryOne('SELECT * FROM shortlinks WHERE id = ? AND is_active = 1', [req.params.id]);
    if (!link) return res.status(404).json({ error: 'Shortlink not found' });

    const globalDaily = await getNumber('shortlink_daily_limit', 30);
    if (req.user.shortlinks_today >= globalDaily) {
      return res.status(429).json({ error: 'Daily shortlink limit reached' });
    }
    const doneToday = await queryOne(
      `SELECT COUNT(*) AS c FROM shortlink_visits
       WHERE shortlink_id = ? AND user_id = ? AND status = 'completed' AND DATE(completed_at) = CURDATE()`,
      [link.id, req.user.id]
    );
    if (doneToday.c >= link.daily_limit) {
      return res.status(429).json({ error: 'Daily limit for this provider reached' });
    }

    const token = randomToken();
    await query('INSERT INTO shortlink_visits (user_id, shortlink_id, token) VALUES (?, ?, ?)',
      [req.user.id, link.id, token]);

    // The provider shortens our callback URL; user lands back here after completing it.
    const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    const callback = `${appUrl}/postback/shortlink/${token}`;
    const url = link.url_template.includes('{url}')
      ? link.url_template.replace('{url}', encodeURIComponent(callback))
      : link.url_template + encodeURIComponent(callback);

    res.json({ token, url, reward: Number(link.reward) });
  } catch (err) { next(err); }
});

// POST /api/shortlinks/verify { token } - poll from the app after returning
router.post('/verify', userAuth, async (req, res, next) => {
  try {
    const visit = await queryOne(
      'SELECT * FROM shortlink_visits WHERE token = ? AND user_id = ?',
      [String((req.body || {}).token || ''), req.user.id]
    );
    if (!visit) return res.status(404).json({ error: 'Not found' });
    res.json({ status: visit.status });
  } catch (err) { next(err); }
});

/**
 * Completion landing endpoint (mounted at /postback/shortlink/:token in server.js).
 * Verifies the visit and credits the reward.
 */
async function shortlinkCallback(req, res) {
  try {
    const visit = await queryOne(
      `SELECT v.*, s.reward, s.min_seconds FROM shortlink_visits v
       JOIN shortlinks s ON s.id = v.shortlink_id
       WHERE v.token = ?`,
      [req.params.token]
    );
    if (!visit) return res.status(404).send('Invalid link');
    if (visit.status === 'completed') return res.redirect('/?sl=done');
    if (visit.status === 'expired') return res.redirect('/?sl=expired');

    const elapsed = (Date.now() - new Date(visit.started_at).getTime()) / 1000;
    if (elapsed < visit.min_seconds) {
      await fraud.logFraud(visit.user_id, null, null, 'shortlink_too_fast', `${elapsed.toFixed(1)}s < ${visit.min_seconds}s`);
      await query('UPDATE shortlink_visits SET status = "expired" WHERE id = ?', [visit.id]);
      return res.redirect('/?sl=fast');
    }
    if (elapsed > 60 * 60) {
      await query('UPDATE shortlink_visits SET status = "expired" WHERE id = ?', [visit.id]);
      return res.redirect('/?sl=expired');
    }

    const upd = await query(
      'UPDATE shortlink_visits SET status = "completed", completed_at = NOW() WHERE id = ? AND status = "started"',
      [visit.id]
    );
    if (upd.affectedRows) {
      await query('UPDATE users SET shortlinks_today = shortlinks_today + 1 WHERE id = ?', [visit.user_id]);
      await creditUser(visit.user_id, 'shortlink', Number(visit.reward), { reference: `sl#${visit.shortlink_id}` });
    }
    res.redirect('/?sl=done');
  } catch (err) {
    console.error('Shortlink callback error:', err.message);
    res.status(500).send('Error');
  }
}

module.exports = { router, shortlinkCallback };
