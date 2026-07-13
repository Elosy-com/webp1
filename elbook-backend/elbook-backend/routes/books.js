// ─────────────────────────────────────────────────────────────
//  BOOKS ROUTES
//  GET    /api/books              — list all (filter/search/paginate)
//  GET    /api/books/featured     — featured books
//  GET    /api/books/:id          — single book + reviews
//  POST   /api/books              — create (admin)
//  PUT    /api/books/:id          — update (admin)
//  DELETE /api/books/:id          — delete (admin)
//  GET    /api/books/categories   — all categories
// ─────────────────────────────────────────────────────────────
const express = require('express');
const { body, validationResult } = require('express-validator');
const pool    = require('../config/db');
const { protect, adminOnly } = require('../middleware/auth');

const router = express.Router();

// ── GET /api/books/categories ─────────────────────────────────
router.get('/categories', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM categories ORDER BY name');
    res.json({ success: true, categories: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/books/featured ───────────────────────────────────
router.get('/featured', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT b.*, c.name AS category_name,
             COALESCE(AVG(r.rating), 0) AS avg_rating,
             COUNT(r.id) AS review_count
      FROM books b
      LEFT JOIN categories c ON b.category_id = c.id
      LEFT JOIN reviews r    ON b.id = r.book_id
      WHERE b.is_featured = TRUE AND b.is_active = TRUE
      GROUP BY b.id, c.name
      ORDER BY b.created_at DESC
      LIMIT 8
    `);
    res.json({ success: true, books: result.rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/books — list with filters & pagination ───────────
router.get('/', async (req, res) => {
  try {
    const {
      search, category, format, min_price, max_price,
      sort = 'created_at', order = 'DESC',
      page = 1, limit = 12,
    } = req.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const values = [];
    const conditions = ['b.is_active = TRUE'];

    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(b.title ILIKE $${values.length} OR b.author ILIKE $${values.length})`);
    }
    if (category) {
      values.push(category);
      conditions.push(`c.slug = $${values.length}`);
    }
    if (format) {
      values.push(format);
      conditions.push(`b.format = $${values.length}`);
    }
    if (min_price) {
      values.push(min_price);
      conditions.push(`b.price >= $${values.length}`);
    }
    if (max_price) {
      values.push(max_price);
      conditions.push(`b.price <= $${values.length}`);
    }

    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

    // Validate sort column to prevent SQL injection
    const allowedSorts = ['price', 'title', 'created_at', 'avg_rating'];
    const sortCol      = allowedSorts.includes(sort) ? sort : 'created_at';
    const sortOrder    = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const query = `
      SELECT b.*, c.name AS category_name,
             COALESCE(AVG(r.rating), 0)::NUMERIC(3,1) AS avg_rating,
             COUNT(DISTINCT r.id) AS review_count
      FROM books b
      LEFT JOIN categories c ON b.category_id = c.id
      LEFT JOIN reviews r    ON b.id = r.book_id
      ${where}
      GROUP BY b.id, c.name
      ORDER BY ${sortCol === 'avg_rating' ? sortCol : 'b.' + sortCol} ${sortOrder}
      LIMIT $${values.length + 1} OFFSET $${values.length + 2}
    `;

    values.push(parseInt(limit), offset);

    const countQuery = `
      SELECT COUNT(DISTINCT b.id) AS total
      FROM books b
      LEFT JOIN categories c ON b.category_id = c.id
      ${where}
    `;

    const [books, count] = await Promise.all([
      pool.query(query, values),
      pool.query(countQuery, values.slice(0, -2)),
    ]);

    res.json({
      success: true,
      books: books.rows,
      pagination: {
        total:       parseInt(count.rows[0].total),
        page:        parseInt(page),
        limit:       parseInt(limit),
        total_pages: Math.ceil(count.rows[0].total / limit),
      },
    });
  } catch (err) {
    console.error('Books list error:', err.message);
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── GET /api/books/:id ────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const bookResult = await pool.query(`
      SELECT b.*, c.name AS category_name,
             COALESCE(AVG(r.rating), 0)::NUMERIC(3,1) AS avg_rating,
             COUNT(r.id) AS review_count
      FROM books b
      LEFT JOIN categories c ON b.category_id = c.id
      LEFT JOIN reviews r    ON b.id = r.book_id
      WHERE b.id = $1 AND b.is_active = TRUE
      GROUP BY b.id, c.name
    `, [req.params.id]);

    if (bookResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }

    // Get reviews with user info
    const reviewsResult = await pool.query(`
      SELECT r.*, u.name AS user_name, u.avatar AS user_avatar
      FROM reviews r
      JOIN users u ON r.user_id = u.id
      WHERE r.book_id = $1
      ORDER BY r.created_at DESC
      LIMIT 20
    `, [req.params.id]);

    res.json({
      success: true,
      book:    bookResult.rows[0],
      reviews: reviewsResult.rows,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── POST /api/books — Admin: create book ─────────────────────
router.post('/', protect, adminOnly, [
  body('title').trim().notEmpty().withMessage('Title is required'),
  body('author').trim().notEmpty().withMessage('Author is required'),
  body('price').isFloat({ min: 0 }).withMessage('Valid price required'),
  body('stock').isInt({ min: 0 }).withMessage('Stock must be a positive number'),
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { title, author, isbn, description, price, old_price, stock,
          cover_image, category_id, format, pages, publisher, published_at, is_featured } = req.body;

  try {
    const result = await pool.query(`
      INSERT INTO books
        (title, author, isbn, description, price, old_price, stock,
         cover_image, category_id, format, pages, publisher, published_at, is_featured)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      RETURNING *
    `, [title, author, isbn || null, description || null, price, old_price || null,
        stock, cover_image || null, category_id || null, format || 'paperback',
        pages || null, publisher || null, published_at || null, is_featured || false]);

    res.status(201).json({ success: true, book: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ success: false, message: 'ISBN already exists.' });
    }
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── PUT /api/books/:id — Admin: update book ───────────────────
router.put('/:id', protect, adminOnly, async (req, res) => {
  const { title, author, isbn, description, price, old_price, stock,
          cover_image, category_id, format, pages, publisher, published_at,
          is_featured, is_active } = req.body;
  try {
    const result = await pool.query(`
      UPDATE books SET
        title       = COALESCE($1, title),
        author      = COALESCE($2, author),
        isbn        = COALESCE($3, isbn),
        description = COALESCE($4, description),
        price       = COALESCE($5, price),
        old_price   = COALESCE($6, old_price),
        stock       = COALESCE($7, stock),
        cover_image = COALESCE($8, cover_image),
        category_id = COALESCE($9, category_id),
        format      = COALESCE($10, format),
        is_featured = COALESCE($11, is_featured),
        is_active   = COALESCE($12, is_active),
        updated_at  = NOW()
      WHERE id = $13
      RETURNING *
    `, [title, author, isbn, description, price, old_price, stock,
        cover_image, category_id, format, is_featured, is_active, req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }
    res.json({ success: true, book: result.rows[0] });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

// ── DELETE /api/books/:id — Admin: soft delete ────────────────
router.delete('/:id', protect, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE books SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id',
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Book not found.' });
    }
    res.json({ success: true, message: 'Book removed from catalogue.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error.' });
  }
});

module.exports = router;
