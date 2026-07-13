// ─────────────────────────────────────────────────────────────
//  ORDERS ROUTES
//  POST /api/orders              — place an order
//  GET  /api/orders/mine         — current user's orders
//  GET  /api/orders/:id          — single order detail
//  GET  /api/orders              — all orders (admin)
//  PUT  /api/orders/:id/status   — update status (admin)
// ─────────────────────────────────────────────────────────────
const express = require('express');
const pool    = require('../config/db');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// Helper — generate order number like ELB-2024-00042
const genOrderNumber = () => {
  const year = new Date().getFullYear();
  const rand = String(Math.floor(Math.random() * 90000) + 10000);
  return `ELB-${year}-${rand}`;
};

// ── POST /api/orders — place order ────────────────────────────
router.post('/', protect, async (req, res) => {
  const { items, shipping, payment_method, promo_code } = req.body;

  if (!items || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Your cart is empty.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // ── 1. Validate books and check stock ────────────────────
    let subtotal = 0;
    const validatedItems = [];

    for (const item of items) {
      const bookRes = await client.query(
        'SELECT id, title, price, stock FROM books WHERE id = $1 AND is_active = TRUE',
        [item.book_id]
      );
      if (bookRes.rows.length === 0) {
        throw new Error(`Book ID ${item.book_id} not found.`);
      }
      const book = bookRes.rows[0];
      if (book.stock < item.quantity) {
        throw new Error(`Insufficient stock for "${book.title}". Only ${book.stock} left.`);
      }
      subtotal += book.price * item.quantity;
      validatedItems.push({ ...item, unit_price: book.price, title: book.title });
    }

    // ── 2. Apply promo code ──────────────────────────────────
    let discount = 0;
    if (promo_code) {
      const promoRes = await client.query(
        `SELECT * FROM promo_codes
         WHERE code = $1 AND is_active = TRUE
           AND (expires_at IS NULL OR expires_at > NOW())
           AND (max_uses IS NULL OR used_count < max_uses)
           AND min_order <= $2`,
        [promo_code.toUpperCase(), subtotal]
      );
      if (promoRes.rows.length > 0) {
        const promo = promoRes.rows[0];
        discount = promo.discount_type === 'percent'
          ? (subtotal * promo.discount_value) / 100
          : promo.discount_value;
        // Increment usage
        await client.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = $1', [promo.id]);
      }
    }

    // ── 3. Calculate totals ──────────────────────────────────
    const shipping_fee = subtotal > 50 ? 0 : 4.99; // Free shipping over $50
    const total        = Math.max(0, subtotal - discount + shipping_fee);

    // ── 4. Create order ──────────────────────────────────────
    const orderRes = await client.query(`
      INSERT INTO orders
        (user_id, order_number, subtotal, shipping_fee, discount, total,
         shipping_name, shipping_email, shipping_phone, shipping_street,
         shipping_city, shipping_postal, shipping_country, payment_method, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'processing')
      RETURNING *
    `, [
      req.user.id, genOrderNumber(), subtotal, shipping_fee, discount, total,
      shipping.name, shipping.email, shipping.phone, shipping.street,
      shipping.city, shipping.postal, shipping.country,
      payment_method || 'card',
    ]);

    const order = orderRes.rows[0];

    // ── 5. Insert order items & reduce stock ─────────────────
    for (const item of validatedItems) {
      await client.query(
        'INSERT INTO order_items (order_id, book_id, quantity, unit_price) VALUES ($1,$2,$3,$4)',
        [order.id, item.book_id, item.quantity, item.unit_price]
      );
      await client.query(
        'UPDATE books SET stock = stock - $1 WHERE id = $2',
        [item.quantity, item.book_id]
      );
    }

    await client.query('COMMIT');

    // Return full order with items
    const fullOrder = await pool.query(`
      SELECT o.*, json_agg(
        json_build_object(
          'book_id',    oi.book_id,
          'title',      b.title,
          'quantity',   oi.quantity,
          'unit_price', oi.unit_price,
          'total',      oi.total_price
        )
      ) AS items
      FROM orders o
      JOIN order_items oi ON o.id = oi.order_id
      JOIN books b        ON oi.book_id = b.id
      WHERE o.id = $1
      GROUP BY o.id
    `, [order.id]);

    res.status(201).json({
      success: true,
      message: 'Order placed successfully!',
      order:   fullOrder.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Order error:', err.message);
    res.status(400).json({ success: false, message: err.message });
  } finally {
    client.release();
  }
});

// ── GET /api/orders/mine ──────────────────────────────────────
router.get('/mine', protect, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.*,
        json_agg(json_build_object(
          'book_id',  oi.book_id,
          'title',    b.title,
          'quantity', oi.quantity,
          'price',    oi.unit_price,
          'cover',    b.cover_image
        )) AS items
      FROM orders o
      JOIN order_items oi ON o.id = oi.order_id
      JOIN books b        ON oi.book_id = b.id
      WHERE o.user_id = $1
      GROUP BY o.id
      ORDER BY o.created_at DESC
    `, [req.user.id]);

    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/orders/:id ───────────────────────────────────────
router.get('/:id', protect, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.*,
        json_agg(json_build_object(
          'book_id',  oi.book_id,
          'title',    b.title,
          'author',   b.author,
          'quantity', oi.quantity,
          'price',    oi.unit_price,
          'total',    oi.total_price,
          'cover',    b.cover_image
        )) AS items
      FROM orders o
      JOIN order_items oi ON o.id = oi.order_id
      JOIN books b        ON oi.book_id = b.id
      WHERE o.id = $1
      GROUP BY o.id
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }

    const order = result.rows[0];

    // Only allow owner or admin
    if (order.user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorised.' });
    }

    res.json({ success: true, order });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/orders — Admin: all orders ──────────────────────
router.get('/', protect, adminOnly, async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;
    const values = [];
    let where = '';

    if (status) {
      values.push(status);
      where = `WHERE o.status = $${values.length}`;
    }

    values.push(limit, offset);

    const result = await pool.query(`
      SELECT o.*, u.name AS customer_name, u.email AS customer_email,
             COUNT(oi.id) AS item_count
      FROM orders o
      LEFT JOIN users u       ON o.user_id = u.id
      LEFT JOIN order_items oi ON o.id = oi.order_id
      ${where}
      GROUP BY o.id, u.name, u.email
      ORDER BY o.created_at DESC
      LIMIT $${values.length - 1} OFFSET $${values.length}
    `, values);

    res.json({ success: true, orders: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── PUT /api/orders/:id/status — Admin: update status ────────
router.put('/:id/status', protect, adminOnly, async (req, res) => {
  const { status } = req.body;
  const validStatuses = ['pending','processing','shipped','delivered','cancelled','refunded'];

  if (!validStatuses.includes(status)) {
    return res.status(400).json({ success: false, message: 'Invalid status value.' });
  }

  try {
    const result = await pool.query(
      'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [status, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Order not found.' });
    }
    res.json({ success: true, order: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
