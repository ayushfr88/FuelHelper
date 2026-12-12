const Order = require('../models/Order');
const Station = require('../models/Station');
const User = require('../models/User');
const Notification = require('../models/Notification');
const mongoose = require('mongoose');

const MAX_DELIVERY_ADDRESS_LENGTH = 300;

const ALLOWED_SELLER_STATUS_TRANSITIONS = {
    pending: ['accepted', 'rejected', 'cancelled'],
    accepted: ['cancelled'],
    rejected: [],
    completed: [],
    cancelled: []
};

const ALLOWED_DELIVERY_TRANSITIONS = {
    pending: [],
    assigned: ['out_for_delivery'],
    out_for_delivery: ['delivered'],
    delivered: []
};

function roundCurrency(value) {
    return Math.round(Number(value) * 100) / 100;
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

        if (typeof deliveryAddress !== 'string' || !deliveryAddress.trim()) {
            return res.status(400).json({ message: 'Delivery address is required' });
        }
        const trimmedAddress = deliveryAddress.trim();
        if (trimmedAddress.length > MAX_DELIVERY_ADDRESS_LENGTH) {
            return res.status(400).json({
                message: `Delivery address must not exceed ${MAX_DELIVERY_ADDRESS_LENGTH} characters`
            });
        }

        const station = await Station.findById(stationId);
        if (!station || station.isDeleted) {
            return res.status(404).json({ message: 'Station not found' });
        }
        if (station.status === 'inactive') {
            return res.status(400).json({ message: 'This station is currently inactive' });
        }

        const pricePerUnit = getStationUnitPrice(station, fuelType);
        if (pricePerUnit === undefined || pricePerUnit === null || !Number.isFinite(pricePerUnit) || pricePerUnit <= 0) {
            return res.status(400).json({ message: `${fuelType} is not available or has no valid price at this station` });
        }

        const totalPrice = roundCurrency(pricePerUnit * parsedQuantity);

        if (useWallet) {
            const user = await User.findById(req.user.id);
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }

            // Sum unpaid active wallet orders so customers cannot over-commit the same balance
            const [committedAgg] = await Order.aggregate([
                {
                    $match: {
                        customerId: new mongoose.Types.ObjectId(req.user.id),
                        status: { $in: ['pending', 'accepted'] },
                        paymentMethod: 'wallet',
                        paymentStatus: 'unpaid'
                    }
                },
                {
                    $group: {
                        _id: null,
                        committedTotal: { $sum: '$totalPrice' }
                    }
                }
            ]);

            const committedTotal = committedAgg ? roundCurrency(committedAgg.committedTotal) : 0;
            const availableBalance = roundCurrency((user.walletBalance || 0) - committedTotal);

            if (user.walletBalance < totalPrice) {
                return res.status(400).json({ message: 'Insufficient wallet balance' });
            }
            if (availableBalance < totalPrice) {
                return res.status(400).json({
                    message: `Insufficient available wallet balance (₹${availableBalance.toFixed(2)} available after pending wallet orders)`
                });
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
            deliveryAddress: trimmedAddress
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

// @desc    Update order status (sellers cannot directly mark orders as completed)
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

        if (status === 'completed') {
            return res.status(403).json({
                message: 'Sellers cannot mark an order as completed directly. Orders are completed only when the assigned delivery partner confirms delivery.'
            });
        }

        if (['completed', 'rejected', 'cancelled'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot change an order that is already ${order.status}` });
        }

        const allowedNext = ALLOWED_SELLER_STATUS_TRANSITIONS[order.status] || [];
        if (!allowedNext.includes(status)) {
            return res.status(400).json({
                message: `Invalid order status transition from ${order.status} to ${status}`
            });
        }

        if (status === 'cancelled' && order.deliveryStatus !== 'pending') {
            return res.status(400).json({
                message: 'Cannot cancel an order after a delivery partner has been assigned or delivery has started'
            });
        }

        const updated = await Order.findOneAndUpdate(
            {
                _id: order._id,
                sellerId: req.user.id,
                status: order.status
            },
            { $set: { status } },
            { new: true }
        );

        if (!updated) {
            return res.status(409).json({ message: 'Order status changed concurrently; please refresh' });
        }

        if (['accepted', 'rejected', 'cancelled'].includes(status)) {
            const unit = updated.fuelType === 'ev' ? 'kw' : 'L';
            await Notification.create({
                userId: updated.customerId,
                orderId: updated._id,
                message: `Your order for ${updated.quantity}${unit} ${updated.fuelType} has been ${status}.`
            });
        }

        const populatedOrder = await Order.findById(updated._id)
            .populate('customerId', 'name email phone')
            .populate('deliveryManId', 'name phone');

        res.json(populatedOrder);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Cancel a pending order by the customer who placed it
// @route   PATCH /api/orders/:id/cancel
// @access  Private (Customer only)
exports.cancelCustomerOrder = async (req, res, next) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid order ID' });
        }

        const updatedOrder = await Order.findOneAndUpdate(
            {
                _id: req.params.id,
                customerId: req.user.id,
                status: 'pending'
            },
            { $set: { status: 'cancelled' } },
            { new: true }
        );

        if (!updatedOrder) {
            const existing = await Order.findById(req.params.id);
            if (!existing) {
                return res.status(404).json({ message: 'Order not found' });
            }
            if (existing.customerId.toString() !== req.user.id) {
                return res.status(403).json({ message: 'Not authorized' });
            }
            return res.status(400).json({ message: `Cannot cancel an order that is already ${existing.status}` });
        }

        const unit = updatedOrder.fuelType === 'ev' ? 'kw' : 'L';
        await Notification.create({
            userId: updatedOrder.sellerId,
            orderId: updatedOrder._id,
            message: `Customer cancelled pending order #${updatedOrder._id.toString().slice(-6).toUpperCase()} (${updatedOrder.quantity}${unit} ${updatedOrder.fuelType}).`
        });

        res.json(updatedOrder);
    } catch (err) {
        next(err);
    }
};

// @desc    Assign or safely reassign a delivery partner before pickup
// @route   PATCH /api/orders/:id/assign
// @access  Private (Seller only)
exports.assignDeliveryMan = async (req, res) => {
    try {
        const { deliveryManId, reassign = false } = req.body;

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

        if (['out_for_delivery', 'delivered'].includes(order.deliveryStatus)) {
            return res.status(409).json({
                message: 'Cannot reassign an order once delivery has started or been completed'
            });
        }

        const deliveryMan = await User.findOne({ _id: deliveryManId, role: 'delivery_man' });
        if (!deliveryMan) {
            return res.status(404).json({ message: 'Delivery man not found' });
        }

        if (!deliveryMan.sellerId || deliveryMan.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Delivery man does not belong to this seller' });
        }

        const isReassignment = Boolean(order.deliveryManId);
        if (isReassignment) {
            if (order.deliveryManId.toString() === deliveryManId) {
                return res.status(400).json({ message: 'Order is already assigned to this delivery partner' });
            }
            if (reassign !== true) {
                return res.status(409).json({
                    message: 'Order is already assigned to a delivery partner. Confirm reassignment before pickup to change partners.'
                });
            }
        }

        const previousDeliveryManId = order.deliveryManId;
        const filter = isReassignment
            ? {
                _id: order._id,
                sellerId: req.user.id,
                status: 'accepted',
                deliveryStatus: 'assigned',
                deliveryManId: previousDeliveryManId
            }
            : {
                _id: order._id,
                sellerId: req.user.id,
                status: 'accepted',
                deliveryStatus: 'pending',
                deliveryManId: null
            };

        const updatedOrder = await Order.findOneAndUpdate(
            filter,
            { $set: { deliveryManId, deliveryStatus: 'assigned' } },
            { new: true }
        );

        if (!updatedOrder) {
            return res.status(409).json({ message: 'Order assignment state changed concurrently; please refresh' });
        }

        const notifications = [
            {
                userId: updatedOrder.customerId,
                orderId: updatedOrder._id,
                message: isReassignment
                    ? `Your delivery partner has been updated to ${deliveryMan.name}.`
                    : `A delivery man (${deliveryMan.name}) has been assigned to your order.`
            },
            {
                userId: deliveryManId,
                orderId: updatedOrder._id,
                message: 'You have been assigned a new delivery task.'
            }
        ];

        if (isReassignment && previousDeliveryManId) {
            notifications.push({
                userId: previousDeliveryManId,
                orderId: updatedOrder._id,
                message: `Order #${updatedOrder._id.toString().slice(-6).toUpperCase()} has been reassigned to another delivery partner.`
            });
        }

        await Notification.create(notifications);

        const populatedOrder = await Order.findById(updatedOrder._id)
            .populate('customerId', 'name email phone')
            .populate('deliveryManId', 'name phone');

        res.json(populatedOrder);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Update delivery status (strict progression & atomic single-settlement)
// @route   PATCH /api/orders/:id/delivery-status
// @access  Private (Delivery Man only)
exports.updateDeliveryStatus = async (req, res, next) => {
    try {
        const { deliveryStatus, collectCash = false } = req.body;
        const validStatuses = ['pending', 'assigned', 'out_for_delivery', 'delivered'];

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
            return res.status(403).json({ message: 'Not authorized: order is not assigned to you' });
        }

        if (['rejected', 'cancelled', 'completed'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot update delivery status for a ${order.status} order` });
        }
        if (order.status !== 'accepted') {
            return res.status(400).json({ message: 'Order must be accepted before updating delivery status' });
        }

        const allowedNext = ALLOWED_DELIVERY_TRANSITIONS[order.deliveryStatus] || [];
        if (!allowedNext.includes(deliveryStatus)) {
            return res.status(400).json({
                message: `Invalid delivery status transition from ${order.deliveryStatus} to ${deliveryStatus}`
            });
        }

        if (deliveryStatus === 'out_for_delivery') {
            const updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: order._id,
                    deliveryManId: req.user.id,
                    status: 'accepted',
                    deliveryStatus: 'assigned'
                },
                { $set: { deliveryStatus: 'out_for_delivery' } },
                { new: true }
            );

            if (!updatedOrder) {
                return res.status(409).json({ message: 'Delivery status changed concurrently; please refresh' });
            }

            await Notification.create({
                userId: updatedOrder.customerId,
                orderId: updatedOrder._id,
                message: 'Your order is now out for delivery.'
            });

            return res.json(updatedOrder);
        }

        // deliveryStatus === 'delivered': claim settlement lock atomically so concurrent requests cannot double-settle
        const claimedOrder = await Order.findOneAndUpdate(
            {
                _id: order._id,
                deliveryManId: req.user.id,
                status: 'accepted',
                deliveryStatus: 'out_for_delivery',
                isSettling: { $ne: true }
            },
            { $set: { isSettling: true } },
            { new: true }
        );

        if (!claimedOrder) {
            return res.status(409).json({
                message: 'Order delivery is already being processed or has already been completed'
            });
        }

        let customerDebited = false;
        let sellerCredited = false;
        let settledPaymentMethod = claimedOrder.paymentMethod || 'cash';
        const settlementAmount = roundCurrency(claimedOrder.totalPrice);

        try {
            if (claimedOrder.paymentMethod === 'wallet' && claimedOrder.paymentStatus === 'unpaid') {
                const updatedCustomer = await User.findOneAndUpdate(
                    { _id: claimedOrder.customerId, walletBalance: { $gte: settlementAmount } },
                    { $inc: { walletBalance: -settlementAmount } },
                    { new: true }
                );

                if (!updatedCustomer) {
                    if (collectCash === true) {
                        settledPaymentMethod = 'cash';
                    } else {
                        await Order.findByIdAndUpdate(claimedOrder._id, { $set: { isSettling: false } });
                        return res.status(400).json({
                            code: 'INSUFFICIENT_WALLET_BALANCE',
                            message: 'Customer has insufficient wallet balance to complete delivery via wallet. Please collect cash or ask them to top up.'
                        });
                    }
                } else {
                    customerDebited = true;

                    const updatedSeller = await User.findByIdAndUpdate(
                        claimedOrder.sellerId,
                        { $inc: { walletBalance: settlementAmount } },
                        { new: true }
                    );

                    if (!updatedSeller) {
                        await User.findByIdAndUpdate(claimedOrder.customerId, {
                            $inc: { walletBalance: settlementAmount }
                        });
                        await Order.findByIdAndUpdate(claimedOrder._id, { $set: { isSettling: false } });
                        return res.status(404).json({ message: 'Seller account not found for settlement' });
                    }
                    sellerCredited = true;
                }
            }

            const finalizedOrder = await Order.findOneAndUpdate(
                {
                    _id: claimedOrder._id,
                    deliveryManId: req.user.id,
                    status: 'accepted',
                    deliveryStatus: 'out_for_delivery',
                    isSettling: true
                },
                {
                    $set: {
                        status: 'completed',
                        deliveryStatus: 'delivered',
                        paymentMethod: settledPaymentMethod,
                        paymentStatus: 'paid',
                        isSettling: false
                    }
                },
                { new: true }
            );

            if (!finalizedOrder) {
                throw new Error('Failed to finalize order after payment settlement');
            }

            const switchedToCash = claimedOrder.paymentMethod === 'wallet' && settledPaymentMethod === 'cash';
            await Notification.create({
                userId: finalizedOrder.customerId,
                orderId: finalizedOrder._id,
                message: switchedToCash
                    ? 'Your order has been delivered and settled via cash due to insufficient wallet balance.'
                    : 'Your order has been delivered successfully.'
            });

            return res.json(finalizedOrder);
        } catch (settlementErr) {
            if (sellerCredited) {
                await User.findByIdAndUpdate(claimedOrder.sellerId, {
                    $inc: { walletBalance: -settlementAmount }
                }).catch(() => {});
            }
            if (customerDebited) {
                await User.findByIdAndUpdate(claimedOrder.customerId, {
                    $inc: { walletBalance: settlementAmount }
                }).catch(() => {});
            }
            await Order.findByIdAndUpdate(claimedOrder._id, {
                $set: { isSettling: false }
            }).catch(() => {});
            throw settlementErr;
        }
    } catch (err) {
        next(err);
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
