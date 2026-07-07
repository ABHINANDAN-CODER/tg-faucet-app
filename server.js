require('dotenv').config();
const path = require('path');
const express = require('express');
const http = require('http');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { Server } = require('socket.io');

const { query, queryOne } = require('./src/config/db');
const payments = require('./src/services/payments');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
payments.setIo(io);

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: false, // Mini App loads Telegram SDK + Bootstrap from CDNs, admin ads embed custom JS
  crossOriginEmbedderPolicy: false
}));
app.use(cors());
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// Global API rate limit (per IP)
app.use('/api', rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  message: { error: 'Too many requests' }
}));

// ---------------- Routes ----------------
const { router: authRouter } = require('./src/routes/auth');
const userRouter = require('./src/routes/user');
const faucetRouter = require('./src/routes/faucet');
const ptcRouter = require('./src/routes/ptc');
const { router: shortlinksRouter, shortlinkCallback } = require('./src/routes/shortlinks');
const { router: offerwallsRouter, offerwallPostback } = require('./src/routes/offerwalls');
const bonusRouter = require('./src/routes/bonus');
const adminRouter = require('./src/routes/admin');

app.use('/api/auth', authRouter);
app.use('/api/user', userRouter);
app.use('/api/faucet', faucetRouter);
app.use('/api/ptc', ptcRouter);
app.use('/api/shortlinks', shortlinksRouter);
app.use('/api/offerwalls', offerwallsRouter);
app.use('/api/bonus', bonusRouter);
app.use('/api/admin', adminRouter);

// External callbacks (no auth header - verified internally)
app.get('/postback/shortlink/:token', shortlinkCallback);
app.all('/postback/offerwall/:provider', offerwallPostback);

// Static frontend
app.use(express.static(path.join(__dirname, 'public')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin', 'index.html')));

// Health check
app.get('/health', (req, res) => res.json({ ok: true }));

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// ---------------- Socket.IO: real-time stats ----------------
let onlineCount = 0;
io.on('connection', (socket) => {
  onlineCount++;
  io.emit('online', onlineCount);
  socket.on('disconnect', () => {
    onlineCount = Math.max(0, onlineCount - 1);
    io.emit('online', onlineCount);
  });
});

async function broadcastStats() {
  try {
    const users = await queryOne('SELECT COUNT(*) AS c FROM users');
    const paidToday = await queryOne(
      'SELECT COALESCE(SUM(amount),0) AS s, COUNT(*) AS c FROM payments WHERE status = "paid" AND DATE(paid_at) = CURDATE()');
    io.emit('stats', {
      totalUsers: users.c,
      online: onlineCount,
      paidToday: Number(paidToday.s),
      paymentsToday: paidToday.c
    });
  } catch { /* db hiccup - skip this tick */ }
}
setInterval(broadcastStats, 15 * 1000);

// FaucetPay payout queue with automatic retries
payments.startProcessor();

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => {
  console.log(`TG Faucet app listening on port ${PORT}`);
});
