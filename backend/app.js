const express = require('express');
const cors = require('cors');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');

const DEFAULT_DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

function parseAllowedOrigins() {
    const raw = process.env.CORS_ORIGINS;
    if (raw && raw.trim()) {
        return raw
            .split(',')
            .map((origin) => origin.trim())
            .filter(Boolean);
    }
    return process.env.NODE_ENV === 'production' ? [] : DEFAULT_DEV_ORIGINS;
}

function buildCorsOptions() {
    return {
        origin(origin, callback) {
            if (!origin) {
                return callback(null, true);
            }
            const allowedOrigins = parseAllowedOrigins();
            if (allowedOrigins.includes(origin)) {
                return callback(null, true);
            }
            return callback(null, false);
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'x-auth-token'],
        credentials: true,
        optionsSuccessStatus: 204
    };
}

const app = express();
const corsOptions = buildCorsOptions();

// Middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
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

app.parseAllowedOrigins = parseAllowedOrigins;
app.buildCorsOptions = buildCorsOptions;

module.exports = app;
