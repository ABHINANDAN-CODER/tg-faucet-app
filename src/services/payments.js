// Earnings credit + FaucetPay payout pipeline with automatic retries.
const { query, queryOne, tx } = require('../config/db');
const { getSetting, getNumber } = require('../config/settings');
const faucetpay = require('./faucetpay');
const { notifyUser } = require('./telegram');
const { round8 } = require('../utils/helpers');
const achievements = require('./achievements');

let io = null;
function setIo(socketIo) { io = socketIo; }

const MAX_ATTEMPTS = 5;

/**
 * Credit an earning to a user: ledger row, balance/stat updates,
 * referral commission, achievements, and payout scheduling.
 * type: faucet|ptc|shortlink|offerwall|referral|daily_bonus|wheel|admin|achievement
 */
async function creditUser(userId, type, amount, { reference = null, meta = null, skipReferral = false } = {}) {
  amount = round8(amount);
  if (amount <= 0) return null;

  const user = await queryOne('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user || user.is_banned) return null;
  const currency = user.currency || (await getSetting('currency', 'LTC'));

  const statCol = {
    faucet: 'total_claims = total_claims + 1,',
    ptc: 'ptc_completed = ptc_completed + 1,',
    shortlink: 'shortlinks_completed = shortlinks_completed + 1,',
    offerwall: 'offerwall_earned = offerwall_earned + ' + amount + ',',
    referral: 'referral_earned = referral_earned + ' + amount + ','
  }[type] || '';

  await tx(async (conn) => {
    await conn.query(
      'INSERT INTO earnings (user_id, type, amount, currency, reference, meta) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, type, amount, currency, reference, meta]
    );
    await conn.query(
      `UPDATE users SET ${statCol}
         balance = balance + ?,
         total_earned = total_earned + ?,
         earned_today = earned_today + ?,
         last_active = NOW()
       WHERE id = ?`,
      [amount, amount, amount, userId]
    );
  });

  // Referral commission (level 1 + optional level 2)
  if (!skipReferral && type !== 'referral' && user.referred_by) {
    const pct1 = await getNumber('referral_commission_pct', 10);
    if (pct1 > 0) {
      await creditUser(user.referred_by, 'referral', amount * pct1 / 100,
        { reference: `L1 from user #${userId}`, skipReferral: true });
    }
    const pct2 = await getNumber('referral_level2_pct', 0);
    if (pct2 > 0) {
      const l1 = await queryOne('SELECT referred_by FROM users WHERE id = ?', [user.referred_by]);
      if (l1 && l1.referred_by) {
        await creditUser(l1.referred_by, 'referral', amount * pct2 / 100,
          { reference: `L2 from user #${userId}`, skipReferral: true });
      }
    }
  }

  await achievements.checkAndAward(userId).catch(() => {});
  await schedulePayout(userId);

  if (io) io.emit('earning', { type, amount, currency, user: user.username || user.first_name || 'anon' });
  return { amount, currency };
}

/**
 * Move eligible balance into a pending payment.
 * instant mode: pay out the full balance immediately after each credit.
 * threshold mode: only when balance >= min_payout.
 */
async function schedulePayout(userId) {
  const mode = await getSetting('payout_mode', 'instant');
  const minPayout = await getNumber('min_payout', 0);

  await tx(async (conn) => {
    const [[user]] = await conn.query('SELECT * FROM users WHERE id = ? FOR UPDATE', [userId]);
    if (!user || user.is_banned || !user.faucetpay_email) return;
    const bal = Number(user.balance);
    if (bal <= 0) return;
    if (mode === 'threshold' && bal < minPayout) return;

    await conn.query('UPDATE users SET balance = 0 WHERE id = ?', [userId]);
    await conn.query(
      'INSERT INTO payments (user_id, faucetpay_email, amount, currency, status, next_retry_at) VALUES (?, ?, ?, ?, "pending", NOW())',
      [userId, user.faucetpay_email, round8(bal), user.currency || 'LTC']
    );
  });
}

// Send one payment through FaucetPay. Handles success/retry/refund.
async function processPayment(payment) {
  await query('UPDATE payments SET status = "processing", attempts = attempts + 1 WHERE id = ?', [payment.id]);

  let resp;
  try {
    resp = await faucetpay.send(payment.faucetpay_email, payment.amount, payment.currency);
  } catch (err) {
    resp = { status: 0, message: 'Network error: ' + err.message };
  }

  const respText = JSON.stringify(resp).slice(0, 4000);

  if (resp && resp.status === 200) {
    await query(
      'UPDATE payments SET status = "paid", payout_id = ?, fp_response = ?, paid_at = NOW() WHERE id = ?',
      [String(resp.payout_id || ''), respText, payment.id]
    );
    await query('UPDATE users SET total_withdrawn = total_withdrawn + ? WHERE id = ?', [payment.amount, payment.user_id]);

    const user = await queryOne('SELECT telegram_id FROM users WHERE id = ?', [payment.user_id]);
    if (user) {
      notifyUser(user.telegram_id,
        `✅ <b>Payment sent!</b>\n${Number(payment.amount).toFixed(8)} ${payment.currency} → ${payment.faucetpay_email}\nTX: ${resp.payout_id || 'n/a'}`).catch(() => {});
    }
    if (io) io.emit('payout', { amount: payment.amount, currency: payment.currency });
    return true;
  }

  const attempts = payment.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) {
    // Permanent failure: refund the user's balance
    await tx(async (conn) => {
      await conn.query('UPDATE payments SET status = "failed", fp_response = ? WHERE id = ?', [respText, payment.id]);
      await conn.query('UPDATE users SET balance = balance + ? WHERE id = ?', [payment.amount, payment.user_id]);
    });
  } else {
    const delayMin = Math.pow(2, attempts) * 5; // 10, 20, 40, 80 min
    await query(
      'UPDATE payments SET status = "pending", fp_response = ?, next_retry_at = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?',
      [respText, delayMin, payment.id]
    );
  }
  return false;
}

// Retry a failed payment from the admin panel
async function retryPayment(paymentId) {
  const payment = await queryOne('SELECT * FROM payments WHERE id = ?', [paymentId]);
  if (!payment || payment.status === 'paid') return false;
  if (payment.status === 'failed') {
    // Balance was refunded on permanent failure; take it back before retrying
    await tx(async (conn) => {
      await conn.query('UPDATE users SET balance = balance - ? WHERE id = ?', [payment.amount, payment.user_id]);
      await conn.query('UPDATE payments SET status = "pending", attempts = 0, next_retry_at = NOW() WHERE id = ?', [payment.id]);
    });
    return true;
  }
  await query('UPDATE payments SET status = "pending", attempts = 0, next_retry_at = NOW() WHERE id = ?', [payment.id]);
  return true;
}

let running = false;
async function processQueue() {
  if (running) return;
  running = true;
  try {
    const pending = await query(
      'SELECT * FROM payments WHERE status = "pending" AND (next_retry_at IS NULL OR next_retry_at <= NOW()) ORDER BY id ASC LIMIT 20'
    );
    for (const payment of pending) {
      await processPayment(payment);
    }
    // In threshold mode, sweep users whose balance crossed the minimum
    const mode = await getSetting('payout_mode', 'instant');
    if (mode === 'threshold') {
      const minPayout = await getNumber('min_payout', 0);
      if (minPayout > 0) {
        const users = await query(
          'SELECT id FROM users WHERE balance >= ? AND is_banned = 0 AND faucetpay_email IS NOT NULL LIMIT 50',
          [minPayout]
        );
        for (const u of users) await schedulePayout(u.id);
      }
    }
  } catch (err) {
    console.error('Payment queue error:', err.message);
  } finally {
    running = false;
  }
}

function startProcessor() {
  setInterval(processQueue, 30 * 1000);
  processQueue();
}

module.exports = { creditUser, schedulePayout, processPayment, retryPayment, startProcessor, setIo };
