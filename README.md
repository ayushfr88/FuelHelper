# FuelHelper

**FuelHelper** is a full-stack MERN (MongoDB, Express.js, React, Node.js) web application for on-demand **petrol**, **diesel**, and **EV charging** delivery. It connects customers with nearby stations and mobile EV charging vans, provides sellers with station, order, and delivery staff management tools, and gives delivery partners a dedicated workflow from pickup to doorstep delivery confirmation.

**Repository:** [https://github.com/ayushfr88/FuelHelper](https://github.com/ayushfr88/FuelHelper)

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Features](#features)
3. [Technologies Used](#technologies-used)
4. [Project Structure](#project-structure)
5. [Architecture and Application Workflow](#architecture-and-application-workflow)
6. [Security Measures](#security-measures)
7. [Installation and Setup](#installation-and-setup)
8. [Environment Variables](#environment-variables)
9. [API Documentation](#api-documentation)
10. [Testing and Verification](#testing-and-verification)
11. [Code0 Review Activities](#code0-review-activities)
12. [Known Limitations](#known-limitations)
13. [Screenshots](#screenshots)

---

## Project Overview

### The Problem
Businesses running commercial fleets, backup generators, and construction equipment—along with stranded motorists and EV owners—often lose time transporting vehicles or fuel containers to refueling stations. **FuelHelper** digitizes on-demand fuel and EV charging fulfillment across three role-specific workflows:

- **Customer**: Detects their current location, discovers nearby active fuel or EV stations within an adjustable radius (`1–50 km` in the UI; up to `200 km` in the API), places orders using Cash on Delivery or an in-app digital wallet, repeats recent orders, and tracks delivery progress.
- **Seller**: Registers and manages fuel stations (`diesel` and `petrol` pricing) or EV charging services (`evPricePerKwh`), toggles station availability (`active`/`inactive`), reviews incoming orders, manages `delivery_man` staff accounts, assigns or reassigns drivers before pickup, and monitors completed order revenue.
- **Delivery Partner (`delivery_man`)**: Views orders assigned to their account (pickup station, customer contact, delivery address, fuel quantity, and payment status) and advances orders sequentially through `assigned` → `out_for_delivery` → `delivered`.

---

## Features

### Authentication & Role-Based Access
- Email/password signup and login with role selection restricted to `customer` and `seller` (`delivery_man` accounts are created only by a seller).
- Google Sign-In on `/login` using `@react-oauth/google` ID tokens verified server-side via `google-auth-library` (creates a `customer` account on first sign-in or signs into an existing matching email account).
- Role-gated frontend routes (`ProtectedRoute`) and automatic `401` session cleanup via `apiFetch` and `AuthContext`.
- Profile management (phone number, base64 profile picture upload, and password update).

### Customer Dashboard & Ordering
- **Geolocation & Reverse Geocoding**: Browser geolocation paired with a backend OpenStreetMap Nominatim proxy (`/api/utility/geocode`) and an interactive embedded OpenStreetMap widget (`LocationMap`).
- **Nearby Station Discovery**: Geospatial MongoDB `$geoNear` lookup returning active, non-deleted fuel and EV stations sorted by distance, with a `1–50 km` filter slider.
- **Order Placement & Validation**: Supports `petrol`, `diesel`, and `ev` orders with server-side price calculation, delivery address validation (`1–300` characters), Cash on Delivery or Wallet payment, and wallet commitment checks across active unpaid wallet orders.
- **Repeat Last Order & Tracking**: One-click prefill of the last ordered station, fuel type, and quantity (`DashboardHero`), 5-second order polling with a rejection alert modal (`RejectedOrderModal`), a 7-day `WeeklySummary` widget, order history (`MyOrdersPage`) showing assigned driver details, and a notification bell (30-second polling + mark-as-read).
- **Customer Cancellation (API-implemented)**: `PATCH /api/orders/:id/cancel` lets customers cancel their own `pending` orders on the backend and notifies the seller (not yet exposed as a button in the customer UI).

### Seller Dashboard & Operations
- **Station Management**: Create Fuel or EV Charging stations using browser coordinates, edit station names/prices, toggle `active`/`inactive` status, and soft-delete stations (blocked when `pending` or `accepted` orders exist).
- **Order Fulfillment**: View per-station pending requests and order history, `accept`, `reject`, or `cancel` (pre-assignment) orders, and assign or safely reassign (`reassign: true`) delivery partners before pickup. Sellers are blocked from marking orders `completed` directly.
- **Delivery Team Management**: Register and list `delivery_man` accounts linked to the seller (`sellerId`) and remove drivers who have no active deliveries.
- **Earnings & Wallet View**: Per-station completed order counts and revenue aggregations (`/api/seller/earnings`), plus a seller earnings/wallet page (`SellerWalletPage`). *Note: Cash-on-delivery orders count toward revenue history without incrementing `walletBalance`, and the UI Payouts card is currently a static `₹0.00` placeholder.*

### Delivery Partner Dashboard
- Dedicated dashboard (`/delivery-dashboard`) displaying only orders assigned to the authenticated `delivery_man`.
- Sequential delivery progression (`Start Delivery` → `Mark as Delivered`). Marking an order `delivered` settles payment and transitions the main order status to `completed`. *(Backend `updateDeliveryStatus` also supports a `collectCash: true` fallback when a wallet customer has insufficient balance at delivery time; the frontend currently shows an alert rather than a cash-collection retry prompt.)*

### Wallet & Payments
- Wallet balance endpoint (`GET /api/wallet`) shared by authenticated users.
- Customer Razorpay Checkout integration (`WalletPage`) with server-side order creation, HMAC SHA-256 verification, Razorpay order/payment cross-checks, and idempotent wallet crediting.

---

## Technologies Used

Verified from [backend/package.json](backend/package.json), [frontend/package.json](frontend/package.json), and project source files:

- **Frontend**: React `18.2`, Vite `5.1`, React Router `7.13`, Tailwind CSS `v4` (`@tailwindcss/postcss`), Framer Motion `11.0`, Lucide React `0.344`, `@react-oauth/google` `0.13`, `jwt-decode` `4.0`, `react-scroll` `1.9`
- **Backend**: Node.js, Express.js `4.18`, Mongoose `8.0`, `jsonwebtoken` `9.0`, `bcryptjs` `3.0`, `cors` `2.8`, `dotenv` `16.3`, `google-auth-library` `10.6`, `razorpay` `2.9`, Node.js native `https` & `crypto`
- **Database & External Services**: MongoDB (`2dsphere` geospatial index), OpenStreetMap Nominatim (reverse geocoding proxy & embedded map), Razorpay Checkout & Orders/Payments API
- **Testing & Linting**: Node.js built-in test runner (`node:test`, `node:assert/strict`), ESLint `8.57` (`eslint-plugin-react`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh`)

---

## Project Structure

```text
FuelHelper/
├── backend/
│   ├── config/
│   │   └── auth.js                    # Centralized JWT secret lookup & dev fallback warning
│   ├── controllers/
│   │   ├── authController.js          # Signup, login, Google ID token auth, profile & password updates
│   │   ├── notificationController.js  # Fetch notifications (limit 20) & mark as read
│   │   ├── OrderController.js         # Order creation, state machines, assignment, delivery & settlement
│   │   ├── sellerController.js        # Seller earnings aggregation & delivery_man CRUD
│   │   ├── stationController.js       # Station CRUD, $geoNear nearby lookup, soft deletion
│   │   ├── utilityController.js       # OpenStreetMap Nominatim reverse-geocoding proxy
│   │   └── walletController.js        # Wallet balance, Razorpay intent creation & payment verification
│   ├── middleware/
│   │   ├── authMiddleware.js          # x-auth-token JWT verification & req.user hydration
│   │   ├── errorMiddleware.js         # JSON 404 handler & Mongoose Cast/Validation/11000 error handler
│   │   └── roleMiddleware.js          # authorize(...allowedRoles) RBAC guard
│   ├── models/
│   │   ├── Notification.js            # User order notifications
│   │   ├── Order.js                   # Order, deliveryStatus, paymentMethod/Status, isSettling lock
│   │   ├── Station.js                 # Station schema with GeoJSON Point & 2dsphere index
│   │   ├── Transaction.js             # Razorpay top-up intent & unique sparse razorpayPaymentId
│   │   └── User.js                    # Customer/seller/delivery_man schema & bcrypt pre-save hook
│   ├── routes/
│   │   ├── authRoutes.js
│   │   ├── notificationRoutes.js
│   │   ├── orderRoutes.js
│   │   ├── sellerRoutes.js
│   │   ├── stationRoutes.js
│   │   ├── utilityRoutes.js
│   │   └── walletRoutes.js
│   ├── tests/
│   │   └── api.test.js                # 11 automated API & concurrency integration tests
│   ├── .env.example                   # Backend environment variable template
│   ├── app.js                         # Express app factory (CORS allowlist, middleware, routes)
│   ├── package.json
│   ├── seedOrders.js                  # Standalone sample order seeding script
│   └── server.js                      # MongoDB connection & HTTP server entry point
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── dashboard/
│   │   │   │   ├── DashboardHero.jsx      # Quick order & repeat last order hero
│   │   │   │   ├── DashboardNavbar.jsx    # Location status, notification dropdown & profile menu
│   │   │   │   ├── LocationMap.jsx        # Embedded OpenStreetMap preview & modal
│   │   │   │   ├── OrderModal.jsx         # Fuel/EV order form with address & wallet controls
│   │   │   │   ├── RejectedOrderModal.jsx # Polling-triggered order rejection dialog
│   │   │   │   └── WeeklySummary.jsx      # 7-day customer order statistics
│   │   │   ├── ui/
│   │   │   │   ├── Button.jsx
│   │   │   │   └── Logo.jsx               # Role-aware home navigation logo
│   │   │   ├── AppPreview.jsx, BusinessSolutions.jsx, FAQ.jsx, FinalCTA.jsx,
│   │   │   │   Footer.jsx, Hero.jsx, HowItWorks.jsx, Navbar.jsx, Services.jsx,
│   │   │   │   Stats.jsx, Testimonials.jsx, VideoSection.jsx, WhyChooseUs.jsx
│   │   │   └── ProtectedRoute.jsx         # Auth & role-based route guard
│   │   ├── config/
│   │   │   └── api.js                     # API_BASE_URL, clearStoredAuth & apiFetch helper
│   │   ├── context/
│   │   │   └── AuthContext.jsx            # Auth state provider, storage sync & 401 listener
│   │   ├── pages/
│   │   │   ├── AddStationPage.jsx         # Seller station/EV van creation with geolocation
│   │   │   ├── DashboardPage.jsx          # Customer main dashboard & nearby stations grid
│   │   │   ├── DeliveryManDashboard.jsx   # Delivery partner task list & status actions
│   │   │   ├── DeliveryMenPage.jsx        # Seller delivery staff registration & removal
│   │   │   ├── LoginPage.jsx              # Email/password & Google OAuth login
│   │   │   ├── MyOrdersPage.jsx           # Customer order history & driver tracking
│   │   │   ├── ProfilePage.jsx            # Customer profile & password modal
│   │   │   ├── SellerDashboardPage.jsx    # Seller overview, stations CRUD & breakdown table
│   │   │   ├── SellerProfilePage.jsx      # Seller profile & password modal
│   │   │   ├── SellerWalletPage.jsx       # Seller wallet balance & completed order history
│   │   │   ├── SignupPage.jsx             # Customer/seller registration
│   │   │   ├── StationOrdersPage.jsx      # Seller pending requests, order history & assignment
│   │   │   └── WalletPage.jsx             # Customer Razorpay wallet top-up UI
│   │   ├── App.jsx                        # Router & role-protected route definitions
│   │   ├── index.css                      # Tailwind v4 @theme & base styles
│   │   └── main.jsx                       # GoogleOAuthProvider & React root mount
│   ├── .env.example                       # Frontend environment variable template
│   ├── eslint.config.js
│   ├── index.html
│   ├── package.json
│   └── vite.config.js                     # Vite React plugin & /api dev proxy
├── screenshots/                         # Application UI screenshots
├── .gitignore
└── README.md
```

---

## Architecture and Application Workflow

```mermaid
flowchart LR
    Client["React + Vite Frontend\n(AuthContext + apiFetch)"] -->|"HTTP / JSON\nx-auth-token + CORS"| API["Express.js REST API\n(app.js)"]
    API --> MW["Auth & Role Middleware\n(JWT + authorize)"]
    MW --> Ctrl["Domain Controllers"]
    Ctrl --> DB[("MongoDB\n2dsphere & Unique Indexes")]
    Ctrl --> Razorpay["Razorpay Orders & Payments API"]
    Ctrl --> OSM["OpenStreetMap Nominatim\n(Reverse Geocode Proxy)"]
```

### Core Workflows

1. **User Registration & Login**:
   - Standard signup (`POST /api/auth/signup`) validates email, password (`>= 6` chars), and role (`customer` or `seller`), hashes the password via `UserSchema.pre('save')`, and returns a 30-day JWT.
   - Google login (`POST /api/auth/google`) accepts a Google ID token (`credential`), verifies it with `OAuth2Client.verifyIdToken`, and issues a FuelHelper JWT for the verified email.
   - Frontend stores `token` and `user` in `localStorage` via `AuthContext.login()`. Any `401` response from `apiFetch` triggers `clearStoredAuth()` and redirects to `/login` via `ProtectedRoute`.
2. **Customer Placing an Order**:
   - Customer detects coordinates, views active nearby stations from `GET /api/stations/nearby`, and submits `OrderModal` (`POST /api/orders`).
   - Backend verifies the station exists and is `active`, computes `totalPrice` from the station's stored unit price (`dieselPrice`, `petrolPrice`, or `evPricePerKwh`), validates `deliveryAddress`, and—if `useWallet` is selected—checks `walletBalance - committedTotal` across existing `pending`/`accepted` unpaid wallet orders before creating the order as `status: 'pending'`, `deliveryStatus: 'pending'`, `paymentStatus: 'unpaid'`.
3. **Seller Accepting or Rejecting an Order**:
   - Seller reviews `pending` orders on `/seller/station/:stationId/orders` and calls `PATCH /api/orders/:id/status` with `accepted` or `rejected` (or `cancelled` before delivery assignment). A customer `Notification` is created on transition.
4. **Seller Assigning / Reassigning a Delivery Partner**:
   - On an `accepted` order, the seller selects one of their own `delivery_man` accounts (`PATCH /api/orders/:id/assign`), moving `deliveryStatus` to `assigned`.
   - Changing the driver while `deliveryStatus === 'assigned'` requires `{ reassign: true }` and sends notifications to the customer, new driver, and previous driver (whose access is immediately revoked).
5. **Delivery Status Progression, Completion & Payment Settlement**:
   - Assigned driver calls `PATCH /api/orders/:id/delivery-status` with `out_for_delivery` (`assigned` → `out_for_delivery`), then `delivered` (`out_for_delivery` → `delivered`).
   - On `delivered`, the backend atomically claims `isSettling: true` on the `Order`:
     - **Cash order**: Marks `status: 'completed'`, `deliveryStatus: 'delivered'`, `paymentStatus: 'paid'`.
     - **Wallet order**: Atomically decrements the customer's `walletBalance` (`{ walletBalance: { $gte: settlementAmount } }`), increments the seller's `walletBalance`, and marks the order `completed` and `paid`. If crediting or finalizing fails, partial balance changes and `isSettling` are rolled back.
6. **Wallet Top-Up Processing (Razorpay)**:
   - `POST /api/wallet/create-payment-intent` creates a Razorpay order (for `₹1` to `₹1,00,000`) and persists a `Transaction` with `status: 'created'`.
   - After Razorpay Checkout succeeds, `POST /api/wallet/verify-payment` validates the HMAC signature, cross-checks the Razorpay order and `captured` payment, atomically transitions the `Transaction` from `created` to `processing`, increments `user.walletBalance`, and marks the `Transaction` as `completed` (rolling back on error).

---

## Security Measures

The following controls are implemented and verifiable directly in the codebase:

- **JWT & Role-Based Access Control**: `authMiddleware.js` validates `x-auth-token` and hydrates `req.user` (excluding `password`); `roleMiddleware.js` (`authorize`) enforces role permissions per route; `auth.js` throws on startup in `NODE_ENV=production` if `JWT_SECRET` is missing.
- **Password Hashing & Safe Signup**: `User.js` hashes passwords with `bcryptjs` (salt rounds `10`); `authController.js` restricts self-signup to `customer` and `seller` (preventing `delivery_man` self-registration).
- **Google ID Token Verification**: `authController.js` uses `OAuth2Client.verifyIdToken` and checks `payload.aud === GOOGLE_CLIENT_ID` and `payload.email_verified === true`.
- **CORS Allowlist**: `app.js` validates browser `Origin` headers against `CORS_ORIGINS` (defaulting to `http://localhost:5173` and `http://127.0.0.1:5173` outside production, and empty `[]` in production if unset) with `OPTIONS` preflight handling.
- **Ownership & Cross-Seller Isolation**: Station updates/deletes check `station.sellerId`, order status/assignment checks `order.sellerId`, driver assignment rejects drivers whose `sellerId !== req.user.id` (`403`), and `updateDeliveryStatus` verifies `order.deliveryManId === req.user.id` (`403`).
- **Strict Order & Delivery State Machines**: `OrderController.js` blocks sellers from setting `status: 'completed'` (`403`), validates `ALLOWED_SELLER_STATUS_TRANSITIONS` and `ALLOWED_DELIVERY_TRANSITIONS`, rejects invalid/backward/post-terminal transitions (`400`), and blocks reassignment once `out_for_delivery` or `delivered` (`409`).
- **Delivery Address & Server-Side Pricing Validation**: `Order.js` and `createOrder` enforce non-empty, trimmed `deliveryAddress` values up to `300` characters, while `totalPrice` is always computed server-side from the station's database prices.
- **Razorpay Signature & Payment Cross-Validation**: `walletController.js` verifies `razorpay_order_id|razorpay_payment_id` with `crypto.timingSafeEqual`, checks transaction ownership, fetches both Razorpay order and payment objects, and verifies matching IDs, `currency`, `amount`, and `payment.status === 'captured'`.
- **Duplicate & Concurrency Guards**: `Transaction.js` defines a unique sparse index on `razorpayPaymentId`; `verifyPayment` atomically claims `Transaction` (`status: 'created'` → `'processing'`) with rollback compensation; `updateDeliveryStatus` atomically claims `isSettling: true` on `Order` (`409` on concurrent calls) with rollback compensation.

---

## Installation and Setup

### Prerequisites
- **Node.js** `v18+` (required for the built-in `node --test` runner and native `fetch` in tests)
- **npm**
- **MongoDB** (local standalone server on `mongodb://localhost:27017` or a MongoDB Atlas connection string)
- **Optional**: Google OAuth Web Client ID (for Google Sign-In) and Razorpay Test API Keys (for Wallet Top-Up)

### 1. Clone the Repository
```bash
git clone https://github.com/ayushfr88/FuelHelper.git
cd FuelHelper
```

### 2. Backend Setup
Install dependencies and create `backend/.env` from `backend/.env.example`:

**Windows (PowerShell):**
```powershell
cd backend
npm install
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cd backend
npm install
cp .env.example .env
```

Update `backend/.env` with your local values (do not commit `.env`):
```env
MONGO_URI=mongodb://localhost:27017/fuelhelper
PORT=5000
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
GOOGLE_CLIENT_ID=your_google_client_id
JWT_SECRET=your_jwt_secret_key
RAZORPAY_KEY_ID=your_razorpay_key_id
RAZORPAY_KEY_SECRET=your_razorpay_key_secret
```

- **MongoDB**: Start your local `mongod` service or set `MONGO_URI` to your Atlas URI.
- **Google OAuth** *(optional)*: Create an OAuth 2.0 Web Client ID in Google Cloud Console, add `http://localhost:5173` as an authorized JavaScript origin, and place the client ID in both `GOOGLE_CLIENT_ID` (backend) and `VITE_GOOGLE_CLIENT_ID` (frontend).
- **Razorpay** *(optional)*: Generate Test Mode API keys in the Razorpay Dashboard and place them in `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `VITE_RAZORPAY_KEY_ID`.

### 3. Frontend Setup
Install dependencies and create `frontend/.env` from `frontend/.env.example`:

**Windows (PowerShell):**
```powershell
cd ..\frontend
npm install
Copy-Item .env.example .env
```

**Linux / macOS:**
```bash
cd ../frontend
npm install
cp .env.example .env
```

Update `frontend/.env`:
```env
VITE_GOOGLE_CLIENT_ID=your_google_client_id
VITE_API_BASE_URL=http://localhost:5000
VITE_RAZORPAY_KEY_ID=your_razorpay_key_id
```

### 4. Start the Application

**Start Backend (`http://localhost:5000`):**
```bash
cd backend
npm run dev
```
*(Or `npm start` for non-watch mode via `node server.js`.)*

**Start Frontend (`http://localhost:5173`):**
```bash
cd frontend
npm run dev
```

*(Optional)* After creating at least one seller, station, and customer in the database, you can run `node seedOrders.js` inside `backend/` to insert three sample orders.

---

## Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Default / Fallback | Purpose |
| :--- | :--- | :--- | :--- |
| `MONGO_URI` | **Yes** | None | MongoDB connection URI used by `server.js` and `seedOrders.js`. |
| `JWT_SECRET` | **Prod: Yes** / Dev: Optional | `'fuelhelper_dev_fallback_secret'` (dev only) | Secret used to sign and verify JWT tokens (`config/auth.js`). |
| `PORT` | No | `5000` | Port the Express server listens on (`server.js`). |
| `CORS_ORIGINS` | **Prod: Yes** / Dev: Optional | `http://localhost:5173,http://127.0.0.1:5173` (dev) / `[]` (prod) | Comma-separated list of allowed browser origins (`app.js`). |
| `NODE_ENV` | No | Undefined | Set to `production` to disable dev fallbacks for `JWT_SECRET` and `CORS_ORIGINS`. |
| `GOOGLE_CLIENT_ID` | Optional | None (`500` on `/api/auth/google` if unset/placeholder) | Google OAuth Web Client ID verified against token `aud` (`authController.js`). |
| `RAZORPAY_KEY_ID` | Optional | None (required for wallet top-up endpoints) | Razorpay API Key ID (`walletController.js`). |
| `RAZORPAY_KEY_SECRET` | Optional | None (required for wallet top-up & HMAC verification) | Razorpay API Secret (`walletController.js`). |
| `TEST_MONGO_URI` | No (Tests only) | `mongodb://localhost:27017/fuelhelper_test` | Isolated test database URI used by `backend/tests/api.test.js`. |

### Frontend (`frontend/.env`)

| Variable | Required | Default / Fallback | Purpose |
| :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | No | `http://localhost:5000` | Base URL used by `apiFetch` and auth/geocode requests (`config/api.js`). |
| `VITE_GOOGLE_CLIENT_ID` | Optional | `'dummy-client-id'` | Client ID passed to `<GoogleOAuthProvider>` (`main.jsx`). |
| `VITE_RAZORPAY_KEY_ID` | Optional | Hardcoded test key fallback in `WalletPage.jsx` | Public Razorpay key passed to Checkout modal (`WalletPage.jsx`). |

---

## API Documentation

All protected endpoints require the `x-auth-token: <jwt>` header. Role checks are enforced via `authorize(...)`.

### Health
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | Basic plain-text API running message. |
| `GET` | `/api/health` | Public | Returns `{ status: 'ok', service: 'FuelHelper API' }`. |

### Authentication (`/api/auth`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/signup` | Public | Register a `customer` or `seller` account and return JWT + user profile. |
| `POST` | `/api/auth/login` | Public | Authenticate with email/password and return JWT + user profile. |
| `POST` | `/api/auth/google` | Public | Verify Google ID token (`credential`) and sign in or create a `customer`. |
| `PUT` | `/api/auth/profile` | Authenticated | Update `name`, `phone`, or `profilePicture`. |
| `PUT` | `/api/auth/update-password` | Authenticated | Verify `currentPassword` and update to `newPassword`. |

### Stations (`/api/stations`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/stations/nearby` | Authenticated | Find active, non-deleted stations using `?lat=&lng=&dist=` (`0 < dist <= 200` km). |
| `POST` | `/api/stations` | `seller` | Create a `fuel` (`dieselPrice`, `petrolPrice`) or `ev` (`evPricePerKwh`) station. |
| `GET` | `/api/stations/seller` | `seller` | List the authenticated seller's non-deleted stations with `pendingOrdersCount`. |
| `PATCH` | `/api/stations/:id` | `seller` (owner) | Update station name, address, type, status (`active`/`inactive`), or prices. |
| `DELETE` | `/api/stations/:id` | `seller` (owner) | Soft-delete station (blocked if `pending` or `accepted` orders exist). |

### Orders (`/api/orders`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/orders` | `customer` | Place a `petrol`, `diesel`, or `ev` order (`cash` or `wallet`) with `deliveryAddress`. |
| `GET` | `/api/orders` | `customer` | List orders placed by the authenticated customer (with station & driver info). |
| `PATCH` | `/api/orders/:id/cancel` | `customer` (owner) | Cancel a `pending` customer order and notify the seller. |
| `GET` | `/api/orders/station/:stationId` | `seller` (owner) | List all orders for a specific owned station. |
| `PATCH` | `/api/orders/:id/status` | `seller` (owner) | Transition `pending` → `accepted`/`rejected`/`cancelled`, or `accepted` → `cancelled` pre-assignment (`completed` is forbidden). |
| `PATCH` | `/api/orders/:id/assign` | `seller` (owner) | Assign an owned `delivery_man` to an `accepted` order, or reassign pre-pickup with `reassign: true`. |
| `GET` | `/api/orders/delivery-tasks` | `delivery_man` | List orders assigned to the authenticated delivery partner. |
| `PATCH` | `/api/orders/:id/delivery-status` | `delivery_man` (assigned) | Advance `assigned` → `out_for_delivery` → `delivered` (supports `collectCash: true` fallback; completes order & settles payment). |
| `GET` | `/api/orders/seller-earnings` | `seller` | List `completed` and `paid` orders for the authenticated seller. |

### Seller (`/api/seller`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/seller/earnings` | `seller` | Aggregate total revenue, completed order count, and per-station breakdown. |
| `GET` | `/api/seller/delivery-men` | `seller` | List all `delivery_man` accounts belonging to the seller. |
| `POST` | `/api/seller/delivery-men` | `seller` | Register a new `delivery_man` linked to `req.user.id`. |
| `DELETE` | `/api/seller/delivery-men/:id` | `seller` (owner) | Remove a `delivery_man` (blocked if active `assigned`/`out_for_delivery` tasks exist). |

### Wallet (`/api/wallet`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/wallet` | Authenticated | Return the authenticated user's `walletBalance`. |
| `POST` | `/api/wallet/create-payment-intent` | Authenticated | Create a Razorpay order (`₹1–₹1,00,000`) and `Transaction` record. |
| `POST` | `/api/wallet/verify-payment` | Authenticated | Verify Razorpay HMAC signature, validate payment status, and credit wallet idempotently. |

### Notifications (`/api/notifications`) & Utility (`/api/utility`)
| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/notifications` | Authenticated | Fetch the latest 20 notifications for the authenticated user. |
| `PATCH` | `/api/notifications/:id/read` | Authenticated (owner) | Mark a notification as read. |
| `GET` | `/api/utility/geocode` | Public | Reverse-geocode `?lat=&lng=` via OpenStreetMap Nominatim. |

---

## Testing and Verification

### Backend Integration Tests
Run from `backend/` (requires a running local MongoDB instance; uses `fuelhelper_test` by default or `TEST_MONGO_URI`):
```bash
cd backend
npm test
```
Executes `node --test tests/*.test.js` ([backend/tests/api.test.js](backend/tests/api.test.js)):
- **Observed Result**: **11 passed, 0 failed, 0 skipped**.
- **Covered Scenarios**:
  1. `GET /api/health` and JSON `404` handling.
  2. `CORS_ORIGINS` allowlist on `OPTIONS` preflight and disallowed-origin requests.
  3. Signup validation (invalid email, short password, blocking self-registration as `delivery_man`).
  4. Google ID token validation (rejecting malformed JWTs via real `OAuth2Client.verifyIdToken`, wrong `aud`, and `email_verified: false`; accepting valid verified claims via test double).
  5. Customer and seller signup/login with email normalization.
  6. Role-based authorization (`401`/`403`), station price validation, fuel & EV station creation, and `$geoNear` lookup.
  7. Delivery address validation (missing, empty, whitespace-only, `> 300` chars, trimming).
  8. Order lifecycle security (blocking seller direct `completed`, invalid/backward transitions, cross-seller driver assignment, `reassign: true` requirement, access revocation for replaced drivers, and delivery status progression).
  9. Concurrent (`Promise.all`) and sequential duplicate Razorpay payment verification idempotency (using mocked Razorpay API responses and real HMAC signatures).
  10. Concurrent (`Promise.all`) wallet order completion preventing double-debit/double-credit.
  11. Malformed `ObjectId` `400` response and `verifyRazorpaySignature` unit verification.

*Note: Backend tests do not currently cover `PATCH /api/orders/:id/cancel`, the `collectCash: true` fallback, station update/soft-delete blocking, `removeDeliveryMan` blocking with active tasks, or notification endpoints.*

### Frontend Linting & Production Build
Run from `frontend/`:
```bash
cd frontend
npm run lint
npm run build
```
- `npm run lint` (`eslint .`): **Passed with 0 errors and 0 warnings**.
- `npm run build` (`vite build`): **Passed** (`1928` modules transformed, production bundle generated in `frontend/dist/`).

---

## Code0 Review Activities

During development, **Code0** (`frigga.code0` VS Code Extension) was used strictly for **static code review and issue identification** across four areas; all resulting code fixes and automated tests were implemented and verified separately in the repository:

1. **Architecture Review**: Audited the React-to-Express flow (`app.js`, auth/role middleware, routes, `AuthContext.jsx`, `ProtectedRoute.jsx`). Identified overly permissive CORS and fragmented auth state handling; led to the `CORS_ORIGINS` allowlist in `app.js` and centralized `apiFetch` `401` state cleanup in `frontend/src/config/api.js` and `AuthContext.jsx`.
2. **Order Lifecycle Review**: Audited `Order.js`, `OrderController.js`, `OrderModal.jsx`, `StationOrdersPage.jsx`, `MyOrdersPage.jsx`, and `DeliveryManDashboard.jsx`. Identified that sellers could directly set `completed`, status transitions were unguarded, assignments could be overwritten silently, `deliveryAddress` lacked backend bounds, and `MyOrdersPage.jsx` displayed *"Your order is on the way"* for unassigned accepted orders; led to strict transition maps, seller completion blocking, `reassign: true` gating, address constraints, and accurate status labels.
3. **Wallet and Payment Security Review**: Audited `walletController.js`, `Transaction.js`, and settlement logic in `OrderController.js`. Identified TOCTOU race conditions during concurrent `verify-payment` and `delivered` requests, missing Razorpay order/payment field checks, and the lack of a unique constraint on `razorpayPaymentId`; led to `crypto.timingSafeEqual`, Razorpay order/payment cross-checks, unique sparse indexing, atomic conditional claims (`created` → `processing`, `isSettling: true`), and rollback compensation.
4. **Backend Test Coverage Review**: Audited `backend/tests/api.test.js` and identified missing tests for edge cases around CORS, Google ID tokens, order transitions, reassignment revocation, address validation, and concurrent wallet credits/settlements; led to expanding the suite to 11 passing integration tests.

---

## Known Limitations

- **No Automated Browser or Frontend E2E Tests**: Automated verification covers the Express backend (`backend/tests/api.test.js`) and frontend static checks (`eslint`, `vite build`). Interactive UI flows (geolocation prompts, `401`/`403` redirects, modals, and role dashboards) have not been tested via Playwright or Cypress.
- **Google OAuth & Razorpay Live Round-Trips Not Executed**: Invalid Google tokens were tested against `OAuth2Client.verifyIdToken`, while valid Google payloads and Razorpay API calls used controlled test doubles in `api.test.js`. Real browser Google OAuth sign-in and live Razorpay Checkout UI transactions were not executed.
- **Standalone MongoDB (No Replica-Set Multi-Document Transactions)**: Wallet credits and order payment settlements use atomic conditional `findOneAndUpdate` claims plus compensation rollbacks rather than MongoDB multi-document replica-set transactions (which require a replica set and have not been tested).
- **Concurrent Order Creation Wallet Check**: Two simultaneous `POST /api/orders` requests with `useWallet: true` can observe the same committed total before either document is saved; however, delivery-time settlement (`walletBalance: { $gte: settlementAmount }`) still prevents negative wallet balances.
- **Unexposed / Placeholder UI Items**:
  - `PATCH /api/orders/:id/cancel` and the `collectCash: true` delivery fallback exist on the backend but do not yet have UI controls in `MyOrdersPage.jsx` or `DeliveryManDashboard.jsx`.
  - `SellerWalletPage.jsx` shows a static `₹0.00` Payouts card and displays `walletBalance` alongside cash + wallet revenue history.
  - `LoginPage.jsx` includes non-functional `"Forgot password?"` and `"Remember me"` UI controls, and `WeeklySummary.jsx` uses dynamically interpolated Tailwind color classes that may not be generated by Tailwind v4.
  - Real-time updates rely on HTTP polling (`5s` for orders, `30s` for notifications) rather than WebSockets, avatars are stored as base64 strings in MongoDB without MIME validation, and reverse geocoding depends on public OpenStreetMap Nominatim rate limits.

---

## Screenshots

### 1. Landing Page (`/`)
Public entry page introducing FuelHelper's on-demand fuel delivery platform, primary call-to-action buttons (`Order Now`, `Watch Demo`), and navigation to sign in or explore how the service works.

![Landing Page](screenshots/01-landing-page.jpg)

### 2. Customer Dashboard — Hero & Live Location (`/dashboard`)
Authenticated customer home view featuring the reverse-geocoded location pill in the navbar, notification bell, profile dropdown, quick-order and repeat-last-order actions, and live nearby diesel pricing.

![Customer Dashboard Hero](screenshots/02-customer-dashboard-hero.png)

### 3. Customer Location Map & Weekly Summary (`/dashboard`)
Interactive embedded OpenStreetMap location preview (`LocationMap`) paired with the 7-day `WeeklySummary` analytics cards (`Total Orders`, `Total Quantity`, `Money Spent`, and `EVs Charged`).

![Customer Location Map and Weekly Summary](screenshots/03-customer-map-and-summary.png)

### 4. Nearby Station Discovery (`/dashboard`)
Geospatial `$geoNear` station search results with an adjustable `1–50 km` distance slider, displaying active stations, distance from the user, current Diesel/Petrol pricing, and `Order Now` actions.

![Nearby Fuel Stations](screenshots/06-nearby-fuel-stations.png)

### 5. Place Order Modal (`/dashboard`)
Customer order form (`OrderModal`) supporting fuel type selection (`Diesel` / `Petrol` or `EV Charging`), quantity input, validated `Delivery Address` with a `300`-character counter, real-time total price calculation, and Cash vs. Wallet payment selection.

![Place Order Modal](screenshots/07-place-order-modal.png)

### 6. Seller Dashboard — Business Overview (`/seller-dashboard`)
Seller command center summarizing `Total Revenue`, `Completed Orders`, and `Active Stations`, along with quick navigation to `Wallet & Revenue`, `Manage Your Team` (delivery personnel), and `+ Add Station`.

![Seller Dashboard Overview](screenshots/04-seller-dashboard-overview.png)

### 7. Seller Station Card & Performance Breakdown (`/seller-dashboard`)
Station management card showing `Active`/`Inactive` status toggle, station and seller identifiers, current fuel prices, `Update Prices` and `Manage Orders` actions, and the per-station `Station Performance` earnings table.

![Seller Station Card and Performance Table](screenshots/05-seller-station-and-performance.png)

### 8. Pending Order Notification Badge (`/seller-dashboard`)
Station card displaying the live pending-order badge count on `Manage Orders` when a new customer order arrives for that station.

![Seller Station Pending Order Badge](screenshots/08-seller-pending-order-badge.png)

### 9. Seller Order Management & Driver Assignment (`/seller/station/:stationId/orders`)
Station order console separating `Pending Requests` from `Order History`, showing accepted order details (fuel quantity, total price, payment method/status, customer name, and delivery address) alongside the `Assign Delivery Man` dropdown.

![Seller Manage Orders](screenshots/09-seller-manage-orders.png)

### 10. Delivery Staff Management (`/seller-dashboard/delivery-men`)
Dedicated seller portal for registering and managing `delivery_man` accounts tied to the seller before assigning them to accepted orders.

![Seller Delivery Staff Management](screenshots/10-seller-delivery-staff.png)
