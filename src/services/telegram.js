// Telegram Bot API helpers: initData validation + notifications
const crypto = require('crypto');
const { getSetting } = require('../config/settings');

const BOT_TOKEN = () => process.env.BOT_TOKEN || '';

// Validate Telegram WebApp initData (HMAC-SHA256 per Telegram docs)
function validateInitData(initData) {
  const token = BOT_TOKEN();
  if (!token || !initData) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const pairs = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const computed = crypto.createHmac('sha256', secretKey).update(pairs).digest('hex');
  if (computed !== hash) return null;

  // Reject initData older than 24h (replay protection)
  const authDate = Number(params.get('auth_date') || 0);
  if (!authDate || Date.now() / 1000 - authDate > 86400) return null;

  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch { /* ignore */ }
  if (!user || !user.id) return null;

  return { user, startParam: params.get('start_param') || null };
}

async function sendMessage(chatId, text, extra = {}) {
  const token = BOT_TOKEN();
  if (!token || !chatId) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', ...extra })
    });
    return res.json();
  } catch (err) {
    console.error('Telegram sendMessage failed:', err.message);
    return null;
  }
}

// Notify a user via the bot (respects bot_notifications setting)
async function notifyUser(telegramId, text) {
  const enabled = await getSetting('bot_notifications', '1');
  if (enabled !== '1') return;
  await sendMessage(telegramId, text);
}

// Notify the admin channel/chat
async function notifyAdmin(text) {
  const chatId = await getSetting('admin_chat_id', '');
  if (chatId) await sendMessage(chatId, text);
}

module.exports = { validateInitData, sendMessage, notifyUser, notifyAdmin };
