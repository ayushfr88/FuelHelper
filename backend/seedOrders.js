const mongoose = require('mongoose');
const Order = require('./models/Order');
const Station = require('./models/Station');
const User = require('./models/User');

require('dotenv').config();

mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB Connected'))
    .catch((err) => {
        console.error(err);
        process.exit(1);
    });

const createMockOrders = async () => {
    try {
        const seller = await User.findOne({ role: 'seller' });
        if (!seller) {
            console.log('No seller found. Please create a seller first.');
            process.exit();
        }

        const station = await Station.findOne({ sellerId: seller._id });
        if (!station) {
            console.log('No station found for this seller. Please add a station.');
            process.exit();
        }

        const customer = await User.findOne({ role: 'customer' });
        if (!customer) {
            console.log('No customer found. Please create a customer.');
            process.exit();
        }

        const orders = [
            {
                customerId: customer._id,
                stationId: station._id,
                sellerId: seller._id,
                fuelType: 'diesel',
                quantity: 50,
                totalPrice: 4500,
                status: 'completed',
                deliveryStatus: 'delivered',
                paymentMethod: 'cash',
                paymentStatus: 'paid',
                deliveryAddress: '123 Logistics Park',
                createdAt: new Date()
            },
            {
                customerId: customer._id,
                stationId: station._id,
                sellerId: seller._id,
                fuelType: 'petrol',
                quantity: 20,
                totalPrice: 2000,
                status: 'completed',
                deliveryStatus: 'delivered',
                paymentMethod: 'wallet',
                paymentStatus: 'paid',
                deliveryAddress: '45 Industrial Estate',
                createdAt: new Date()
            },
            {
                customerId: customer._id,
                stationId: station._id,
                sellerId: seller._id,
                fuelType: 'petrol',
                quantity: 10,
                totalPrice: 1000,
                status: 'cancelled',
                deliveryAddress: '78 Outer Ring Road',
                createdAt: new Date()
            }
        ];

        await Order.insertMany(orders);
        console.log('Mock orders created successfully!');
        await mongoose.disconnect();
        process.exit(0);
    } catch (err) {
        console.error(err);
        await mongoose.disconnect().catch(() => {});
        process.exit(1);
    }
};

createMockOrders();
