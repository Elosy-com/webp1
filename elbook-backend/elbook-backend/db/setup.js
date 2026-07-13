// ─────────────────────────────────────────────────────────────
//  ELBOOK — Database Setup Script
//  Run with:  node db/setup.js
//  Creates all tables and seeds sample data
// ─────────────────────────────────────────────────────────────
const pool = require('../config/db');

const createTables = `

-- Enable UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── USERS ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) UNIQUE NOT NULL,
  phone         VARCHAR(20),
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(10)  DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  avatar        VARCHAR(255),
  created_at    TIMESTAMP    DEFAULT NOW(),
  updated_at    TIMESTAMP    DEFAULT NOW()
);

-- ── CATEGORIES ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id         SERIAL PRIMARY KEY,
  name       VARCHAR(80) UNIQUE NOT NULL,
  slug       VARCHAR(80) UNIQUE NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

-- ── BOOKS ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS books (
  id            SERIAL PRIMARY KEY,
  title         VARCHAR(200) NOT NULL,
  author        VARCHAR(150) NOT NULL,
  isbn          VARCHAR(20)  UNIQUE,
  description   TEXT,
  price         NUMERIC(10,2) NOT NULL,
  old_price     NUMERIC(10,2),
  stock         INTEGER       DEFAULT 0,
  cover_image   VARCHAR(255),
  category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  format        VARCHAR(20)   DEFAULT 'paperback' CHECK (format IN ('paperback','hardcover','ebook','audiobook')),
  pages         INTEGER,
  publisher     VARCHAR(100),
  published_at  DATE,
  is_featured   BOOLEAN       DEFAULT FALSE,
  is_active     BOOLEAN       DEFAULT TRUE,
  created_at    TIMESTAMP     DEFAULT NOW(),
  updated_at    TIMESTAMP     DEFAULT NOW()
);

-- ── ORDERS ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS orders (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
  order_number    VARCHAR(30) UNIQUE NOT NULL,
  status          VARCHAR(20) DEFAULT 'pending'
                  CHECK (status IN ('pending','processing','shipped','delivered','cancelled','refunded')),
  subtotal        NUMERIC(10,2) NOT NULL,
  shipping_fee    NUMERIC(10,2) DEFAULT 0,
  discount        NUMERIC(10,2) DEFAULT 0,
  total           NUMERIC(10,2) NOT NULL,
  -- Shipping address (snapshot at order time)
  shipping_name   VARCHAR(100),
  shipping_email  VARCHAR(150),
  shipping_phone  VARCHAR(20),
  shipping_street VARCHAR(200),
  shipping_city   VARCHAR(80),
  shipping_postal VARCHAR(20),
  shipping_country VARCHAR(80),
  -- Payment
  payment_method  VARCHAR(30),
  payment_status  VARCHAR(20) DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','paid','refunded')),
  stripe_payment_id VARCHAR(100),
  notes           TEXT,
  created_at      TIMESTAMP DEFAULT NOW(),
  updated_at      TIMESTAMP DEFAULT NOW()
);

-- ── ORDER ITEMS ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS order_items (
  id          SERIAL PRIMARY KEY,
  order_id    INTEGER REFERENCES orders(id) ON DELETE CASCADE,
  book_id     INTEGER REFERENCES books(id)  ON DELETE SET NULL,
  quantity    INTEGER        NOT NULL CHECK (quantity > 0),
  unit_price  NUMERIC(10,2) NOT NULL,
  total_price NUMERIC(10,2) GENERATED ALWAYS AS (quantity * unit_price) STORED
);

-- ── REVIEWS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reviews (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  book_id    INTEGER REFERENCES books(id) ON DELETE CASCADE,
  rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (user_id, book_id)  -- one review per user per book
);

-- ── PROMO CODES ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS promo_codes (
  id              SERIAL PRIMARY KEY,
  code            VARCHAR(30) UNIQUE NOT NULL,
  discount_type   VARCHAR(10) DEFAULT 'percent' CHECK (discount_type IN ('percent','fixed')),
  discount_value  NUMERIC(10,2) NOT NULL,
  min_order       NUMERIC(10,2) DEFAULT 0,
  max_uses        INTEGER DEFAULT NULL,
  used_count      INTEGER DEFAULT 0,
  expires_at      TIMESTAMP,
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMP DEFAULT NOW()
);

-- ── INDEXES for performance ────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_books_category  ON books(category_id);
CREATE INDEX IF NOT EXISTS idx_books_featured  ON books(is_featured);
CREATE INDEX IF NOT EXISTS idx_orders_user     ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_reviews_book    ON reviews(book_id);
`;

const seedData = `
-- Seed Categories
INSERT INTO categories (name, slug) VALUES
  ('Fiction',        'fiction'),
  ('Non-Fiction',    'non-fiction'),
  ('Science & Tech', 'science-tech'),
  ('Business',       'business'),
  ('Self-Help',      'self-help'),
  ('History',        'history'),
  ('Children',       'children')
ON CONFLICT (slug) DO NOTHING;

-- Seed Books
INSERT INTO books (title, author, isbn, description, price, old_price, stock, category_id, format, pages, publisher, is_featured) VALUES
  ('Atomic Habits',           'James Clear',       '9780735211292', 'An easy and proven way to build good habits and break bad ones.',  14.99, 22.00, 50, 5, 'paperback', 320, 'Avery',          TRUE),
  ('The Midnight Library',    'Matt Haig',         '9780525559474', 'Between life and death there is a library.',                      12.99, 18.00, 30, 1, 'paperback', 304, 'Viking',         TRUE),
  ('Thinking, Fast and Slow', 'Daniel Kahneman',   '9780374533557', 'The two systems that drive the way we think.',                    16.99, NULL,  25, 3, 'hardcover', 499, 'Farrar Straus',  TRUE),
  ('Dune',                    'Frank Herbert',     '9780441013593', 'The epic science-fiction masterpiece.',                           10.99, 19.99, 40, 1, 'paperback', 688, 'Ace',            TRUE),
  ('Ikigai',                  'Hector Garcia',     '9780143130727', 'The Japanese secret to a long and happy life.',                   11.99, NULL,  35, 5, 'paperback', 208, 'Penguin Life',   FALSE),
  ('The Alchemist',           'Paulo Coelho',      '9780062315007', 'A fable about following your dream.',                             9.99,  NULL,  60, 1, 'paperback', 197, 'HarperOne',      FALSE),
  ('Zero to One',             'Peter Thiel',       '9780804139021', 'Notes on startups, or how to build the future.',                  15.99, NULL,  20, 4, 'hardcover', 224, 'Crown Business', FALSE),
  ('Sapiens',                 'Yuval Noah Harari', '9780062316097', 'A brief history of humankind.',                                   13.99, 21.00, 45, 6, 'paperback', 443, 'Harper',         FALSE)
ON CONFLICT (isbn) DO NOTHING;

-- Seed Promo Code
INSERT INTO promo_codes (code, discount_type, discount_value, min_order, max_uses, expires_at)
VALUES ('ELBOOK10', 'percent', 10, 20.00, 500, NOW() + INTERVAL '1 year')
ON CONFLICT (code) DO NOTHING;
`;

async function setup() {
  const client = await pool.connect();
  try {
    console.log('⏳  Creating tables...');
    await client.query(createTables);
    console.log('✅  Tables created');

    console.log('⏳  Seeding sample data...');
    await client.query(seedData);
    console.log('✅  Sample data seeded');

    console.log('\n🎉  Database setup complete! You can now start the server.');
  } catch (err) {
    console.error('❌  Setup error:', err.message);
  } finally {
    client.release();
    pool.end();
  }
}

setup();
