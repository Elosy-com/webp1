// ═══════════════════════════════════════════════════════════════
//  ELBOOK — Backend Server
//  Express + PostgreSQL REST API
//  Start:  npm run dev
// ═══════════════════════════════════════════════════════════════
require('dotenv').config();
const express = require('express');
const cors    = require('cors');

const app = express();

// ── CORS ────────────────────────────────────────────────────────
app.use(cors({
  origin:      process.env.CLIENT_URL || 'http://localhost:3000',
  credentials: true,
}));

// ── Stripe Webhook needs raw body — mount BEFORE express.json() ─
app.use('/api/payments/webhook', require('./routes/payments').webhookRouter || ((req, res, next) => next()));

// ── Body Parsers ────────────────────────────────────────────────
app.use(express.json());
app.use(express.static('public'));
app.use(express.urlencoded({ extended: true }));

// ── Database connection ─────────────────────────────────────────
require('./config/db');

// ── API Routes ──────────────────────────────────────────────────
app.use('/api/auth',     require('./routes/auth'));
app.use('/api/books',    require('./routes/books'));
app.use('/api/orders',   require('./routes/orders'));
app.use('/api/reviews',  require('./routes/reviews'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/admin',    require('./routes/admin'));

// ── Health Check ────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    success: true,
    message: '📚 ELBOOK API is running',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// ── 404 Handler ─────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found.` });
});

// ── Global Error Handler ────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.stack);
  res.status(500).json({
    success: false,
    message: process.env.NODE_ENV === 'development' ? err.message : 'Internal server error.',
  });
});

// ── Start Server ────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`\n🚀  ELBOOK API running on http://localhost:${PORT}`);
  console.log(`📋  Health check: http://localhost:${PORT}/api/health\n`);
});

module.exports = app;
