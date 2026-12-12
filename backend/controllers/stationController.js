const Station = require('../models/Station');
const mongoose = require('mongoose');

// @desc    Add a new station
// @route   POST /api/stations
// @access  Private (Seller only)
exports.addStation = async (req, res) => {
    try {
        const { stationName, address, location, dieselPrice, petrolPrice, type, evPricePerKwh } = req.body;

        // Ensure user is a seller
        if (req.user.role !== 'seller') {
            return res.status(403).json({ message: 'Not authorized to add stations' });
        }

        if (!stationName || !address || !location || !location.coordinates || location.coordinates.length !== 2) {
            return res.status(400).json({ message: 'Station name, address, and valid coordinates are required' });
        }

        const [lng, lat] = location.coordinates.map(Number);
        if (isNaN(lng) || isNaN(lat) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
            return res.status(400).json({ message: 'Invalid geographic coordinates provided' });
        }

        const newStation = new Station({
            sellerId: req.user.id,
            stationName: stationName.trim(),
            address: address.trim(),
            location: {
                type: 'Point',
                coordinates: [lng, lat]
            },
            dieselPrice: dieselPrice !== undefined ? parseFloat(dieselPrice) : undefined,
            petrolPrice: petrolPrice !== undefined ? parseFloat(petrolPrice) : undefined,
            type: type === 'ev' ? 'ev' : 'fuel',
            evPricePerKwh: evPricePerKwh !== undefined ? parseFloat(evPricePerKwh) : undefined
        });

        const station = await newStation.save();
        res.status(201).json(station);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get nearby stations
// @route   GET /api/stations/nearby
// @access  Private (idk, maybe public too?)
exports.getNearbyStations = async (req, res) => {
    try {
        const { lat, lng, dist } = req.query;

        if (!lat || !lng) {
            return res.status(400).json({ message: 'Please provide latitude and longitude' });
        }

        const latitude = parseFloat(lat);
        const longitude = parseFloat(lng);
        const distanceKm = dist ? parseFloat(dist) : 5;

        if (isNaN(latitude) || isNaN(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            return res.status(400).json({ message: 'Invalid latitude or longitude coordinates' });
        }

        if (isNaN(distanceKm) || distanceKm <= 0) {
            return res.status(400).json({ message: 'Distance must be a positive number' });
        }

        const maxDistanceInMeters = distanceKm * 1000;
        console.log(`Searching for stations near [${longitude}, ${latitude}] within ${maxDistanceInMeters}m`);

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
                    distanceMultiplier: 0.001 // Convert meters to km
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

        console.log(`Found ${stations.length} stations.`);

        res.json(stations);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Get seller's stations
// @route   GET /api/stations/seller
// @access  Private (Seller only)
exports.getSellerStations = async (req, res) => {
    try {
        if (req.user.role !== 'seller') {
            return res.status(403).json({ message: 'Not authorized' });
        }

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
                    orders: 0 // Remove the full orders array to keep response light
                }
            },
            { $sort: { createdAt: -1 } }
        ]);

        res.json(stations);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Update a station
// @route   PATCH /api/stations/:id
// @access  Private (Seller only)
exports.updateStation = async (req, res) => {
    try {
        const { stationName, address, dieselPrice, petrolPrice, type, evPricePerKwh, status } = req.body;

        let station = await Station.findById(req.params.id);

        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        // Make sure user owns station
        if (!station.sellerId || station.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        const updateFields = {};
        if (stationName !== undefined && stationName.trim() !== '') updateFields.stationName = stationName.trim();
        if (address !== undefined && address.trim() !== '') updateFields.address = address.trim();
        if (dieselPrice !== undefined) updateFields.dieselPrice = parseFloat(dieselPrice);
        if (petrolPrice !== undefined) updateFields.petrolPrice = parseFloat(petrolPrice);
        if (status !== undefined && ['active', 'inactive'].includes(status)) updateFields.status = status;
        if (type !== undefined && ['fuel', 'ev'].includes(type)) updateFields.type = type;
        if (evPricePerKwh !== undefined) updateFields.evPricePerKwh = parseFloat(evPricePerKwh);
        updateFields.updatedAt = Date.now();

        station = await Station.findByIdAndUpdate(
            req.params.id,
            { $set: updateFields },
            { new: true }
        );

        res.json(station);
    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error');
    }
};

// @desc    Delete a station
// @route   DELETE /api/stations/:id
// @access  Private (Seller only)
exports.deleteStation = async (req, res) => {
    try {
        const station = await Station.findById(req.params.id);

        if (!station) {
            return res.status(404).json({ message: 'Station not found' });
        }

        // Make sure user owns station
        if (!station.sellerId || station.sellerId.toString() !== req.user.id) {
            return res.status(401).json({ message: 'Not authorized' });
        }

        // Check if there are active orders before deleting
        const Order = require('../models/Order');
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
        res.status(500).send('Server Error');
    }
};
