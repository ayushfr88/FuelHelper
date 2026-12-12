const Order = require('../models/Order');
const Station = require('../models/Station');
const Notification = require('../models/Notification');

// @desc    Create a new order
// @route   POST /api/orders
// @access  Private
exports.createOrder = async (req, res) => {
    try {
        const { stationId, fuelType, quantity, useWallet } = req.body;

        const parsedQuantity = parseFloat(quantity);
        if (!stationId || !fuelType || isNaN(parsedQuantity) || parsedQuantity <= 0) {
            return res.status(400).json({ message: 'Valid station, fuel type, and positive quantity are required' });
        }

        // Find Station
        const station = await Station.findById(stationId);
        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        // Calculate Price
        let pricePerUnit = 0;
        if (fuelType === 'diesel') {
            pricePerUnit = station.dieselPrice;
        } else if (fuelType === 'petrol') {
            pricePerUnit = station.petrolPrice;
        } else if (fuelType === 'ev') {
            pricePerUnit = station.evPricePerKwh;
        } else {
            return res.status(400).json({ message: 'Invalid fuel type' });
        }

        if (pricePerUnit === undefined || pricePerUnit === null || isNaN(pricePerUnit) || pricePerUnit <= 0) {
            return res.status(400).json({ message: `${fuelType} is not available or has no valid price at this station` });
        }

        const totalPrice = Math.round(pricePerUnit * parsedQuantity * 100) / 100;

        // Check Wallet Balance if useWallet is true (deferred deduction)
        if (useWallet) {
            const User = require('../models/User');
            const user = await User.findById(req.user.id);
            if (!user) {
                return res.status(404).json({ message: 'User not found' });
            }
            if (user.walletBalance < totalPrice) {
                return res.status(400).json({ message: 'Insufficient wallet balance' });
            }
        }

        // Create Order
        const newOrder = new Order({
            customerId: req.user.id,
            stationId,
            sellerId: station.sellerId,
            fuelType,
            quantity,
            totalPrice,
            paymentMethod: useWallet ? 'wallet' : 'cash',
            paymentStatus: 'unpaid'
        });

        const order = await newOrder.save();
        res.status(201).json(order);

    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get user's orders
// @route   GET /api/orders
// @access  Private
exports.getUserOrders = async (req, res) => {
    try {
        const orders = await Order.find({ customerId: req.user.id })
            .populate('stationId', 'stationName address dieselPrice petrolPrice')
            .populate('deliveryManId', 'name phone')
            .sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get orders for a specific station
// @route   GET /api/orders/station/:stationId
// @access  Private (Seller only)
exports.getStationOrders = async (req, res) => {
    try {
        const station = await Station.findById(req.params.stationId);

        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        // Ensure user is the owner of the station
        if (station.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const orders = await Order.find({ stationId: req.params.stationId })
            .populate('customerId', 'name email phone')
            .sort({ createdAt: -1 });

        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Update order status
// @route   PATCH /api/orders/:id/status
// @access  Private (Seller only)
exports.updateOrderStatus = async (req, res) => {
    try {
        const { status } = req.body;
        const validStatuses = ['pending', 'accepted', 'rejected', 'completed', 'cancelled'];

        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid status' });
        }

        let order = await Order.findById(req.params.id);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Verify seller owns the station associated with the order
        if (!order.sellerId || order.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        // Enforce valid state progression: finalized orders cannot be reverted
        if (['completed', 'rejected', 'cancelled'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot change an order that is already ${order.status}` });
        }

        // If seller marks as completed, handle payment settlement
        if (status === 'completed') {
            if (order.paymentMethod === 'wallet' && order.paymentStatus === 'unpaid') {
                const User = require('../models/User');

                const updatedCustomer = await User.findOneAndUpdate(
                    { _id: order.customerId, walletBalance: { $gte: order.totalPrice } },
                    { $inc: { walletBalance: -order.totalPrice } },
                    { new: true }
                );

                if (!updatedCustomer) {
                    return res.status(400).json({
                        message: 'Customer has insufficient wallet balance to complete delivery via wallet. Please collect cash or ask them to top up.'
                    });
                }

                await User.findByIdAndUpdate(
                    order.sellerId,
                    { $inc: { walletBalance: order.totalPrice } }
                );

                order.paymentStatus = 'paid';
            } else if (order.paymentMethod === 'cash') {
                order.paymentStatus = 'paid';
            }
        }

        order.status = status;
        await order.save();

        if (status === 'accepted' || status === 'rejected' || status === 'completed') {
            const unit = order.fuelType === 'ev' ? 'kw' : 'L';
            await Notification.create({
                userId: order.customerId,
                orderId: order._id,
                message: `Your order for ${order.quantity}${unit} ${order.fuelType} has been ${status}.`
            });
        }

        res.json(order);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Assign a delivery man to an order
// @route   PATCH /api/orders/:id/assign
// @access  Private (Seller only)
exports.assignDeliveryMan = async (req, res) => {
    try {
        const { deliveryManId } = req.body;
        const User = require('../models/User');

        let order = await Order.findById(req.params.id);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Verify seller owns the order
        if (!order.sellerId || order.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        // Do not assign to finalized orders
        if (['completed', 'rejected', 'cancelled'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot assign delivery to an order that is already ${order.status}` });
        }

        // Verify the delivery man exists and belongs to this seller
        const deliveryMan = await User.findOne({ _id: deliveryManId, role: 'delivery_man' });
        if (!deliveryMan) {
            return res.status(404).json({ message: 'Delivery man not found' });
        }

        if (!deliveryMan.sellerId || deliveryMan.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Delivery man does not belong to this seller' });
        }

        order.deliveryManId = deliveryManId;
        order.deliveryStatus = 'assigned';
        await order.save();

        // Notify Customer
        await Notification.create({
            userId: order.customerId,
            orderId: order._id,
            message: `A delivery man (${deliveryMan.name}) has been assigned to your order.`
        });

        // Notify Delivery Man
        await Notification.create({
            userId: deliveryManId,
            orderId: order._id,
            message: `You have been assigned a new delivery task.`
        });

        res.json(order);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Update delivery status
// @route   PATCH /api/orders/:id/delivery-status
// @access  Private (Delivery Man only)
exports.updateDeliveryStatus = async (req, res) => {
    try {
        const { deliveryStatus } = req.body;
        const validStatuses = ['pending', 'assigned', 'out_for_delivery', 'delivered'];

        if (!validStatuses.includes(deliveryStatus)) {
            return res.status(400).json({ message: 'Invalid delivery status' });
        }

        let order = await Order.findById(req.params.id);

        if (!order) {
            return res.status(404).json({ message: 'Order not found' });
        }

        // Verify requester is the assigned delivery man
        if (!order.deliveryManId || order.deliveryManId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        // Guard against updating finalized or already delivered orders
        if (['rejected', 'cancelled'].includes(order.status)) {
            return res.status(400).json({ message: `Cannot update delivery status for a ${order.status} order` });
        }
        if (order.deliveryStatus === 'delivered') {
            return res.status(400).json({ message: 'Order has already been delivered' });
        }

        if (deliveryStatus === 'delivered') {
            console.log(`Order ${order._id} marking as delivered. Checking payment...`);
            order.status = 'completed';
            
            // Handle Payment Settlement
            console.log(`Payment Details: Method=${order.paymentMethod}, Status=${order.paymentStatus}`);
            
            if (order.paymentMethod === 'wallet' && order.paymentStatus === 'unpaid') {
                const User = require('../models/User');

                // Atomic debit from customer only if sufficient balance exists
                const updatedCustomer = await User.findOneAndUpdate(
                    { _id: order.customerId, walletBalance: { $gte: order.totalPrice } },
                    { $inc: { walletBalance: -order.totalPrice } },
                    { new: true }
                );

                if (!updatedCustomer) {
                    console.error("Payment failed: Insufficient customer balance");
                    return res.status(400).json({ 
                        message: 'Customer has insufficient wallet balance to complete delivery via wallet. Please collect cash or ask them to top up.' 
                    });
                }

                // Atomic credit to seller
                await User.findByIdAndUpdate(
                    order.sellerId,
                    { $inc: { walletBalance: order.totalPrice } }
                );

                order.paymentStatus = 'paid';
                console.log(`Wallet transfer successful: ₹${order.totalPrice} to seller`);
            } else if (order.paymentMethod === 'cash') {
                // Cash collected upon successful delivery
                order.paymentStatus = 'paid';
                console.log(`Cash order delivered and marked paid: ₹${order.totalPrice}`);
            }
        }
        order.deliveryStatus = deliveryStatus;
        await order.save();

        // Notify Customer
        await Notification.create({
            userId: order.customerId,
            orderId: order._id,
            message: `Your order delivery status is now: ${deliveryStatus.replace(/_/g, ' ')}.`
        });

        res.json(order);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get delivery man's tasks
// @route   GET /api/orders/delivery-tasks
// @access  Private (Delivery Man only)
exports.getDeliveryTasks = async (req, res) => {
    try {
        const orders = await Order.find({ deliveryManId: req.user.id })
            .populate('customerId', 'name phone address email')
            .populate('stationId', 'stationName address')
            .sort({ createdAt: -1 });

        res.json(orders);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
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
        res.status(500).send('Server Error');
    }
};
