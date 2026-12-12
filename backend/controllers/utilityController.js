const https = require('https');

// Using Node.js native https module with input validation and timeout
exports.reverseGeocode = (req, res) => {
    try {
        const { lat, lng } = req.query;

        if (!lat || !lng) {
            return res.status(400).json({ message: 'Latitude and Longitude are required' });
        }

        const latitude = parseFloat(lat);
        const longitude = parseFloat(lng);

        if (isNaN(latitude) || isNaN(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
            return res.status(400).json({ message: 'Invalid latitude or longitude coordinates' });
        }

        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`;

        const options = {
            headers: {
                'User-Agent': 'FuelHelper/1.0 (contact@fuelhelper.com)'
            },
            timeout: 6000 // 6 second timeout
        };

        const request = https.get(url, options, (apiRes) => {
            let data = '';

            apiRes.on('data', (chunk) => {
                data += chunk;
            });

            apiRes.on('end', () => {
                if (apiRes.statusCode >= 200 && apiRes.statusCode < 300) {
                    try {
                        const jsonData = JSON.parse(data);
                        res.json(jsonData);
                    } catch (e) {
                        res.status(500).json({ message: 'Error parsing geocoding response' });
                    }
                } else {
                    res.status(apiRes.statusCode).json({ message: 'Geocoding service unavailable' });
                }
            });
        });

        request.on('timeout', () => {
            request.destroy();
            if (!res.headersSent) {
                res.status(504).json({ message: 'Geocoding request timed out' });
            }
        });

        request.on('error', (err) => {
            console.error('Geocoding Request Error:', err.message);
            if (!res.headersSent) {
                res.status(502).json({ message: 'Failed to connect to geocoding service' });
            }
        });

    } catch (err) {
        console.error('Geocoding Controller Error:', err.message);
        if (!res.headersSent) {
            res.status(500).json({ message: 'Internal Server Error during geocoding' });
        }
    }
};
