# FuelHelper

Full-stack on-demand fuel and EV charging delivery platform built with React, Vite, Node.js, Express, and MongoDB.

## Features
- **Customer Portal**: Discover nearby fuel and EV charging stations via geolocation, place orders, manage a digital wallet (Razorpay), track deliveries, and receive real-time notifications.
- **Seller Portal**: Manage stations and pricing, accept/reject orders, track per-station revenue, and manage delivery personnel.
- **Delivery Partner Portal**: View assigned delivery tasks and update delivery statuses through completion.

## Setup & Running Locally

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Update .env with your MongoDB URI, JWT secret, Google OAuth & Razorpay keys
npm run dev
```

### 2. Frontend
```bash
cd frontend
npm install
cp .env.example .env
# Update .env with your Google Client ID and backend API URL
npm run dev
```
