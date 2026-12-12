const Order = require('../models/Order');
const Station = require('../models/Station');
const mongoose = require('mongoose');

// @desc    Get seller earnings
// @route   GET /api/seller/earnings
// @access  Private (Seller only)
exports.getEarnings = async (req, res) => {
    try {
        if (req.user.role !== 'seller') {
            return res.status(403).json({ message: 'Not authorized' });
        }

        const sellerId = req.user.id;

        // Aggregate earnings for this seller from completed & paid orders
        const stats = await Order.aggregate([
            {
                $match: {
                    sellerId: new mongoose.Types.ObjectId(sellerId),
                    status: 'completed',
                    paymentStatus: 'paid'
                }
            },
            {
                $group: {
                    _id: '$stationId',
                    totalEarnings: { $sum: '$totalPrice' },
                    totalOrders: { $sum: 1 }
                }
            }
        ]);

        // Get total earnings and total orders across all stations
        const totalEarnings = stats.reduce((acc, curr) => acc + curr.totalEarnings, 0);
        const totalOrders = stats.reduce((acc, curr) => acc + curr.totalOrders, 0);

        // Fetch station names to populate the breakdown
        // We'll map the stationIds from stats to station names
        // But some stations might have 0 orders, so we should fetch all seller stations first maybe?
        // For now, let's just populate the ones with orders or maybe a better approach is:

        // 1. Fetch all stations for this seller
        const stations = await Station.find({ sellerId });

        // 2. Map stats to stations
        const stationBreakdown = stations.map(station => {
            const stationStat = stats.find(s => s._id && s._id.toString() === station._id.toString());
            return {
                stationId: station._id,
                stationName: station.stationName,
                earnings: stationStat ? stationStat.totalEarnings : 0,
                ordersCount: stationStat ? stationStat.totalOrders : 0
            };
        });

        res.json({
            totalEarnings,
            totalOrders,
            stationBreakdown
        });

    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Register a new delivery man
// @route   POST /api/seller/delivery-men
// @access  Private (Seller only)
exports.registerDeliveryMan = async (req, res) => {
    try {
        const { name, email, password, phone } = req.body;
        const User = require('../models/User');

        if (req.user.role !== 'seller') {
            return res.status(403).json({ message: 'Not authorized' });
        }

        if (!name || !email || !password) {
            return res.status(400).json({ message: 'Name, email, and password are required' });
        }

        let user = await User.findOne({ email });
        if (user) {
            return res.status(400).json({ message: 'User already exists' });
        }

        user = new User({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
            phone: phone ? phone.trim() : '',
            role: 'delivery_man',
            sellerId: req.user.id
        });

        await user.save();

        res.status(201).json({
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get all delivery men for a seller
// @route   GET /api/seller/delivery-men
// @access  Private (Seller only)
exports.getDeliveryMen = async (req, res) => {
    try {
        const User = require('../models/User');
        if (req.user.role !== 'seller') {
            return res.status(403).json({ message: 'Not authorized' });
        }

        const deliveryMen = await User.find({ sellerId: req.user.id, role: 'delivery_man' })
            .select('-password');

        res.json(deliveryMen);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};
