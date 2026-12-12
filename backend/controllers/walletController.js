const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Razorpay = require('razorpay');
const crypto = require('crypto');

let _razorpay = null;
let _customRazorpay = null;

function getRazorpay() {
    if (_customRazorpay) return _customRazorpay;
    if (_razorpay) return _razorpay;
    const key_id = process.env.RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in .env');
    }
    _razorpay = new Razorpay({ key_id, key_secret });
    return _razorpay;
}

exports._setRazorpayClient = (client) => {
    _customRazorpay = client || null;
};

/**
 * Verify Razorpay HMAC SHA-256 payment signature using constant-time comparison.
 */
function verifyRazorpaySignature(orderId, paymentId, signature, secret) {
    if (typeof orderId !== 'string' || typeof paymentId !== 'string' || typeof signature !== 'string' || typeof secret !== 'string') {
        return false;
    }
    const expected = crypto.createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

    const expectedBuf = Buffer.from(expected, 'utf8');
    const sigBuf = Buffer.from(signature, 'utf8');
    if (expectedBuf.length !== sigBuf.length) {
        return false;
    }
    return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

exports.verifyRazorpaySignature = verifyRazorpaySignature;

// @desc    Get current user's wallet balance
// @route   GET /api/wallet
// @access  Private
exports.getWalletBalance = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select('walletBalance');
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        res.json({ walletBalance: user.walletBalance });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Create Razorpay Order
// @route   POST /api/wallet/create-payment-intent
// @access  Private
exports.createPaymentIntent = async (req, res) => {
    try {
        const { amount } = req.body;
        const parsedAmount = parseFloat(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 100000) {
            return res.status(400).json({ message: 'Valid amount between ₹1 and ₹1,00,000 is required' });
        }

        const options = {
            amount: Math.round(parsedAmount * 100),
            currency: 'INR',
            receipt: `receipt_${Date.now()}`
        };

        const order = await getRazorpay().orders.create(options);

        await Transaction.create({
            userId: req.user.id,
            razorpayOrderId: order.id,
            amount: parsedAmount,
            currency: order.currency,
            status: 'created'
        });

        res.json({ orderId: order.id, amount: order.amount, currency: order.currency });
    } catch (err) {
        console.error('Error creating razorpay order:', err);
        res.status(500).json({ message: 'Server error creating payment order' });
    }
};

// @desc    Verify Razorpay Payment (idempotent & concurrency-safe)
// @route   POST /api/wallet/verify-payment
// @access  Private
exports.verifyPayment = async (req, res) => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            return res.status(400).json({ message: 'Missing payment verification parameters' });
        }

        const secret = process.env.RAZORPAY_KEY_SECRET;
        if (!secret) {
            return res.status(500).json({ message: 'Payment gateway configuration error' });
        }

        if (!verifyRazorpaySignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, secret)) {
            return res.status(400).json({ message: 'Transaction signature verification failed' });
        }

        const transaction = await Transaction.findOne({ razorpayOrderId: razorpay_order_id });
        if (!transaction) {
            return res.status(404).json({ message: 'Payment intent record not found' });
        }

        if (transaction.userId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Unauthorized payment verification' });
        }

        if (transaction.status === 'completed') {
            if (transaction.razorpayPaymentId && transaction.razorpayPaymentId !== razorpay_payment_id) {
                return res.status(409).json({ message: 'Order already verified with a different payment ID' });
            }
            const user = await User.findById(req.user.id);
            return res.json({
                message: 'Payment already processed',
                walletBalance: user ? user.walletBalance : 0,
                amountAdded: transaction.amount
            });
        }

        if (transaction.status === 'failed') {
            return res.status(400).json({ message: 'Payment transaction has failed' });
        }

        const reusedPayment = await Transaction.findOne({
            razorpayPaymentId: razorpay_payment_id,
            _id: { $ne: transaction._id }
        });
        if (reusedPayment) {
            return res.status(409).json({ message: 'Payment ID has already been used for another transaction' });
        }

        const razorpayClient = getRazorpay();
        const order = await razorpayClient.orders.fetch(razorpay_order_id);
        const payment = await razorpayClient.payments.fetch(razorpay_payment_id);

        const expectedPaise = Math.round(transaction.amount * 100);
        if (
            !order ||
            order.id !== razorpay_order_id ||
            order.currency !== transaction.currency ||
            order.amount !== expectedPaise
        ) {
            return res.status(400).json({ message: 'Razorpay order details do not match expected transaction' });
        }

        if (
            !payment ||
            payment.id !== razorpay_payment_id ||
            payment.order_id !== razorpay_order_id ||
            payment.currency !== transaction.currency ||
            payment.amount !== expectedPaise ||
            payment.status !== 'captured'
        ) {
            return res.status(400).json({ message: 'Razorpay payment is not valid or not captured' });
        }

        let claimed = null;
        try {
            claimed = await Transaction.findOneAndUpdate(
                {
                    _id: transaction._id,
                    userId: req.user.id,
                    status: 'created'
                },
                {
                    $set: {
                        status: 'processing',
                        razorpayPaymentId: razorpay_payment_id
                    }
                },
                { new: true }
            );
        } catch (claimErr) {
            if (claimErr.code === 11000) {
                return res.status(409).json({ message: 'Payment verification already processed or in progress' });
            }
            throw claimErr;
        }

        if (!claimed) {
            const latest = await Transaction.findById(transaction._id);
            if (latest && latest.status === 'completed' && latest.razorpayPaymentId === razorpay_payment_id) {
                const user = await User.findById(req.user.id);
                return res.json({
                    message: 'Payment already processed',
                    walletBalance: user ? user.walletBalance : 0,
                    amountAdded: latest.amount
                });
            }
            return res.status(409).json({ message: 'Payment verification is already in progress' });
        }

        const amountAdded = Math.round(order.amount) / 100;
        let updatedUser = null;
        try {
            updatedUser = await User.findByIdAndUpdate(
                req.user.id,
                { $inc: { walletBalance: amountAdded } },
                { new: true }
            );

            if (!updatedUser) {
                await Transaction.findByIdAndUpdate(claimed._id, {
                    $set: { status: 'created', razorpayPaymentId: null }
                });
                return res.status(404).json({ message: 'User not found' });
            }

            await Transaction.findByIdAndUpdate(claimed._id, {
                $set: { status: 'completed', razorpayPaymentId: razorpay_payment_id }
            });

            return res.json({
                message: 'Payment successful',
                walletBalance: updatedUser.walletBalance,
                amountAdded
            });
        } catch (creditErr) {
            if (updatedUser) {
                await User.findByIdAndUpdate(req.user.id, {
                    $inc: { walletBalance: -amountAdded }
                }).catch(() => {});
            }
            await Transaction.findByIdAndUpdate(claimed._id, {
                $set: { status: 'created', razorpayPaymentId: null }
            }).catch(() => {});
            throw creditErr;
        }
    } catch (err) {
        console.error('Error verifying razorpay payment:', err);
        res.status(500).json({ message: 'Server error' });
    }
};
