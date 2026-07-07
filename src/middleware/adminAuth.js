const jwt = require('jsonwebtoken');
const { queryOne } = require('../config/db');

const ADMIN_SECRET = () => process.env.JWT_SECRET || 'dev-secret';

function signAdminToken(adminId) {
  return jwt.sign({ aid: adminId, kind: 'admin' }, ADMIN_SECRET(), { expiresIn: '8h' });
}

async function adminAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    let payload;
    try {
      payload = jwt.verify(token, ADMIN_SECRET());
    } catch {
      return res.status(401).json({ error: 'Session expired' });
    }
    if (payload.kind !== 'admin') return res.status(401).json({ error: 'Unauthorized' });

    const admin = await queryOne('SELECT id, username FROM admins WHERE id = ?', [payload.aid]);
    if (!admin) return res.status(401).json({ error: 'Unauthorized' });

    req.admin = admin;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { adminAuth, signAdminToken };
