# FuelHelper

**FuelHelper** is a full-stack MERN (MongoDB, Express.js, React.js, Node.js) on-demand fuel and EV charging delivery platform. It solves the logistical challenge of refueling fleets, generators, heavy machinery, and electric vehicles without driving to a station—connecting customers with nearby fuel/EV stations, enabling sellers to manage inventory and delivery personnel, and giving drivers an end-to-end delivery workflow.

---

## Problem Statement

Businesses operating construction equipment, backup generators, and commercial fleets—as well as stranded commuters and EV owners—often lose hours transporting vehicles or fuel cans to stations. **FuelHelper** provides:
- Real-time geolocation discovery of nearby fuel and EV charging stations.
- Seamless ordering with cash-on-delivery or prepaid digital wallet payments.
- Station-side order approval, live pricing control, revenue analytics, and delivery staff assignment.
- Dedicated driver task tracking from dispatch to doorstep delivery.

---

## Features & User Workflows

### 1. Customer Workflow
- **Authentication**: Email/password signup & login, plus Google OAuth (`@react-oauth/google`), protected via role-aware routes.
- **Geolocation & Station Discovery**: Detects browser coordinates, reverse-geocodes the address via a backend Nominatim proxy, renders an interactive map widget, and queries nearby active stations within an adjustable `1–50 km` radius using MongoDB `$geoNear`.
- **Ordering & Repeat Orders**: Order Petrol, Diesel, or EV Charging (`kW`), confirm/edit the delivery address, choose Cash or Wallet payment, and repeat the most recent order in one click.
- **Wallet & Payments**: Add funds via Razorpay Checkout with server-side HMAC SHA-256 signature verification and idempotent crediting.
- **Tracking & Analytics**: Live order status polling, rejection alerts, notification bell, order history with assigned delivery partner contact info, and a 7-day weekly summary.

### 2. Seller Workflow
- **Station Management**: Add Fuel or EV Charging stations with browser-detected coordinates, toggle `active`/`inactive` status, update fuel/kWh rates, and safely delete stations (blocked if active/pending orders exist).
- **Order Fulfillment**: View pending & historical station orders, accept/reject requests, assign delivery staff, or mark orders completed.
- **Delivery Team Management**: Register and remove `delivery_man` accounts tied to the seller (removal blocked if active deliveries are in progress).
- **Earnings & Analytics**: View per-station completed order counts, total revenue aggregations, wallet balance, and paid order history.

### 3. Delivery Partner Workflow
- **Task Dashboard**: View assigned delivery tasks with station pickup address, customer delivery address, contact number, quantity, and payment status.
- **Status Progression**: Update deliveries (`assigned` → `out_for_delivery` → `delivered`), automatically settling wallet/cash payment and notifying the customer.

---

## Technologies Used

- **Frontend**: React 18, Vite 5, React Router 7, Tailwind CSS v4, Framer Motion, Lucide React, `@react-oauth/google`
- **Backend**: Node.js, Express.js 4, Mongoose 8, JSON Web Tokens (`jsonwebtoken`), `bcryptjs`, Razorpay Node SDK, OpenStreetMap Nominatim (`https`)
- **Database**: MongoDB (with `2dsphere` geospatial index on station coordinates)
- **Testing & Code Quality**: Node.js built-in test runner (`node:test`, `node:assert/strict`), ESLint 8 (`eslint-plugin-react`, `eslint-plugin-react-hooks`)

---

## Application Architecture

```mermaid
flowchart LR
    Client["React + Vite Frontend"] -->|HTTP / JSON + x-auth-token| API["Express.js REST API"]
    API --> Auth["Auth & Role Middleware"]
    Auth --> Controllers["Controllers (Auth, Station, Order, Seller, Wallet, Notification, Utility)"]
    Controllers --> DB[("MongoDB + 2dsphere Index")]
    Controllers --> Razorpay["Razorpay Payment Gateway"]
    Controllers --> OSM["OpenStreetMap Nominatim API"]
```

### Project Structure

```text
FuelHelper/
├── backend/
│   ├── config/auth.js              # Centralized JWT secret configuration
│   ├── controllers/                # Business logic per domain
│   ├── middleware/
│   │   ├── authMiddleware.js       # JWT verification & user hydration
│   │   ├── roleMiddleware.js       # Role-based access control (authorize)
│   │   └── errorMiddleware.js      # Central 404 & Mongoose error handling
│   ├── models/                     # User, Station, Order, Transaction, Notification
│   ├── routes/                     # Express routers with role guards
│   ├── tests/api.test.js           # Automated API & workflow integration tests
│   ├── app.js                      # Express app setup (exportable for tests)
│   ├── server.js                   # DB connection & HTTP server bootstrap
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/             # Landing sections, ProtectedRoute, dashboard widgets
│   │   ├── config/api.js           # Central API base URL configuration
│   │   ├── context/AuthContext.jsx # Auth state provider
│   │   └── pages/                  # Customer, Seller, and Delivery Partner pages
│   ├── eslint.config.js
│   └── .env.example
├── .gitignore
└── README.md
```

### Core API Endpoints

| Domain | Endpoints | Access |
| :--- | :--- | :--- |
| **Health** | `GET /api/health` | Public |
| **Auth** | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/google`, `PUT /api/auth/profile`, `PUT /api/auth/update-password` | Public / Authenticated |
| **Stations** | `GET /api/stations/nearby`, `POST /api/stations`, `GET /api/stations/seller`, `PATCH /api/stations/:id`, `DELETE /api/stations/:id` | Authenticated / `seller` |
| **Orders** | `POST /api/orders`, `GET /api/orders`, `GET /api/orders/station/:stationId`, `PATCH /api/orders/:id/status`, `PATCH /api/orders/:id/assign`, `GET /api/orders/delivery-tasks`, `PATCH /api/orders/:id/delivery-status`, `GET /api/orders/seller-earnings` | `customer` / `seller` / `delivery_man` |
| **Seller** | `GET /api/seller/earnings`, `GET /api/seller/delivery-men`, `POST /api/seller/delivery-men`, `DELETE /api/seller/delivery-men/:id` | `seller` |
| **Wallet** | `GET /api/wallet`, `POST /api/wallet/create-payment-intent`, `POST /api/wallet/verify-payment` | Authenticated |
| **Notifications** | `GET /api/notifications`, `PATCH /api/notifications/:id/read` | Authenticated |
| **Utility** | `GET /api/utility/geocode` | Public |

---

## Setup and Installation

### Prerequisites
- Node.js `v18+` (tested on `v24.15.0`)
- MongoDB running locally (default `mongodb://localhost:27017`) or a MongoDB Atlas URI
- Optional: Google OAuth Client ID and Razorpay Test API Keys

### 1. Clone the Repository
```bash
git clone https://github.com/ayushfr88/FuelHelper.git
cd FuelHelper
```

### 2. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```
Update `backend/.env` with your values:
```env
MONGO_URI=mongodb://localhost:27017/fuelhelper
PORT=5000
GOOGLE_CLIENT_ID=your_google_client_id
JWT_SECRET=your_jwt_secret_key
RAZORPAY_KEY_ID=your_razorpay_key_id
RAZORPAY_KEY_SECRET=your_razorpay_key_secret
```

### 3. Frontend Setup
```bash
cd ../frontend
npm install
cp .env.example .env
```
Update `frontend/.env` with your values:
```env
VITE_GOOGLE_CLIENT_ID=your_google_client_id
VITE_API_BASE_URL=http://localhost:5000
VITE_RAZORPAY_KEY_ID=your_razorpay_key_id
```

---

## Running the Application

### Start Backend API (`http://localhost:5000`)
```bash
cd backend
npm run dev
```

### Start Frontend App (`http://localhost:5173`)
```bash
cd frontend
npm run dev
```

### Run Automated Tests & Checks
```bash
# Backend API & workflow integration tests (uses isolated fuelhelper_test DB)
cd backend
npm test

# Frontend lint & production build
cd ../frontend
npm run lint
npm run build
```

---

## Testing, Debugging & Known Limitations

### Automated Test Coverage ([backend/tests/api.test.js](backend/tests/api.test.js))
- Health & 404 JSON error handling
- Signup validation (email format, password length, preventing self-registration as `delivery_man`)
- Role-based authorization (`401` unauthenticated, `403` wrong role)
- Station validation & MongoDB `$geoNear` nearby search
- Full order lifecycle (insufficient wallet guard, EV/fuel order creation with `deliveryAddress`, Repeat Order fields, delivery staff registration/assignment/removal, status progression, seller earnings)
- Malformed ObjectId `400` handling & Razorpay HMAC SHA-256 signature verification

### Known Limitations
1. **Real-Time Updates via Polling**: Order rejection checks (`5s`) and notifications (`30s`) use HTTP polling rather than WebSockets/SSE.
2. **Wallet vs. Cash Settlement**: Digital wallet orders transfer funds atomically from customer `walletBalance` to seller `walletBalance`; cash-on-delivery orders mark `paymentStatus: 'paid'` and count toward seller revenue analytics without incrementing the seller's digital `walletBalance`, and seller bank payouts are not yet integrated.
3. **Profile Images Stored as Base64**: User avatars are saved as base64 data URLs in MongoDB (`10mb` JSON limit) rather than cloud object storage (e.g., S3/Cloudinary).
4. **External Service Dependencies**: Reverse geocoding depends on OpenStreetMap Nominatim rate limits, and wallet top-ups require Razorpay test/live keys.
5. **No Automated Frontend E2E Tests**: Automated tests currently cover backend APIs and business logic; frontend UI workflows were verified via ESLint, production build, and manual checks.

---

## Screenshots & Demonstration

> **TODO before submission:** Add screenshots of the Landing Page, Customer Dashboard, Seller Station/Orders view, and Delivery Partner view (or a link to a short demo video) here.

- Demo Video / Live Link: `[Add link if applicable]`

---

## AI Development Experience — Code0

> **Note:** Use the **Code0 VS Code Extension** (`frigga.code0`) directly on this workspace to run and verify 3–5 activities below, then replace each `[Pending verification]` block with your actual observations and outcomes before submitting.

### Activity 1: Codebase Architecture & Role-Based Security Review
- **How Code0 was used:** `[Pending verification — open backend/app.js, backend/middleware/roleMiddleware.js, and backend/routes/orderRoutes.js in VS Code and ask Code0 to explain and review the RBAC flow]`
- **What was independently verified:** `[Record what you checked via route responses / 401 & 403 tests]`
- **Final outcome:** `[Summarize final verified state]`

### Activity 2: Order Lifecycle & Delivery Address Flow Debugging
- **How Code0 was used:** `[Pending verification — inspect Order.js, OrderController.js, OrderModal.jsx, and DeliveryManDashboard.jsx with Code0]`
- **What was independently verified:** `[Record your test of placing an order with deliveryAddress and viewing it on DeliveryManDashboard]`
- **Final outcome:** `[Summarize final verified state]`

### Activity 3: Payment Signature & Wallet Settlement Verification
- **How Code0 was used:** `[Pending verification — review walletController.js and settleOrderPayment in OrderController.js with Code0]`
- **What was independently verified:** `[Record your verification of insufficient wallet balance rejection and HMAC test]`
- **Final outcome:** `[Summarize final verified state]`

### Activity 4: Writing & Validating Automated Backend Tests
- **How Code0 was used:** `[Pending verification — review backend/tests/api.test.js with Code0 and ask for edge-case review]`
- **What was independently verified:** `[Record running npm test and inspecting test output]`
- **Final outcome:** `[Summarize final verified state]`
