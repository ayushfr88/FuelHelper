const express = require('express');
const router = express.Router();
const { getEarnings, registerDeliveryMan, getDeliveryMen, removeDeliveryMan } = require('../controllers/sellerController');
const auth = require('../middleware/authMiddleware');
const authorize = require('../middleware/roleMiddleware');

router.get('/earnings', auth, authorize('seller'), getEarnings);
router.post('/delivery-men', auth, authorize('seller'), registerDeliveryMan);
router.get('/delivery-men', auth, authorize('seller'), getDeliveryMen);
router.delete('/delivery-men/:id', auth, authorize('seller'), removeDeliveryMan);

module.exports = router;
