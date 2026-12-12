const express = require('express');
const cors = require('cors');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

// Health check & root endpoints
app.get('/', (req, res) => {
    res.send('FuelHelper Backend API is running');
});

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'FuelHelper API' });
});

// Routes
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/stations', require('./routes/stationRoutes'));
app.use('/api/seller', require('./routes/sellerRoutes'));
app.use('/api/orders', require('./routes/orderRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/utility', require('./routes/utilityRoutes'));
app.use('/api/wallet', require('./routes/walletRoutes'));

// 404 & Error Handling
app.use(notFound);
app.use(errorHandler);

module.exports = app;
