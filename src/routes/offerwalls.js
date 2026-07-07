const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { query, queryOne } = require('../config/db');
const { userAuth } = require('../middleware/userAuth');
const { creditUser } = require('../services/payments');
const fraud = require('../services/fraud');

// GET /api/offerwalls - list active walls with the user's iframe URL
router.get('/', userAuth, async (req, res, next) => {
  try {
    const walls = await query(
      'SELECT id, name, display_name, iframe_url, logo FROM offerwalls WHERE is_active = 1 ORDER BY display_name'
    );
    res.json({
      offerwalls: walls.map(w => ({
        id: w.id,
        name: w.name,
        displayName: w.display_name,
        logo: w.logo,
        url: w.iframe_url
          .replace('{userId}', String(req.user.id))
          .replace('{telegramId}', String(req.user.telegram_id))
      })),
      totalEarned: Number(req.user.offerwall_earned)
    });
  } catch (err) { next(err); }
});

/**
 * Generic offerwall postback (mounted at /postback/offerwall/:provider in server.js).
 * Works for Monlix, BitLabs, TimeWall, CPX Research, AdGem, Ayet, Lootably and
 * any custom wall. Configure the provider's postback URL as:
 *   https://yourapp.com/postback/offerwall/<provider>?uid={userId}&amount={amount}&txid={txId}&sig={signature}
 * Verification: either `secret` query param equal to the stored secret, or
 * `sig` = md5(uid + amount + txid + secret).
 */
async function offerwallPostback(req, res) {
  try {
    const provider = String(req.params.provider || '').toLowerCase();
    const p = { ...req.query, ...req.body };
    const uid = String(p.uid || p.user_id || p.userid || p.subid || p.sub_id || '');
    const amount = Number(p.amount || p.payout || p.reward || p.currency_amount || 0);
    const txid = String(p.txid || p.tx_id || p.transaction_id || p.transid || p.offer_id || '');
    const status = String(p.status || '1');

    const wall = await queryOne('SELECT * FROM offerwalls WHERE name = ? AND is_active = 1', [provider]);
    if (!wall) return res.status(404).send('ERROR: unknown provider');

    // Signature/secret verification
    const sig = String(p.sig || p.signature || p.hash || '');
    const secretParam = String(p.secret || '');
    const expectedSig = crypto.createHash('md5').update(uid + String(p.amount || amount) + txid + wall.postback_secret).digest('hex');
    const authorized = secretParam === wall.postback_secret || (sig && sig.toLowerCase() === expectedSig);
    if (!authorized) {
      await fraud.logFraud(null, null, req.ip, 'offerwall_bad_signature', `${provider} uid=${uid} tx=${txid}`);
      return res.status(403).send('ERROR: bad signature');
    }

    if (!uid || !txid || !(amount > 0)) return res.status(400).send('ERROR: missing params');
    // Chargeback / rejected statuses are logged but not debited automatically
    if (status === '0' || status === '2' || /charge|reject/i.test(status)) {
      await fraud.logFraud(Number(uid) || null, null, req.ip, 'offerwall_chargeback', `${provider} tx=${txid} amount=${amount}`);
      return res.send('OK');
    }

    const user = await queryOne('SELECT * FROM users WHERE id = ?', [Number(uid)]);
    if (!user || user.is_banned) return res.status(404).send('ERROR: user not found');

    const credited = Math.round(amount * Number(wall.rate) * 1e8) / 1e8;

    // Idempotency: unique (offerwall_id, tx_id)
    const ins = await query(
      'INSERT IGNORE INTO offerwall_credits (user_id, offerwall_id, tx_id, amount, raw_payload) VALUES (?, ?, ?, ?, ?)',
      [user.id, wall.id, txid, credited, JSON.stringify(p).slice(0, 4000)]
    );
    if (!ins.affectedRows) return res.send('DUP');

    await creditUser(user.id, 'offerwall', credited, { reference: `${provider}:${txid}` });
    res.send('OK');
  } catch (err) {
    console.error('Offerwall postback error:', err.message);
    res.status(500).send('ERROR');
  }
}

module.exports = { router, offerwallPostback };
