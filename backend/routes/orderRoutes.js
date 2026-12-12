const express = require('express');
const router = express.Router();
const {
    createOrder,
    getUserOrders,
    getStationOrders,
    updateOrderStatus,
    assignDeliveryMan,
    updateDeliveryStatus,
    getDeliveryTasks,
    getSellerEarnings
} = require('../controllers/OrderController');
const auth = require('../middleware/authMiddleware');
const authorize = require('../middleware/roleMiddleware');

router.post('/', auth, authorize('customer'), createOrder);
router.get('/', auth, getUserOrders);
router.get('/delivery-tasks', auth, authorize('delivery_man'), getDeliveryTasks);
router.get('/station/:stationId', auth, authorize('seller'), getStationOrders);
router.get('/seller-earnings', auth, authorize('seller'), getSellerEarnings);
router.patch('/:id/status', auth, authorize('seller'), updateOrderStatus);
router.patch('/:id/assign', auth, authorize('seller'), assignDeliveryMan);
router.patch('/:id/delivery-status', auth, authorize('delivery_man'), updateDeliveryStatus);

module.exports = router;
