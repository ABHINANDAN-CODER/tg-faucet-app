const jwt = require('jsonwebtoken');
const { queryOne, query } = require('../config/db');
const { getSetting } = require('../config/settings');
const { clientIp, ensureDailyReset } = require('../utils/helpers');
const db = require('../config/db');

const USER_SECRET = () => process.env.USER_JWT_SECRET || process.env.JWT_SECRET || 'dev-secret';

function signUserToken(userId) {
  return jwt.sign({ uid: userId, kind: 'user' }, USER_SECRET(), { expiresIn: '12h' });
}

// Requires Authorization: Bearer <user jwt>. Loads req.user.
async function userAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    let payload;
    try {
      payload = jwt.verify(token, USER_SECRET());
    } catch {
      return res.status(401).json({ error: 'Session expired' });
    }
    if (payload.kind !== 'user') return res.status(401).json({ error: 'Unauthorized' });

    const user = await queryOne('SELECT * FROM users WHERE id = ?', [payload.uid]);
    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    if (user.is_banned) return res.status(403).json({ error: 'Account banned', reason: user.ban_reason || '' });

    const maintenance = await getSetting('maintenance_mode', '0');
    if (maintenance === '1') return res.status(503).json({ error: 'Maintenance mode' });

    await ensureDailyReset(db, user);

    const ip = clientIp(req);
    if (ip && ip !== user.last_ip) {
      await query('UPDATE users SET last_ip = ?, last_active = NOW() WHERE id = ?', [ip, user.id]);
      user.last_ip = ip;
    }

    req.user = user;
    req.clientIp = ip;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { userAuth, signUserToken };
