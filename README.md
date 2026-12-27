# Bechedaw.com – Server

The REST API for **Bechedaw.com**, a community marketplace for buying and selling pre-owned goods in Bangladesh.

| | Link |
|---|---|
| Live site | https://dealkoro-client.vercel.app |
| Live API | https://dealkoro-server.vercel.app |
| Server repository | https://github.com/faysaldevx/Dealkoro-server |
| Client repository | https://github.com/faysaldevx/Dealkoro-client |

## Purpose

The API holds the marketplace rules: who may sell, which listings are public, what an item costs and whether an order is really paid. It checks these itself and never trusts prices, roles or payment status sent by the browser.

## Key features

- JWTs from Better Auth verified through JWKS, with separate access rules for admins, buyers and sellers. Pending sellers cannot use seller routes.
- Listing moderation, plus search, filters, sorting and pagination done in MongoDB.
- Stripe Checkout with server-side verification, protection against duplicate payments, and refunds.
- Orders from pending to delivered, with one review per delivered order.
- Seller applications with private identity documents.
- Dashboard statistics for all three roles built with aggregation pipelines.
- Bechedaw Assistant: a Gemini chat that recommends only listings that exist in the database.
- Notifications, wishlist, request validation and rate limiting.

## Test credentials

| Role | Email | Password |
|---|---|---|
| Admin | `admin@bechedaw.test` | `Admin123` |
| Buyer (user) | `buyer@bechedaw.test` | `Buyer123` |
| Seller | `seller@bechedaw.test` | `Seller123` |

Stripe runs in test mode. Pay with card `4242 4242 4242 4242`, any future expiry date and any three-digit code.

## Run locally

You need Node.js 22 or newer, a MongoDB Atlas cluster (or another replica set) and a Stripe test account.

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev            # http://localhost:8000
npm test
```

With the [client](https://github.com/faysaldevx/Dealkoro-client) also running, `npm run seed` creates the accounts above, 6 categories and 24 listings.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `CLIENT_URL` | Yes | URL of the client. Must equal `BETTER_AUTH_URL`. |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `DB_NAME` | Yes | Must be the same in both apps |
| `STRIPE_SECRET_KEY` | Yes | Stripe secret key. Use a test key in development. |
| `STRIPE_CURRENCY` | No | Defaults to `bdt` |
| `GEMINI_API_KEY` | For the assistant | Gemini key. It stays on the server. |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL` | No | Main model, and the one used when it is overloaded |
| `IMGBB_API_KEY` | For uploads | imgbb key |
| `CORS_ORIGINS` | No | Extra allowed origins, separated by commas |
| `PORT` | No | Defaults to `8000` |

Never commit `.env`.

## Payment flow without webhooks

1. The buyer sends a listing ID and a delivery address. The API reads the price and the seller from the database and ignores any amount from the browser.
2. The API reserves the listing, creates a pending order and opens a Stripe Checkout session.
3. Stripe sends the buyer to `/payment/success?session_id=…`. That page only passes the session ID to the API.
4. The API retrieves the session from Stripe and checks the payment status, amount, currency, order and buyer.
5. In one database transaction it marks the order as paid, stores the payment, marks the listing as sold and notifies both sides. Repeating the request changes nothing, so refreshing the page is safe.

If the buyer closes the tab before step 4, the API checks unfinished orders with Stripe the next time the order lists are opened. Cancelling keeps the order, so the buyer can pay later. Payment problems never log the buyer out.

Admins issue refunds through Stripe from the orders page. If the item was not shipped yet, it goes back on sale.

## API overview

All routes start with `/api`. Responses look like `{ success, data, meta?, message? }`, or `{ success: false, error }`.

| Route | Access | Purpose |
|---|---|---|
| `GET /health` (no `/api`) | Public | Health check |
| `GET, PATCH /auth/me` | Logged in | Own profile |
| `GET /listings`, `GET /listings/:id` | Public | Search and details |
| `GET /listings/mine`, `POST /listings`, `PUT, DELETE /listings/:id` | Approved seller | Manage own listings |
| `/listings/admin/*` | Admin | Approve, reject, feature, remove |
| `GET /categories` | Public | Visible categories |
| `POST /categories`, `PUT, DELETE /categories/:id` | Admin | Manage categories |
| `POST /payments/checkout`, `POST /payments/verify` | Buyer or seller | Start and verify a payment |
| `GET /payments/orders/:id/status`, `POST /payments/orders/:id/retry` | Order's buyer | Check or continue a payment |
| `GET /payments/admin/transactions` | Admin | All payments |
| `GET /orders/mine`, `GET /orders/:id` | Order's buyer | Purchases (the seller and admins can also open an order) |
| `PATCH /orders/:id/deliver`, `POST /orders/:id/cancel`, `POST /orders/:id/refund-request` | Order's buyer | Act on a purchase |
| `GET /orders/sales`, `PATCH /orders/:id/ship`, `PATCH /orders/:id/sale-delivered` | Approved seller | Sales and shipping |
| `GET /orders/admin/all`, `POST /orders/admin/:id/refund` | Admin | All orders and refunds |
| `GET /reviews/recent`, `GET /reviews/seller/:id` | Public | Read reviews |
| `GET /reviews/mine`, `POST /reviews` | Buyer or seller | Own reviews |
| `POST /seller-applications`, `GET /seller-applications/mine` | Buyer or seller | Apply to sell |
| `/seller-applications/admin/*` | Admin | Review applications and documents |
| `GET /wishlist`, `PUT, DELETE /wishlist/:id` | Buyer or seller | Saved listings |
| `GET /notifications`, `PATCH /notifications/read-all` | Logged in | Notifications |
| `GET /dashboard/user`, `/dashboard/seller`, `/dashboard/admin` | Matching role | Statistics |
| `/users/*` | Admin | Manage accounts |
| `POST /uploads/image` | Logged in | Image upload |
| `POST /messages/contact`, `POST /messages/newsletter` | Public | Contact and newsletter |
| `POST /assistant/chat` | Public, rate limited | Bechedaw Assistant |

## npm packages used

- **API:** `express`, `cors`, `helmet`, `express-rate-limit`, `dotenv`
- **Database and validation:** `mongoose`, `zod`
- **Authentication:** `jose`
- **Payments:** `stripe`
- **AI:** `@google/genai`
- **File uploads:** `multer`
- **Development:** `nodemon`
