// ─────────────────────────────────────────────────────────────
//  REVIEWS ROUTES
//  GET  /api/reviews/book/:bookId   — reviews for a book
//  POST /api/reviews                — add review (must be logged in)
//  DELETE /api/reviews/:id          — delete (owner or admin)
// ─────────────────────────────────────────────────────────────
const express = require('express');
const { body, validationResult } = require('express-validator');
const pool    = require('../config/db');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/reviews/book/:bookId ─────────────────────────────
router.get('/book/:bookId', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.*, u.name AS user_name, u.avatar AS user_avatar
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      WHERE r.book_id = $1
      ORDER BY r.created_at DESC
    `, [req.params.bookId]);

    res.json({ success: true, reviews: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── POST /api/reviews ─────────────────────────────────────────
router.post('/', protect, [
  body('book_id').isInt().withMessage('Valid book ID required'),
  body('rating').isInt({ min: 1, max: 5 }).withMessage('Rating must be 1–5'),
  body('comment').optional().trim().isLength({ max: 1000 }),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { book_id, rating, comment } = req.body;

  try {
    // Check book exists
    const bookCheck = await pool.query('SELECT id FROM books WHERE id = $1', [book_id]);
    if (bookCheck.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    const result = await pool.query(`
      INSERT INTO reviews (user_id, book_id, rating, comment)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (user_id, book_id)
      DO UPDATE SET rating = $3, comment = $4
      RETURNING *
    `, [req.user.id, book_id, rating, comment || null]);

    res.status(201).json({ success: true, review: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── DELETE /api/reviews/:id ───────────────────────────────────
router.delete('/:id', protect, async (req, res) => {
  try {
    const review = await pool.query('SELECT * FROM reviews WHERE id = $1', [req.params.id]);
    if (review.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Review not found.' });
    }

    if (review.rows[0].user_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorised.' });
    }

    await pool.query('DELETE FROM reviews WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Review deleted.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
