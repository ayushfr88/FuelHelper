const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const app = require('../app');
const Station = require('../models/Station');
const { verifyRazorpaySignature } = require('../controllers/walletController');

const TEST_MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://localhost:27017/fuelhelper_test';

let server;
let baseUrl;

async function api(path, { method = 'GET', token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['x-auth-token'] = token;

    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        data = text;
    }
    return { status: res.status, data };
}

describe('FuelHelper API & Workflow Tests', () => {
    let customerToken;
    let sellerToken;
    let deliveryToken;
    let deliveryManId;
    let fuelStationId;
    let evStationId;
    let orderId;

    before(async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_fuelhelper';
        await mongoose.connect(TEST_MONGO_URI);
        await mongoose.connection.dropDatabase();
        await Station.syncIndexes();

        await new Promise((resolve) => {
            server = app.listen(0, () => {
                const { port } = server.address();
                baseUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
        });
    });

    after(async () => {
        if (mongoose.connection.readyState === 1) {
            await mongoose.connection.dropDatabase();
            await mongoose.disconnect();
        }
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it('health endpoint and 404 handler respond with expected payloads', async () => {
        const health = await api('/api/health');
        assert.equal(health.status, 200);
        assert.equal(health.data.status, 'ok');

        const missing = await api('/api/does-not-exist');
        assert.equal(missing.status, 404);
        assert.match(missing.data.message, /Route not found/);
    });

    it('enforces signup validation and blocks self-registration as delivery_man', async () => {
        const badEmail = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Bad', email: 'not-an-email', password: 'password123' }
        });
        assert.equal(badEmail.status, 400);

        const shortPass = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Short', email: 'short@test.com', password: '123' }
        });
        assert.equal(shortPass.status, 400);

        const privEsc = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Hacker', email: 'hack@test.com', password: 'password123', role: 'delivery_man' }
        });
        assert.equal(privEsc.status, 400);
    });

    it('registers and logs in customer and seller accounts', async () => {
        const custRes = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Alice Customer', email: 'alice@test.com', password: 'password123', role: 'customer' }
        });
        assert.equal(custRes.status, 201);
        assert.ok(custRes.data.token);
        customerToken = custRes.data.token;

        const sellRes = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Bob Seller', email: 'bob@test.com', password: 'password123', role: 'seller' }
        });
        assert.equal(sellRes.status, 201);
        sellerToken = sellRes.data.token;

        const loginRes = await api('/api/auth/login', {
            method: 'POST',
            body: { email: 'ALICE@test.com', password: 'password123' }
        });
        assert.equal(loginRes.status, 200);
        assert.equal(loginRes.data.user.email, 'alice@test.com');
    });

    it('enforces role-based authorization and creates fuel & EV stations', async () => {
        const noAuth = await api('/api/stations/seller');
        assert.equal(noAuth.status, 401);

        const forbidden = await api('/api/stations', {
            method: 'POST',
            token: customerToken,
            body: {
                stationName: 'Unauthorized',
                address: 'Nowhere',
                location: { type: 'Point', coordinates: [77.5946, 12.9716] },
                dieselPrice: 90,
                petrolPrice: 100
            }
        });
        assert.equal(forbidden.status, 403);

        const badPrice = await api('/api/stations', {
            method: 'POST',
            token: sellerToken,
            body: {
                stationName: 'Bad Price Station',
                address: 'Bangalore',
                location: { type: 'Point', coordinates: [77.5946, 12.9716] },
                dieselPrice: -10,
                petrolPrice: 100
            }
        });
        assert.equal(badPrice.status, 400);

        const fuelRes = await api('/api/stations', {
            method: 'POST',
            token: sellerToken,
            body: {
                stationName: 'GreenFuel Hub',
                address: 'MG Road, Bangalore',
                location: { type: 'Point', coordinates: [77.5946, 12.9716] },
                type: 'fuel',
                dieselPrice: 90,
                petrolPrice: 102
            }
        });
        assert.equal(fuelRes.status, 201);
        fuelStationId = fuelRes.data._id;

        const evRes = await api('/api/stations', {
            method: 'POST',
            token: sellerToken,
            body: {
                stationName: 'VoltCharge Van',
                address: 'Indiranagar, Bangalore',
                location: { type: 'Point', coordinates: [77.6408, 12.9784] },
                type: 'ev',
                evPricePerKwh: 18
            }
        });
        assert.equal(evRes.status, 201);
        evStationId = evRes.data._id;

        const nearby = await api('/api/stations/nearby?lat=12.9716&lng=77.5946&dist=10', {
            token: customerToken
        });
        assert.equal(nearby.status, 200);
        assert.equal(nearby.data.length, 2);
    });

    it('runs end-to-end order, delivery assignment, completion, and repeat-order fields', async () => {
        // Wallet insufficient balance check
        const walletOrderFail = await api('/api/orders', {
            method: 'POST',
            token: customerToken,
            body: {
                stationId: fuelStationId,
                fuelType: 'diesel',
                quantity: 10,
                useWallet: true,
                deliveryAddress: 'Tech Park Gate 2'
            }
        });
        assert.equal(walletOrderFail.status, 400);
        assert.match(walletOrderFail.data.message, /Insufficient wallet balance/);

        // Create valid EV order with deliveryAddress
        const evOrderRes = await api('/api/orders', {
            method: 'POST',
            token: customerToken,
            body: {
                stationId: evStationId,
                fuelType: 'ev',
                quantity: 15,
                useWallet: false,
                deliveryAddress: '100 Feet Road, Indiranagar'
            }
        });
        assert.equal(evOrderRes.status, 201);
        assert.equal(evOrderRes.data.totalPrice, 270);
        assert.equal(evOrderRes.data.deliveryAddress, '100 Feet Road, Indiranagar');
        orderId = evOrderRes.data._id;

        // Customer orders include station type & evPricePerKwh for Repeat Order
        const userOrders = await api('/api/orders', { token: customerToken });
        assert.equal(userOrders.status, 200);
        assert.equal(userOrders.data[0].stationId.type, 'ev');
        assert.equal(userOrders.data[0].stationId.evPricePerKwh, 18);

        // Seller registers delivery partner
        const dmRes = await api('/api/seller/delivery-men', {
            method: 'POST',
            token: sellerToken,
            body: {
                name: 'Charlie Driver',
                email: 'charlie@test.com',
                password: 'password123',
                phone: '9876543210'
            }
        });
        assert.equal(dmRes.status, 201);
        deliveryManId = dmRes.data._id;

        const dmLogin = await api('/api/auth/login', {
            method: 'POST',
            body: { email: 'charlie@test.com', password: 'password123' }
        });
        deliveryToken = dmLogin.data.token;

        // Seller accepts order (response keeps populated customerId)
        const acceptRes = await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'accepted' }
        });
        assert.equal(acceptRes.status, 200);
        assert.equal(acceptRes.data.customerId.name, 'Alice Customer');

        // Seller assigns delivery partner
        const assignRes = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId }
        });
        assert.equal(assignRes.status, 200);
        assert.equal(assignRes.data.deliveryManId.name, 'Charlie Driver');

        // Delivery partner fetches tasks and delivers
        const tasksRes = await api('/api/orders/delivery-tasks', { token: deliveryToken });
        assert.equal(tasksRes.status, 200);
        assert.equal(tasksRes.data.length, 1);
        assert.equal(tasksRes.data[0].deliveryAddress, '100 Feet Road, Indiranagar');

        const outRes = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: deliveryToken,
            body: { deliveryStatus: 'out_for_delivery' }
        });
        assert.equal(outRes.status, 200);

        const delivRes = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: deliveryToken,
            body: { deliveryStatus: 'delivered' }
        });
        assert.equal(delivRes.status, 200);
        assert.equal(delivRes.data.status, 'completed');
        assert.equal(delivRes.data.paymentStatus, 'paid');

        // Seller earnings reflect completed order
        const earningsRes = await api('/api/seller/earnings', { token: sellerToken });
        assert.equal(earningsRes.status, 200);
        assert.equal(earningsRes.data.totalEarnings, 270);
        assert.equal(earningsRes.data.totalOrders, 1);

        // Seller removes delivery partner after completion
        const removeDm = await api(`/api/seller/delivery-men/${deliveryManId}`, {
            method: 'DELETE',
            token: sellerToken
        });
        assert.equal(removeDm.status, 200);
    });

    it('returns 400 on malformed ObjectId and verifies Razorpay HMAC signatures', async () => {
        const badId = await api('/api/orders/station/not-a-valid-id', { token: sellerToken });
        assert.equal(badId.status, 400);

        const secret = 'razorpay_test_secret';
        const order = 'order_123';
        const payment = 'pay_456';
        const validSig = crypto.createHmac('sha256', secret).update(`${order}|${payment}`).digest('hex');

        assert.equal(verifyRazorpaySignature(order, payment, validSig, secret), true);
        assert.equal(verifyRazorpaySignature(order, payment, 'tampered_sig', secret), false);
    });
});
