const Station = require('../models/Station');
const Order = require('../models/Order');
const mongoose = require('mongoose');

function parsePositivePrice(value) {
    if (value === undefined || value === null || value === '') return null;
    const num = parseFloat(value);
    return Number.isFinite(num) && num > 0 ? num : NaN;
}

// @desc    Add a new station
// @route   POST /api/stations
// @access  Private (Seller only)
exports.addStation = async (req, res) => {
    try {
        const { stationName, address, location, dieselPrice, petrolPrice, type, evPricePerKwh } = req.body;

        if (!stationName || !stationName.trim() || !address || !address.trim() || !location || !Array.isArray(location.coordinates) || location.coordinates.length !== 2) {
            return res.status(400).json({ message: 'Station name, address, and valid coordinates are required' });
        }

        const [lng, lat] = location.coordinates.map(Number);
        if (!Number.isFinite(lng) || !Number.isFinite(lat) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return res.status(400).json({ message: 'Invalid geographic coordinates provided' });
        }

        const stationType = type === 'ev' ? 'ev' : 'fuel';
        const parsedDiesel = parsePositivePrice(dieselPrice);
        const parsedPetrol = parsePositivePrice(petrolPrice);
        const parsedEv = parsePositivePrice(evPricePerKwh);

        if (stationType === 'ev') {
            if (!parsedEv || Number.isNaN(parsedEv)) {
                return res.status(400).json({ message: 'A valid positive EV price per kWh is required' });
            }
        } else {
            if (!parsedDiesel || Number.isNaN(parsedDiesel) || !parsedPetrol || Number.isNaN(parsedPetrol)) {
                return res.status(400).json({ message: 'Valid positive diesel and petrol prices are required' });
            }
        }

        const newStation = new Station({
            sellerId: req.user.id,
            stationName: stationName.trim(),
            address: address.trim(),
            location: {
                type: 'Point',
                coordinates: [lng, lat]
            },
            type: stationType,
            dieselPrice: stationType === 'fuel' ? parsedDiesel : undefined,
            petrolPrice: stationType === 'fuel' ? parsedPetrol : undefined,
            evPricePerKwh: stationType === 'ev' ? parsedEv : undefined
        });

        const station = await newStation.save();
        res.status(201).json(station);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get nearby stations
// @route   GET /api/stations/nearby
// @access  Private
exports.getNearbyStations = async (req, res) => {
    try {
        const { lat, lng, dist } = req.query;

        if (!lat || !lng) {
            return res.status(400).json({ message: 'Please provide latitude and longitude' });
        }

        const latitude = parseFloat(lat);
        const longitude = parseFloat(lng);
        const distanceKm = dist ? parseFloat(dist) : 5;

        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            return res.status(400).json({ message: 'Invalid latitude or longitude coordinates' });
        }

        if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200) {
            return res.status(400).json({ message: 'Distance must be between 0 and 200 km' });
        }

        const maxDistanceInMeters = distanceKm * 1000;

        const stations = await Station.aggregate([
            {
                $geoNear: {
                    near: {
                        type: 'Point',
                        coordinates: [longitude, latitude]
                    },
                    distanceField: 'distance',
                    maxDistance: maxDistanceInMeters,
                    spherical: true,
                    distanceMultiplier: 0.001
                }
            },
            {
                $match: {
                    $or: [
                        { status: 'active' },
                        { status: { $exists: false } }
                    ]
                }
            }
        ]);

        res.json(stations);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Get seller's stations
// @route   GET /api/stations/seller
// @access  Private (Seller only)
exports.getSellerStations = async (req, res) => {
    try {
        const stations = await Station.aggregate([
            { $match: { sellerId: new mongoose.Types.ObjectId(req.user.id) } },
            {
                $lookup: {
                    from: 'orders',
                    localField: '_id',
                    foreignField: 'stationId',
                    as: 'orders'
                }
            },
            {
                $addFields: {
                    pendingOrdersCount: {
                        $size: {
                            $filter: {
                                input: '$orders',
                                as: 'order',
                                cond: { $eq: ['$$order.status', 'pending'] }
                            }
                        }
                    }
                }
            },
            {
                $project: {
                    orders: 0
                }
            },
            { $sort: { createdAt: -1 } }
        ]);

        res.json(stations);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Update a station
// @route   PATCH /api/stations/:id
// @access  Private (Seller only)
exports.updateStation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid station ID' });
        }

        const { stationName, address, dieselPrice, petrolPrice, type, evPricePerKwh, status } = req.body;

        let station = await Station.findById(req.params.id);
        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        if (!station.sellerId || station.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        const updateFields = {};
        if (stationName !== undefined && stationName.trim() !== '') updateFields.stationName = stationName.trim();
        if (address !== undefined && address.trim() !== '') updateFields.address = address.trim();
        if (status !== undefined && ['active', 'inactive'].includes(status)) updateFields.status = status;
        if (type !== undefined && ['fuel', 'ev'].includes(type)) updateFields.type = type;

        const targetType = updateFields.type || station.type;
        if (targetType === 'fuel') {
            if (dieselPrice !== undefined && dieselPrice !== '') {
                const parsed = parsePositivePrice(dieselPrice);
                if (Number.isNaN(parsed)) return res.status(400).json({ message: 'Diesel price must be positive' });
                updateFields.dieselPrice = parsed;
            }
            if (petrolPrice !== undefined && petrolPrice !== '') {
                const parsed = parsePositivePrice(petrolPrice);
                if (Number.isNaN(parsed)) return res.status(400).json({ message: 'Petrol price must be positive' });
                updateFields.petrolPrice = parsed;
            }
        } else if (evPricePerKwh !== undefined && evPricePerKwh !== '') {
            const parsed = parsePositivePrice(evPricePerKwh);
            if (Number.isNaN(parsed)) return res.status(400).json({ message: 'EV price per kWh must be positive' });
            updateFields.evPricePerKwh = parsed;
        }

        updateFields.updatedAt = Date.now();

        station = await Station.findByIdAndUpdate(
            req.params.id,
            { $set: updateFields },
            { new: true }
        );

        res.json(station);
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};

// @desc    Delete a station
// @route   DELETE /api/stations/:id
// @access  Private (Seller only)
exports.deleteStation = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid station ID' });
        }

        const station = await Station.findById(req.params.id);
        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        if (!station.sellerId || station.sellerId.toString() !== req.user.id) {
            return res.status(403).json({ message: 'Not authorized' });
        }

        const activeOrdersCount = await Order.countDocuments({
            stationId: req.params.id,
            status: { $in: ['pending', 'accepted'] }
        });

        if (activeOrdersCount > 0) {
            return res.status(400).json({
                message: `Cannot delete station with ${activeOrdersCount} active/pending orders. Please fulfill or cancel them first.`
            });
        }

        await Station.findByIdAndDelete(req.params.id);
        res.json({ message: 'Station removed' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: 'Server Error' });
    }
};
