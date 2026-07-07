// Daily bonus + lucky wheel
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { query } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { getNumber, getSetting, getJSON } = require('../config/settings');
const { creditUser } = require('../services/payments');
const { todayStr, round8 } = require('../utils/helpers');
const fraud = require('../services/fraud');

// GET /api/bonus/status
router.get('/status', userAuth, async (req, res, next) => {
  try {
    const today = todayStr();
    const claimedToday = req.user.last_bonus_date && String(req.user.last_bonus_date).slice(0, 10) === today;
    const base = await getNumber('daily_bonus_base', 0);
    const step = await getNumber('daily_bonus_streak_step', 0);
    const maxStreak = await getNumber('daily_bonus_max_streak', 7);
    const wheelEnabled = (await getSetting('wheel_enabled', '1')) === '1';
    const spinsPerDay = await getNumber('wheel_spins_per_day', 3);
    const segments = (await getJSON('wheel_segments', [])) || [];

    const nextStreak = Math.min((claimedToday ? req.user.bonus_streak : req.user.bonus_streak + 1), maxStreak);
    res.json({
      daily: {
        claimedToday: !!claimedToday,
        streak: req.user.bonus_streak,
        nextAmount: round8(base + step * (nextStreak - 1)),
        maxStreak
      },
      wheel: {
        enabled: wheelEnabled,
        spinsLeft: Math.max(0, spinsPerDay - req.user.spins_today),
        segments: segments.map(s => ({ label: s.label, amount: s.amount }))
      }
    });
  } catch (err) { next(err); }
});

// POST /api/bonus/daily
router.post('/daily', userAuth, async (req, res, next) => {
  try {
    const today = todayStr();
    if (req.user.last_bonus_date && String(req.user.last_bonus_date).slice(0, 10) === today) {
      return res.status(429).json({ error: 'Daily bonus already claimed today' });
    }
    const base = await getNumber('daily_bonus_base', 0);
    const step = await getNumber('daily_bonus_streak_step', 0);
    const maxStreak = await getNumber('daily_bonus_max_streak', 7);

    // Streak continues only if last claim was yesterday
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const continues = req.user.last_bonus_date && String(req.user.last_bonus_date).slice(0, 10) === yesterday;
    const streak = Math.min(continues ? req.user.bonus_streak + 1 : 1, maxStreak);
    const amount = round8(base + step * (streak - 1));

    if (await fraud.dailyLimitReached(req.user, amount)) {
      return res.status(429).json({ error: 'Daily earning limit reached' });
    }

    const upd = await query(
      'UPDATE users SET last_bonus_date = ?, bonus_streak = ? WHERE id = ? AND (last_bonus_date IS NULL OR last_bonus_date < ?)',
      [today, streak, req.user.id, today]
    );
    if (!upd.affectedRows) return res.status(429).json({ error: 'Already claimed' });

    await creditUser(req.user.id, 'daily_bonus', amount, { reference: `streak:${streak}` });
    res.json({ ok: true, amount, streak, currency: req.user.currency });
  } catch (err) { next(err); }
});

// POST /api/bonus/spin - lucky wheel
router.post('/spin', userAuth, async (req, res, next) => {
  try {
    if ((await getSetting('wheel_enabled', '1')) !== '1') {
      return res.status(403).json({ error: 'Lucky wheel is disabled' });
    }
    const spinsPerDay = await getNumber('wheel_spins_per_day', 3);
    if (req.user.spins_today >= spinsPerDay) {
      return res.status(429).json({ error: 'No spins left today' });
    }
    const segments = (await getJSON('wheel_segments', [])) || [];
    if (!segments.length) return res.status(500).json({ error: 'Wheel not configured' });

    const upd = await query(
      'UPDATE users SET spins_today = spins_today + 1 WHERE id = ? AND spins_today < ?',
      [req.user.id, spinsPerDay]
    );
    if (!upd.affectedRows) return res.status(429).json({ error: 'No spins left today' });

    // Weighted random pick (crypto RNG)
    const totalWeight = segments.reduce((s, seg) => s + Number(seg.weight || 1), 0);
    let roll = crypto.randomInt(totalWeight);
    let winIndex = 0;
    for (let i = 0; i < segments.length; i++) {
      roll -= Number(segments[i].weight || 1);
      if (roll < 0) { winIndex = i; break; }
    }
    const prize = round8(Number(segments[winIndex].amount || 0));

    if (prize > 0) {
      if (await fraud.dailyLimitReached(req.user, prize)) {
        return res.json({ ok: true, segmentIndex: winIndex, amount: 0, capped: true });
      }
      await creditUser(req.user.id, 'wheel', prize, { reference: segments[winIndex].label });
    }
    res.json({
      ok: true,
      segmentIndex: winIndex,
      amount: prize,
      currency: req.user.currency,
      spinsLeft: Math.max(0, spinsPerDay - req.user.spins_today - 1)
    });
  } catch (err) { next(err); }
});

module.exports = router;
