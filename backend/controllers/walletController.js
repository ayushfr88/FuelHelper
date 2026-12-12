const User = require('../models/User');
const Transaction = require('../models/Transaction');
const Razorpay = require('razorpay');
const crypto = require('crypto');

// Lazy-initialize Razorpay so a missing .env key produces a clear per-request
// error instead of crashing the whole server on startup.
let _razorpay = null;
function getRazorpay() {
    if (_razorpay) return _razorpay;
    const key_id = process.env.RAZORPAY_KEY_ID;
    const key_secret = process.env.RAZORPAY_KEY_SECRET;
    if (!key_id || !key_secret) {
        throw new Error('RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be set in .env');
    }
    _razorpay = new Razorpay({ key_id, key_secret });
    return _razorpay;
}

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
        res.status(500).send('Server Error');
    }
};

// @desc    Create Razorpay Order
// @route   POST /api/wallet/create-payment-intent
// @access  Private
exports.createPaymentIntent = async (req, res) => {
    try {
        const { amount } = req.body;
        const parsedAmount = parseFloat(amount);
        if (!parsedAmount || isNaN(parsedAmount) || parsedAmount <= 0) {
            return res.status(400).json({ message: 'Valid amount is required' });
        }

        const options = {
            amount: Math.round(parsedAmount * 100), // amount in paise
            currency: 'INR',
            receipt: 'receipt_' + Date.now()
        };

        const order = await getRazorpay().orders.create(options);

        // Persist transaction record tying order to the authenticated user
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

// @desc    Verify Razorpay Payment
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

        // Verify cryptographic signature
        const shasum = crypto.createHmac('sha256', secret);
        shasum.update(`${razorpay_order_id}|${razorpay_payment_id}`);
        const digest = shasum.digest('hex');

        if (digest !== razorpay_signature) {
            return res.status(400).json({ message: 'Transaction not legit!' });
        }

        // Look up the transaction record tied to this order
        const transaction = await Transaction.findOne({ razorpayOrderId: razorpay_order_id });
        if (!transaction) {
            return res.status(404).json({ message: 'Payment intent record not found' });
        }

        // Ensure current user is the owner of the payment
        if (transaction.userId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Unauthorized payment verification' });
        }

        // Idempotency check: if already completed, do not credit twice
        if (transaction.status === 'completed') {
            const user = await User.findById(req.user.id);
            return res.json({
                message: 'Payment already processed',
                walletBalance: user ? user.walletBalance : 0,
                amountAdded: transaction.amount
            });
        }

        // Fetch Razorpay order to confirm amount
        const order = await getRazorpay().orders.fetch(razorpay_order_id);
        const amountAdded = order.amount / 100;

        // Atomically update user wallet balance
        const updatedUser = await User.findByIdAndUpdate(
            req.user.id,
            { $inc: { walletBalance: amountAdded } },
            { new: true }
        );

        if (!updatedUser) {
            return res.status(404).json({ message: 'User not found' });
        }

        // Update transaction status
        transaction.status = 'completed';
        transaction.razorpayPaymentId = razorpay_payment_id;
        await transaction.save();

        res.json({
            message: 'Payment successful',
            walletBalance: updatedUser.walletBalance,
            amountAdded
        });
    } catch (err) {
        console.error('Error verifying razorpay payment:', err);
        res.status(500).json({ message: 'Server error' });
    }
};
