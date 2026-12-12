const Order = require('../models/Order');
const Station = require('../models/Station');
const User = require('../models/User');
const mongoose = require('mongoose');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// @desc    Get seller earnings
// @route   GET /api/seller/earnings
// @access  Private (Seller only)
exports.getEarnings = async (req, res) => {
    try {
        const sellerId = req.user.id;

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

        const totalEarnings = stats.reduce((acc, curr) => acc + curr.totalEarnings, 0);
        const totalOrders = stats.reduce((acc, curr) => acc + curr.totalOrders, 0);

        const stations = await Station.find({ sellerId });

        const stationBreakdown = stations
            .filter((station) => {
                const hasOrders = stats.some((s) => s._id && s._id.toString() === station._id.toString());
                return !station.isDeleted || hasOrders;
            })
            .map((station) => {
                const stationStat = stats.find((s) => s._id && s._id.toString() === station._id.toString());
                return {
                    stationId: station._id,
                    stationName: station.isDeleted ? `${station.stationName} (Removed)` : station.stationName,
                    status: station.status || 'active',
                    isDeleted: Boolean(station.isDeleted),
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
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Register a new delivery man
// @route   POST /api/seller/delivery-men
// @access  Private (Seller only)
exports.registerDeliveryMan = async (req, res, next) => {
    try {
        const { name, email, password, phone } = req.body;

        if (!name || typeof name !== 'string' || !name.trim() || !email || !password) {
            return res.status(400).json({ message: 'Name, email, and password are required' });
        }

        if (name.trim().length > 100) {
            return res.status(400).json({ message: 'Name must not exceed 100 characters' });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Please provide a valid email address' });
        }

        if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
            return res.status(400).json({ message: 'Password must be between 6 and 128 characters long' });
        }

        const trimmedPhone = phone ? String(phone).trim() : '';
        if (trimmedPhone.length > 30) {
            return res.status(400).json({ message: 'Phone number must not exceed 30 characters' });
        }

        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(400).json({ message: 'User already exists' });
        }

        const user = new User({
            name: name.trim(),
            email: normalizedEmail,
            password,
            phone: trimmedPhone,
            role: 'delivery_man',
            sellerId: req.user.id
        });

        await user.save();

        res.status(201).json({
            _id: user._id,
            name: user.name,
            email: user.email,
            phone: user.phone,
            role: user.role
        });
    } catch (err) {
        next(err);
    }
};

// @desc    Get all delivery men for a seller
// @route   GET /api/seller/delivery-men
// @access  Private (Seller only)
exports.getDeliveryMen = async (req, res) => {
    try {
        const deliveryMen = await User.find({ sellerId: req.user.id, role: 'delivery_man' })
            .select('-password')
            .sort({ createdAt: -1 });

        res.json(deliveryMen);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Remove a delivery man owned by this seller
// @route   DELETE /api/seller/delivery-men/:id
// @access  Private (Seller only)
exports.removeDeliveryMan = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid delivery man ID' });
        }

        const deliveryMan = await User.findOne({
            _id: req.params.id,
            role: 'delivery_man',
            sellerId: req.user.id
        });

        if (!deliveryMan) {
            return res.status(404).json({ message: 'Delivery man not found' });
        }

        const activeTasks = await Order.countDocuments({
            deliveryManId: deliveryMan._id,
            deliveryStatus: { $in: ['assigned', 'out_for_delivery'] },
            status: { $nin: ['completed', 'rejected', 'cancelled'] }
        });

        if (activeTasks > 0) {
            return res.status(400).json({
                message: `Cannot remove delivery partner with ${activeTasks} active delivery task(s)`
            });
        }

        await User.findByIdAndDelete(deliveryMan._id);
        res.json({ message: 'Delivery man access removed' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};
