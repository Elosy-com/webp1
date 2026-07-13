// ─────────────────────────────────────────────────────────────
//  PAYMENTS ROUTES  (Stripe)
//  POST /api/payments/create-intent   — create Stripe PaymentIntent
//  POST /api/payments/webhook         — Stripe webhook (raw body)
//  POST /api/payments/verify-promo    — check promo code
// ─────────────────────────────────────────────────────────────
const express = require('express');
const stripe  = require('stripe')(process.env.STRIPE_SECRET_KEY);
const pool    = require('../config/db');
const { protect } = require('../middleware/auth');

const router = express.Router();

// ── POST /api/payments/create-intent ─────────────────────────
router.post('/create-intent', protect, async (req, res) => {
  const { amount, currency = 'usd', order_id } = req.body;

  if (!amount || amount <= 0) {
    return res.status(400).json({ success: false, message: 'Invalid payment amount.' });
  }

  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount:   Math.round(amount * 100), // Stripe expects cents
      currency,
      metadata: {
        order_id: String(order_id || ''),
        user_id:  String(req.user.id),
      },
    });

    res.json({
      success:      true,
      client_secret: paymentIntent.client_secret,
      payment_id:   paymentIntent.id,
    });
  } catch (err) {
    console.error('Stripe error:', err.message);
    res.status(500).json({ success: false, message: 'Payment setup failed.' });
  }
});

// ── POST /api/payments/webhook — Stripe webhook ───────────────
// NOTE: This route needs raw body — register BEFORE express.json()
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Webhook signature error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Handle payment success
  if (event.type === 'payment_intent.succeeded') {
    const intent   = event.data.object;
    const order_id = intent.metadata.order_id;

    if (order_id) {
      await pool.query(
        `UPDATE orders SET
           payment_status = 'paid',
           stripe_payment_id = $1,
           status = 'processing',
           updated_at = NOW()
         WHERE id = $2`,
        [intent.id, order_id]
      );
      console.log(`✅  Payment confirmed for order #${order_id}`);
    }
  }

  if (event.type === 'payment_intent.payment_failed') {
    const intent   = event.data.object;
    const order_id = intent.metadata.order_id;
    if (order_id) {
      await pool.query(
        'UPDATE orders SET payment_status = $1 WHERE id = $2',
        ['unpaid', order_id]
      );
    }
  }

  res.json({ received: true });
});

// ── POST /api/payments/verify-promo ───────────────────────────
router.post('/verify-promo', protect, async (req, res) => {
  const { code, subtotal } = req.body;

  if (!code) {
    return res.status(400).json({ success: false, message: 'Promo code is required.' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM promo_codes
       WHERE code = $1 AND is_active = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
         AND (max_uses IS NULL OR used_count < max_uses)`,
      [code.toUpperCase()]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Invalid or expired promo code.' });
    }

    const promo = result.rows[0];

    if (subtotal && promo.min_order > subtotal) {
      return res.status(400).json({
        success: false,
        message: `Minimum order of $${promo.min_order} required for this code.`,
      });
    }

    const discount = promo.discount_type === 'percent'
      ? (subtotal * promo.discount_value) / 100
      : promo.discount_value;

    res.json({
      success: true,
      promo: {
        code:           promo.code,
        discount_type:  promo.discount_type,
        discount_value: promo.discount_value,
        discount_amount: parseFloat(discount.toFixed(2)),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
