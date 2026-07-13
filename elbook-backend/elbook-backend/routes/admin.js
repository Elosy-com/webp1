// ─────────────────────────────────────────────────────────────
//  ADMIN ROUTES
//  GET /api/admin/dashboard   — stats overview
//  GET /api/admin/users       — all users
//  PUT /api/admin/users/:id   — update user role
// ─────────────────────────────────────────────────────────────
const express = require('express');
const pool    = require('../config/db');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// All admin routes require auth + admin role
router.use(protect, adminOnly);

// ── GET /api/admin/dashboard ──────────────────────────────────
router.get('/dashboard', async (req, res) => {
  try {
    const [
      totalRevenue,
      totalOrders,
      totalBooks,
      totalUsers,
      recentOrders,
      topBooks,
      salesByStatus,
    ] = await Promise.all([
      pool.query(`SELECT COALESCE(SUM(total),0) AS revenue FROM orders WHERE payment_status = 'paid'`),
      pool.query(`SELECT COUNT(*) AS total FROM orders`),
      pool.query(`SELECT COUNT(*) AS total FROM books WHERE is_active = TRUE`),
      pool.query(`SELECT COUNT(*) AS total FROM users WHERE role = 'customer'`),
      pool.query(`
        SELECT o.id, o.order_number, o.total, o.status, o.created_at, u.name AS customer
        FROM orders o LEFT JOIN users u ON o.user_id = u.id
        ORDER BY o.created_at DESC LIMIT 5
      `),
      pool.query(`
        SELECT b.title, b.author, SUM(oi.quantity) AS units_sold,
               SUM(oi.total_price) AS revenue
        FROM order_items oi
        JOIN books b ON oi.book_id = b.id
        GROUP BY b.id
        ORDER BY units_sold DESC
        LIMIT 5
      `),
      pool.query(`
        SELECT status, COUNT(*) AS count FROM orders GROUP BY status
      `),
    ]);

    res.json({
      success: true,
      stats: {
        total_revenue: parseFloat(totalRevenue.rows[0].revenue),
        total_orders:  parseInt(totalOrders.rows[0].total),
        total_books:   parseInt(totalBooks.rows[0].total),
        total_customers: parseInt(totalUsers.rows[0].total),
      },
      recent_orders: recentOrders.rows,
      top_books:     topBooks.rows,
      sales_by_status: salesByStatus.rows,
    });
  } catch (err) {
    console.error('Dashboard error:', err.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/admin/users ──────────────────────────────────────
router.get('/users', async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    const result = await pool.query(`
      SELECT u.id, u.name, u.email, u.phone, u.role, u.created_at,
             COUNT(o.id) AS order_count,
             COALESCE(SUM(o.total),0) AS total_spent
      FROM users u
      LEFT JOIN orders o ON u.id = o.user_id
      GROUP BY u.id
      ORDER BY u.created_at DESC
      LIMIT $1 OFFSET $2
    `, [limit, offset]);

    res.json({ success: true, users: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── PUT /api/admin/users/:id ──────────────────────────────────
router.put('/users/:id', async (req, res) => {
  const { role } = req.body;

  if (!['customer', 'admin'].includes(role)) {
    return res.status(400).json({ success: false, message: 'Invalid role.' });
  }

  try {
    const result = await pool.query(
      'UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name, email, role',
      [role, req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
