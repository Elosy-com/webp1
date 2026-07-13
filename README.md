# 📚 ELBOOK Backend API

A production-ready REST API for the ELBOOK online bookstore, built with **Node.js**, **Express**, and **PostgreSQL**.

---

## 🗂 Project Structure

```
elbook-backend/
├── server.js              ← Entry point
├── package.json
├── .env.example           ← Copy to .env and fill in values
├── config/
│   └── db.js              ← PostgreSQL connection pool
├── db/
│   └── setup.js           ← Creates tables + seeds data
├── middleware/
│   └── auth.js            ← JWT protect / adminOnly guards
└── routes/
    ├── auth.js            ← Register, login, profile
    ├── books.js           ← Books CRUD + search
    ├── orders.js          ← Place & track orders
    ├── reviews.js         ← Book reviews
    ├── payments.js        ← Stripe integration
    └── admin.js           ← Admin dashboard
```

---

## ⚡ Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Set up environment variables
```bash
cp .env.example .env
# Edit .env with your database credentials and keys
```

### 3. Create the database in PostgreSQL
```sql
CREATE DATABASE bookstore_db;
```

### 4. Run the database setup (creates tables + seeds sample data)
```bash
npm run db:setup
```

### 5. Start the server
```bash
npm run dev        # Development (auto-restarts on change)
npm start          # Production
```

Server runs on **http://localhost:5000**

---

## 📡 API Reference

### Auth
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| POST | `/api/auth/register` | Create account | Public |
| POST | `/api/auth/login` | Login | Public |
| GET | `/api/auth/me` | Get current user | 🔒 |
| PUT | `/api/auth/me` | Update profile | 🔒 |

### Books
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/api/books` | List all books (filter/search/paginate) | Public |
| GET | `/api/books/featured` | Featured books | Public |
| GET | `/api/books/categories` | All categories | Public |
| GET | `/api/books/:id` | Single book + reviews | Public |
| POST | `/api/books` | Create book | 🔒 Admin |
| PUT | `/api/books/:id` | Update book | 🔒 Admin |
| DELETE | `/api/books/:id` | Remove book | 🔒 Admin |

**Query parameters for GET /api/books:**
- `search` — search by title or author
- `category` — filter by category slug (e.g. `fiction`)
- `format` — `paperback`, `hardcover`, `ebook`, `audiobook`
- `min_price`, `max_price`
- `sort` — `price`, `title`, `created_at`, `avg_rating`
- `order` — `ASC` or `DESC`
- `page`, `limit` — pagination

### Orders
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| POST | `/api/orders` | Place an order | 🔒 |
| GET | `/api/orders/mine` | My orders | 🔒 |
| GET | `/api/orders/:id` | Order detail | 🔒 |
| GET | `/api/orders` | All orders | 🔒 Admin |
| PUT | `/api/orders/:id/status` | Update status | 🔒 Admin |

**POST /api/orders body:**
```json
{
  "items": [
    { "book_id": 1, "quantity": 2 }
  ],
  "shipping": {
    "name": "John Doe",
    "email": "john@example.com",
    "phone": "+254700000000",
    "street": "123 Main St",
    "city": "Nairobi",
    "postal": "00100",
    "country": "Kenya"
  },
  "payment_method": "card",
  "promo_code": "ELBOOK10"
}
```

### Reviews
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/api/reviews/book/:bookId` | Reviews for a book | Public |
| POST | `/api/reviews` | Add/update review | 🔒 |
| DELETE | `/api/reviews/:id` | Delete review | 🔒 |

### Payments (Stripe)
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| POST | `/api/payments/create-intent` | Create Stripe PaymentIntent | 🔒 |
| POST | `/api/payments/webhook` | Stripe webhook | Stripe |
| POST | `/api/payments/verify-promo` | Verify promo code | 🔒 |

### Admin
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/api/admin/dashboard` | Stats overview | 🔒 Admin |
| GET | `/api/admin/users` | All users | 🔒 Admin |
| PUT | `/api/admin/users/:id` | Update user role | 🔒 Admin |

---

## 🔐 Authentication

Include JWT token in request headers:
```
Authorization: Bearer <your_token>
```

---

## 🧪 Testing with Postman

1. **Register:** POST `/api/auth/register` → copy the `token`
2. **Add token** to Postman Authorization → Bearer Token
3. **Test books:** GET `/api/books`
4. **Place order:** POST `/api/orders` with items and shipping

---

## 🚀 Deployment (Railway)

1. Push this folder to a GitHub repo
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Add a **PostgreSQL** plugin to your Railway project
4. Set environment variables in Railway dashboard
5. Railway auto-deploys on every push

---

## 🌐 Tech Stack

- **Runtime:** Node.js v20+
- **Framework:** Express.js
- **Database:** PostgreSQL
- **Auth:** JWT + bcryptjs
- **Payments:** Stripe
- **Validation:** express-validator
