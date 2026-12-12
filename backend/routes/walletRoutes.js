const express = require('express');
const router = express.Router();
const { getWalletBalance, createPaymentIntent, verifyPayment } = require('../controllers/walletController');
const auth = require('../middleware/authMiddleware');

router.get('/', auth, getWalletBalance);
router.post('/create-payment-intent', auth, createPaymentIntent);
router.post('/verify-payment', auth, verifyPayment);

module.exports = router;
