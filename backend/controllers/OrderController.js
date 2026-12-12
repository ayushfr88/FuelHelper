const Order = require('../models/Order');
const Station = require('../models/Station');
const User = require('../models/User');
const Notification = require('../models/Notification');
const mongoose = require('mongoose');

/**
 * Settle payment when an order transitions to completed/delivered.
 * Returns { ok: true } or { ok: false, status, message }.
 */
async function settleOrderPayment(order) {
    if (order.paymentMethod === 'wallet' && order.paymentStatus === 'unpaid') {
        const updatedCustomer = await User.findOneAndUpdate(
            { _id: order.customerId, walletBalance: { $gte: order.totalPrice } },
            { $inc: { walletBalance: -order.totalPrice } },
            { new: true }
        );

        if (!updatedCustomer) {
            return {
                ok: false,
                status: 400,
                message: 'Customer has insufficient wallet balance to complete delivery via wallet. Please collect cash or ask them to top up.'
            };
        }

        await User.findByIdAndUpdate(
            order.sellerId,
            { $inc: { walletBalance: order.totalPrice } }
        );

        order.paymentStatus = 'paid';
    } else if (order.paymentMethod === 'cash') {
        order.paymentStatus = 'paid';
    }

    return { ok: true };
}

function getStationUnitPrice(station, fuelType) {
    if (station.type === 'ev') {
        return fuelType === 'ev' ? station.evPricePerKwh : null;
    }
    if (fuelType === 'diesel') return station.dieselPrice;
    if (fuelType === 'petrol') return station.petrolPrice;
    return null;
}

// @desc    Create a new order
// @route   POST /api/orders
// @access  Private (Customer only)
exports.createOrder = async (req, res) => {
    try {
        const { stationId, fuelType, quantity, useWallet, deliveryAddress } = req.body;

        const parsedQuantity = parseFloat(quantity);
        if (!stationId || !mongoose.Types.ObjectId.isValid(stationId)) {
            return res.status(400).json({ message: 'Valid station ID is required' });
        }
        if (!fuelType || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
            return res.status(400).json({ message: 'Valid fuel type and positive quantity are required' });
        }

        const station = await Station.findById(stationId);
        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }
        if (station.status === 'inactive') {
            return res.status(400).json({ message: 'This station is currently inactive' });
        }

        const pricePerUnit = getStationUnitPrice(station, fuelType);
        if (pricePerUnit === undefined || pricePerUnit === null || !Number.isFinite(pricePerUnit) || pricePerUnit <= 0) {
            return res.status(400).json({ message: `${fuelType} is not available or has no valid price at this station` });
        }

        const totalPrice = Math.round(pricePerUnit * parsedQuantity * 100) / 100;

        if (useWallet) {
            const user = await User.findById(req.user.id);
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }
            if (user.walletBalance < totalPrice) {
                return res.status(400).json({ message: 'Insufficient wallet balance' });
            }
        }

        const newOrder = new Order({
            customerId: req.user.id,
            stationId,
            sellerId: station.sellerId,
            fuelType,
            quantity: parsedQuantity,
            totalPrice,
            paymentMethod: useWallet ? 'wallet' : 'cash',
            paymentStatus: 'unpaid',
            deliveryAddress: typeof deliveryAddress === 'string' ? deliveryAddress.trim() : ''
        });

        const order = await newOrder.save();
        res.status(201).json(order);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get user's orders
// @route   GET /api/orders
// @access  Private
exports.getUserOrders = async (req, res) => {
    try {
        const orders = await Order.find({ customerId: req.user.id })
            .populate('stationId', 'stationName address type dieselPrice petrolPrice evPricePerKwh status')
            .populate('deliveryManId', 'name phone')
            .sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get orders for a specific station
// @route   GET /api/orders/station/:stationId
// @access  Private (Seller only)
exports.getStationOrders = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.stationId)) {
            return res.status(400).json({ message: 'Invalid station ID' });
        }

        const station = await Station.findById(req.params.stationId);
        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        if (station.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        const orders = await Order.find({ stationId: req.params.stationId })
            .populate('customerId', 'name email phone')
            .populate('deliveryManId', 'name phone')
            .sort({ createdAt: -1 });

        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Update order status
// @route   PATCH /api/orders/:id/status
// @access  Private (Seller only)
exports.updateOrderStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['pending', 'accepted', 'rejected', 'completed', 'cancelled'];

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid order ID' });
        }
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid status' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (!order.sellerId || order.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        if (['completed', 'rejected', 'cancelled'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot change an order that is already ${order.status}` });
        }

        if (status === 'completed') {
            const settlement = await settleOrderPayment(order);
            if (!settlement.ok) {
                return res.status(settlement.status).json({ message: settlement.message });
            }
        }

        order.status = status;
        await order.save();

        if (['accepted', 'rejected', 'completed'].includes(status)) {
            const unit = order.fuelType === 'ev' ? 'kw' : 'L';
            await Notification.create({
                userId: order.customerId,
                orderId: order._id,
                message: `Your order for ${order.quantity}${unit} ${order.fuelType} has been ${status}.`
            });
        }

        const populatedOrder = await Order.findById(order._id)
            .populate('customerId', 'name email phone')
            .populate('deliveryManId', 'name phone');

        res.json(populatedOrder);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Assign a delivery man to an order
// @route   PATCH /api/orders/:id/assign
// @access  Private (Seller only)
exports.assignDeliveryMan = async (req, res) => {
    try {
        const { deliveryManId } = req.body;

        if (!mongoose.Types.ObjectId.isValid(req.params.id) || !mongoose.Types.ObjectId.isValid(deliveryManId)) {
            return res.status(400).json({ message: 'Invalid order or delivery man ID' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (!order.sellerId || order.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        if (order.status !== 'accepted') {
            return res.status(400).json({ message: 'Only accepted orders can be assigned for delivery' });
        }

        const deliveryMan = await User.findOne({ _id: deliveryManId, role: 'delivery_man' });
        if (!deliveryMan) {
            return res.status(404).json({ message: 'Delivery man not found' });
        }

        if (!deliveryMan.sellerId || deliveryMan.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Delivery man does not belong to this seller' });
        }

        order.deliveryManId = deliveryManId;
        order.deliveryStatus = 'assigned';
        await order.save();

        await Notification.create([
            {
                userId: order.customerId,
                orderId: order._id,
                message: `A delivery man (${deliveryMan.name}) has been assigned to your order.`
            },
            {
                userId: deliveryManId,
                orderId: order._id,
                message: 'You have been assigned a new delivery task.'
            }
        ]);

        const populatedOrder = await Order.findById(order._id)
            .populate('customerId', 'name email phone')
            .populate('deliveryManId', 'name phone');

        res.json(populatedOrder);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Update delivery status
// @route   PATCH /api/orders/:id/delivery-status
// @access  Private (Delivery Man only)
exports.updateDeliveryStatus = async (req, res) => {
    try {
        const { deliveryStatus } = req.body;
        const validStatuses = ['assigned', 'out_for_delivery', 'delivered'];

        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid order ID' });
        }
        if (!validStatuses.includes(deliveryStatus)) {
            return res.status(400).json({ message: 'Invalid delivery status' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        if (!order.deliveryManId || order.deliveryManId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        if (['rejected', 'cancelled', 'completed'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot update delivery status for a ${order.status} order` });
        }
        if (order.deliveryStatus === 'delivered') {
            return res.status(400).json({ message: 'Order has already been delivered' });
        }

        if (deliveryStatus === 'delivered') {
            const settlement = await settleOrderPayment(order);
            if (!settlement.ok) {
                return res.status(settlement.status).json({ message: settlement.message });
            }
            order.status = 'completed';
        }

        order.deliveryStatus = deliveryStatus;
        await order.save();

        await Notification.create({
            userId: order.customerId,
            orderId: order._id,
            message: `Your order delivery status is now: ${deliveryStatus.replace(/_/g, ' ')}.`
        });

        res.json(order);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get delivery man's tasks
// @route   GET /api/orders/delivery-tasks
// @access  Private (Delivery Man only)
exports.getDeliveryTasks = async (req, res) => {
    try {
        const orders = await Order.find({ deliveryManId: req.user.id })
            .populate('customerId', 'name phone email')
            .populate('stationId', 'stationName address')
            .sort({ createdAt: -1 });

        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get seller's earnings (completed & paid orders)
// @route   GET /api/orders/seller-earnings
// @access  Private (Seller only)
exports.getSellerEarnings = async (req, res) => {
    try {
        const orders = await Order.find({
            sellerId: req.user.id,
            status: 'completed',
            paymentStatus: 'paid'
        })
            .populate('customerId', 'name phone')
            .populate('stationId', 'stationName')
            .sort({ createdAt: -1 });

        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};
