// Achievement badges: awarded when a user metric crosses a badge threshold.
const { query, queryOne } = require('../config/db');

async function checkAndAward(userId) {
  const user = await queryOne(
    `SELECT u.*, (SELECT COUNT(*) FROM users r WHERE r.referred_by = u.id) AS referrals
     FROM users u WHERE u.id = ?`, [userId]);
  if (!user) return [];

  const badges = await query(
    `SELECT b.* FROM badges b
     WHERE b.id NOT IN (SELECT badge_id FROM user_badges WHERE user_id = ?)`, [userId]);

  const awarded = [];
  for (const badge of badges) {
    const value = Number(user[badge.metric] || 0);
    if (value >= Number(badge.threshold)) {
      const res = await query(
        'INSERT IGNORE INTO user_badges (user_id, badge_id) VALUES (?, ?)', [userId, badge.id]);
      if (res.affectedRows > 0) {
        awarded.push(badge);
        if (Number(badge.reward) > 0) {
          // Lazy require to avoid circular dependency with payments.js
          const { creditUser } = require('./payments');
          await creditUser(userId, 'achievement', Number(badge.reward),
            { reference: badge.code, skipReferral: true });
        }
        await query(
          'INSERT INTO notifications (user_id, title, body) VALUES (?, ?, ?)',
          [userId, `${badge.icon} Badge unlocked: ${badge.name}`, badge.description]);
      }
    }
  }
  return awarded;
}

module.exports = { checkAndAward };
