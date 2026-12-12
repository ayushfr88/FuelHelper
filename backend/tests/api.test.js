const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const app = require('../app');
const Station = require('../models/Station');
const Transaction = require('../models/Transaction');
const User = require('../models/User');
const authController = require('../controllers/authController');
const walletController = require('../controllers/walletController');

const { verifyRazorpaySignature } = walletController;
const TEST_MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://localhost:27017/fuelhelper_test';

let server;
let baseUrl;

async function api(path, { method = 'GET', token, body, headers: extraHeaders = {} } = {}) {
    const headers = { ...extraHeaders };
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
    return { status: res.status, headers: res.headers, data };
}

describe('FuelHelper API & Workflow Tests', () => {
    let customerToken;
    let customerId;
    let sellerToken;
    let sellerId;
    let otherSellerToken;
    let deliveryToken;
    let deliveryManId;
    let secondDeliveryToken;
    let secondDeliveryManId;
    let otherSellerDriverId;
    let fuelStationId;
    let evStationId;
    let orderId;

    before(async () => {
        process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_fuelhelper';
        process.env.RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || 'rzp_test_unit_key';
        process.env.RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_unit_secret';
        process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
        process.env.CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

        await mongoose.connect(TEST_MONGO_URI);
        await mongoose.connection.dropDatabase();
        await Station.syncIndexes();
        await Transaction.syncIndexes();

        await new Promise((resolve) => {
            server = app.listen(0, () => {
                const { port } = server.address();
                baseUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
        });
    });

    afterEach(() => {
        authController._setGoogleTokenVerifier(null);
        walletController._setRazorpayClient(null);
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

    it('enforces CORS allowlist on preflight and regular requests', async () => {
        const allowedPreflight = await api('/api/health', {
            method: 'OPTIONS',
            headers: {
                Origin: 'http://localhost:5173',
                'Access-Control-Request-Method': 'POST',
                'Access-Control-Request-Headers': 'Content-Type,x-auth-token'
            }
        });
        assert.equal(allowedPreflight.status, 204);
        assert.equal(allowedPreflight.headers.get('access-control-allow-origin'), 'http://localhost:5173');

        const disallowedReq = await api('/api/health', {
            method: 'GET',
            headers: {
                Origin: 'https://untrusted-origin.example'
            }
        });
        assert.equal(disallowedReq.status, 200);
        assert.equal(disallowedReq.headers.get('access-control-allow-origin'), null);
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

    it('validates Google ID tokens and rejects invalid, wrong-audience, or unverified tokens', async () => {
        const missingCred = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: '   ' }
        });
        assert.equal(missingCred.status, 400);

        // Uses real OAuth2Client.verifyIdToken which must reject a malformed/invalid ID token
        const invalidRealToken = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: 'not.a.valid.google.jwt' }
        });
        assert.equal(invalidRealToken.status, 401);

        // Wrong audience
        authController._setGoogleTokenVerifier(async () => ({
            aud: 'wrong-client-id',
            email: 'oauth@test.com',
            email_verified: true,
            name: 'OAuth User'
        }));
        const wrongAud = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: 'mock-id-token' }
        });
        assert.equal(wrongAud.status, 401);

        // Unverified email claim
        authController._setGoogleTokenVerifier(async () => ({
            aud: process.env.GOOGLE_CLIENT_ID,
            email: 'unverified@test.com',
            email_verified: false,
            name: 'Unverified User'
        }));
        const unverified = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: 'mock-id-token' }
        });
        assert.equal(unverified.status, 401);

        // Valid verified token
        authController._setGoogleTokenVerifier(async () => ({
            aud: process.env.GOOGLE_CLIENT_ID,
            email: 'verified.oauth@test.com',
            email_verified: true,
            name: 'Verified Google User',
            picture: 'https://example.com/pic.png'
        }));
        const validGoogle = await api('/api/auth/google', {
            method: 'POST',
            body: { credential: 'mock-id-token' }
        });
        assert.equal(validGoogle.status, 200);
        assert.equal(validGoogle.data.user.email, 'verified.oauth@test.com');
        assert.equal(validGoogle.data.user.role, 'customer');
        assert.ok(validGoogle.data.token);
    });

    it('registers and logs in customer and seller accounts', async () => {
        const custRes = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Alice Customer', email: 'alice@test.com', password: 'password123', role: 'customer' }
        });
        assert.equal(custRes.status, 201);
        assert.ok(custRes.data.token);
        customerToken = custRes.data.token;
        customerId = custRes.data.user.id;

        const sellRes = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Bob Seller', email: 'bob@test.com', password: 'password123', role: 'seller' }
        });
        assert.equal(sellRes.status, 201);
        sellerToken = sellRes.data.token;
        sellerId = sellRes.data.user.id;

        const sell2Res = await api('/api/auth/signup', {
            method: 'POST',
            body: { name: 'Other Seller', email: 'other.seller@test.com', password: 'password123', role: 'seller' }
        });
        assert.equal(sell2Res.status, 201);
        otherSellerToken = sell2Res.data.token;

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

    it('rejects missing, empty, whitespace-only, and over-length delivery addresses', async () => {
        for (const badAddr of [undefined, '', '   \t\n  ', 'A'.repeat(301)]) {
            const res = await api('/api/orders', {
                method: 'POST',
                token: customerToken,
                body: {
                    stationId: fuelStationId,
                    fuelType: 'diesel',
                    quantity: 5,
                    useWallet: false,
                    deliveryAddress: badAddr
                }
            });
            assert.equal(res.status, 400);
        }
    });

    it('enforces order completion security, transition rules, reassignment, and delivery permissions', async () => {
        // Create cash order with padded address (must be trimmed)
        const evOrderRes = await api('/api/orders', {
            method: 'POST',
            token: customerToken,
            body: {
                stationId: evStationId,
                fuelType: 'ev',
                quantity: 15,
                useWallet: false,
                deliveryAddress: '  100 Feet Road, Indiranagar  '
            }
        });
        assert.equal(evOrderRes.status, 201);
        assert.equal(evOrderRes.data.totalPrice, 270);
        assert.equal(evOrderRes.data.deliveryAddress, '100 Feet Road, Indiranagar');
        orderId = evOrderRes.data._id;

        // Customer orders include station type & evPricePerKwh and trimmed deliveryAddress
        const userOrders = await api('/api/orders', { token: customerToken });
        assert.equal(userOrders.status, 200);
        assert.equal(userOrders.data[0].stationId.type, 'ev');
        assert.equal(userOrders.data[0].stationId.evPricePerKwh, 18);
        assert.equal(userOrders.data[0].deliveryAddress, '100 Feet Road, Indiranagar');

        // Seller registers two delivery partners, and another seller registers one
        const dm1Res = await api('/api/seller/delivery-men', {
            method: 'POST',
            token: sellerToken,
            body: { name: 'Charlie Driver', email: 'charlie@test.com', password: 'password123', phone: '9876543210' }
        });
        assert.equal(dm1Res.status, 201);
        deliveryManId = dm1Res.data._id;
        deliveryToken = (await api('/api/auth/login', {
            method: 'POST',
            body: { email: 'charlie@test.com', password: 'password123' }
        })).data.token;

        const dm2Res = await api('/api/seller/delivery-men', {
            method: 'POST',
            token: sellerToken,
            body: { name: 'Dana Driver', email: 'dana@test.com', password: 'password123', phone: '9876543211' }
        });
        assert.equal(dm2Res.status, 201);
        secondDeliveryManId = dm2Res.data._id;
        secondDeliveryToken = (await api('/api/auth/login', {
            method: 'POST',
            body: { email: 'dana@test.com', password: 'password123' }
        })).data.token;

        const otherDmRes = await api('/api/seller/delivery-men', {
            method: 'POST',
            token: otherSellerToken,
            body: { name: 'Other Driver', email: 'other.driver@test.com', password: 'password123', phone: '9999999999' }
        });
        assert.equal(otherDmRes.status, 201);
        otherSellerDriverId = otherDmRes.data._id;

        // Seller CANNOT complete pending order directly
        const directCompletePending = await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'completed' }
        });
        assert.equal(directCompletePending.status, 403);

        // Seller accepts order
        const acceptRes = await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'accepted' }
        });
        assert.equal(acceptRes.status, 200);
        assert.equal(acceptRes.data.customerId.name, 'Alice Customer');

        // Seller CANNOT skip to completed or move backward to pending/rejected after accepting
        assert.equal((await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'completed' }
        })).status, 403);
        assert.equal((await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'pending' }
        })).status, 400);
        assert.equal((await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'rejected' }
        })).status, 400);

        // Seller CANNOT assign another seller's delivery partner
        const crossSellerAssign = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId: otherSellerDriverId }
        });
        assert.equal(crossSellerAssign.status, 403);

        // Assign first delivery partner
        const assignRes = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId }
        });
        assert.equal(assignRes.status, 200);
        assert.equal(assignRes.data.deliveryManId.name, 'Charlie Driver');

        // Reassign without explicit reassign=true is blocked
        const accidentalReassign = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId: secondDeliveryManId }
        });
        assert.equal(accidentalReassign.status, 409);

        // Explicit safe reassignment before pickup succeeds
        const validReassign = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId: secondDeliveryManId, reassign: true }
        });
        assert.equal(validReassign.status, 200);
        assert.equal(validReassign.data.deliveryManId.name, 'Dana Driver');

        // Previous driver (Charlie) can NO LONGER see or update the reassigned order
        const charlieTasks = await api('/api/orders/delivery-tasks', { token: deliveryToken });
        assert.equal(charlieTasks.status, 200);
        assert.equal(charlieTasks.data.length, 0);

        const charlieUpdateAttempt = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: deliveryToken,
            body: { deliveryStatus: 'out_for_delivery' }
        });
        assert.equal(charlieUpdateAttempt.status, 403);

        // Assigned driver (Dana) sees deliveryAddress
        const danaTasks = await api('/api/orders/delivery-tasks', { token: secondDeliveryToken });
        assert.equal(danaTasks.status, 200);
        assert.equal(danaTasks.data.length, 1);
        assert.equal(danaTasks.data[0].deliveryAddress, '100 Feet Road, Indiranagar');

        // Dana CANNOT skip out_for_delivery straight to delivered
        const skipToDelivered = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'delivered' }
        });
        assert.equal(skipToDelivered.status, 400);

        // Dana starts delivery
        const outRes = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'out_for_delivery' }
        });
        assert.equal(outRes.status, 200);
        assert.equal(outRes.data.deliveryStatus, 'out_for_delivery');

        // Seller CANNOT reassign once out_for_delivery
        const reassignAfterStart = await api(`/api/orders/${orderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId, reassign: true }
        });
        assert.equal(reassignAfterStart.status, 409);

        // Dana CANNOT move backward from out_for_delivery to assigned
        const backwardDelivery = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'assigned' }
        });
        assert.equal(backwardDelivery.status, 400);

        // Dana marks delivered -> completes order & settles cash payment
        const delivRes = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'delivered' }
        });
        assert.equal(delivRes.status, 200);
        assert.equal(delivRes.data.status, 'completed');
        assert.equal(delivRes.data.deliveryStatus, 'delivered');
        assert.equal(delivRes.data.paymentStatus, 'paid');

        // Duplicate delivery completion is rejected
        const duplicateDeliver = await api(`/api/orders/${orderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'delivered' }
        });
        assert.equal(duplicateDeliver.status, 400);

        // Completed order cannot be modified by seller
        const modifyCompleted = await api(`/api/orders/${orderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'cancelled' }
        });
        assert.equal(modifyCompleted.status, 400);

        // Seller earnings reflect completed order
        const earningsRes = await api('/api/seller/earnings', { token: sellerToken });
        assert.equal(earningsRes.status, 200);
        assert.equal(earningsRes.data.totalEarnings, 270);
        assert.equal(earningsRes.data.totalOrders, 1);

        // Seller removes unused delivery partner Charlie
        const removeDm = await api(`/api/seller/delivery-men/${deliveryManId}`, {
            method: 'DELETE',
            token: sellerToken
        });
        assert.equal(removeDm.status, 200);
    });

    it('prevents duplicate and concurrent Razorpay wallet credits', async () => {
        const secret = process.env.RAZORPAY_KEY_SECRET;
        const mockOrderId = 'order_mock_1001';
        const mockPaymentId = 'pay_mock_1001';

        walletController._setRazorpayClient({
            orders: {
                create: async ({ amount, currency }) => ({ id: mockOrderId, amount, currency }),
                fetch: async (id) => ({ id, amount: 50000, currency: 'INR' })
            },
            payments: {
                fetch: async (id) => {
                    await new Promise((r) => setTimeout(r, 20));
                    return { id, order_id: mockOrderId, amount: 50000, currency: 'INR', status: 'captured' };
                }
            }
        });

        const intentRes = await api('/api/wallet/create-payment-intent', {
            method: 'POST',
            token: customerToken,
            body: { amount: 500 }
        });
        assert.equal(intentRes.status, 200);
        assert.equal(intentRes.data.orderId, mockOrderId);

        const sig = crypto.createHmac('sha256', secret)
            .update(`${mockOrderId}|${mockPaymentId}`)
            .digest('hex');

        // Concurrent verification requests for the same Razorpay payment
        const [r1, r2, r3] = await Promise.all([
            api('/api/wallet/verify-payment', {
                method: 'POST',
                token: customerToken,
                body: { razorpay_order_id: mockOrderId, razorpay_payment_id: mockPaymentId, razorpay_signature: sig }
            }),
            api('/api/wallet/verify-payment', {
                method: 'POST',
                token: customerToken,
                body: { razorpay_order_id: mockOrderId, razorpay_payment_id: mockPaymentId, razorpay_signature: sig }
            }),
            api('/api/wallet/verify-payment', {
                method: 'POST',
                token: customerToken,
                body: { razorpay_order_id: mockOrderId, razorpay_payment_id: mockPaymentId, razorpay_signature: sig }
            })
        ]);

        const successes = [r1, r2, r3].filter((r) => r.status === 200);
        assert.ok(successes.length >= 1);

        // Sequential duplicate verification must be idempotent without crediting again
        const dupVerify = await api('/api/wallet/verify-payment', {
            method: 'POST',
            token: customerToken,
            body: { razorpay_order_id: mockOrderId, razorpay_payment_id: mockPaymentId, razorpay_signature: sig }
        });
        assert.equal(dupVerify.status, 200);
        assert.equal(dupVerify.data.message, 'Payment already processed');

        const customer = await User.findById(customerId);
        assert.equal(customer.walletBalance, 500);
    });

    it('settles wallet orders once even under concurrent completion requests', async () => {
        // Place a ₹450 wallet order (customer currently has ₹500)
        const walletOrderRes = await api('/api/orders', {
            method: 'POST',
            token: customerToken,
            body: {
                stationId: fuelStationId,
                fuelType: 'diesel',
                quantity: 5,
                useWallet: true,
                deliveryAddress: 'Wallet Settlement Street 42'
            }
        });
        assert.equal(walletOrderRes.status, 201);
        const walletOrderId = walletOrderRes.data._id;

        await api(`/api/orders/${walletOrderId}/status`, {
            method: 'PATCH',
            token: sellerToken,
            body: { status: 'accepted' }
        });
        await api(`/api/orders/${walletOrderId}/assign`, {
            method: 'PATCH',
            token: sellerToken,
            body: { deliveryManId: secondDeliveryManId }
        });
        await api(`/api/orders/${walletOrderId}/delivery-status`, {
            method: 'PATCH',
            token: secondDeliveryToken,
            body: { deliveryStatus: 'out_for_delivery' }
        });

        const sellerBefore = (await User.findById(sellerId)).walletBalance;
        const customerBefore = (await User.findById(customerId)).walletBalance;
        assert.equal(customerBefore, 500);

        // Concurrent completion calls
        const [d1, d2] = await Promise.all([
            api(`/api/orders/${walletOrderId}/delivery-status`, {
                method: 'PATCH',
                token: secondDeliveryToken,
                body: { deliveryStatus: 'delivered' }
            }),
            api(`/api/orders/${walletOrderId}/delivery-status`, {
                method: 'PATCH',
                token: secondDeliveryToken,
                body: { deliveryStatus: 'delivered' }
            })
        ]);

        const statuses = [d1.status, d2.status].sort((a, b) => a - b);
        assert.deepEqual(statuses, [200, 409]);

        const customerAfter = (await User.findById(customerId)).walletBalance;
        const sellerAfter = (await User.findById(sellerId)).walletBalance;

        // Customer debited exactly once (500 - 450 = 50), seller credited exactly once (+450)
        assert.equal(customerAfter, 50);
        assert.equal(sellerAfter, sellerBefore + 450);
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
