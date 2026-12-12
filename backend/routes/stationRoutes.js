const express = require('express');
const router = express.Router();
const { addStation, getNearbyStations, getSellerStations, updateStation, deleteStation } = require('../controllers/stationController');
const auth = require('../middleware/authMiddleware');
const authorize = require('../middleware/roleMiddleware');

router.post('/', auth, authorize('seller'), addStation);
router.get('/nearby', auth, getNearbyStations);
router.get('/seller', auth, authorize('seller'), getSellerStations);
router.patch('/:id', auth, authorize('seller'), updateStation);
router.delete('/:id', auth, authorize('seller'), deleteStation);

module.exports = router;
