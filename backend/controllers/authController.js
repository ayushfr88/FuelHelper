const User = require('../models/User');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { getJwtSecret } = require('../config/auth');

const ALLOWED_SIGNUP_ROLES = ['customer', 'seller'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function defaultVerifyGoogleIdToken(idToken, clientId) {
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({
        idToken,
        audience: clientId
    });
    return ticket.getPayload();
}

let verifyGoogleIdTokenImpl = defaultVerifyGoogleIdToken;
exports._setGoogleTokenVerifier = (fn) => {
    verifyGoogleIdTokenImpl = fn || defaultVerifyGoogleIdToken;
};

const generateToken = (id) => {
    return jwt.sign({ user: { id } }, getJwtSecret(), {
        expiresIn: '30d'
    });
};

const formatUserResponse = (user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    profilePicture: user.profilePicture || ''
});

// @desc    Register a new user
// @route   POST /api/auth/signup
// @access  Public
exports.registerUser = async (req, res) => {
    try {
        const { name, email, password, role = 'customer' } = req.body;

        if (!name || !name.trim() || !email || !password) {
            return res.status(400).json({ message: 'Please enter all fields' });
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({ message: 'Please provide a valid email address' });
        }

        if (password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters long' });
        }

        if (!ALLOWED_SIGNUP_ROLES.includes(role)) {
            return res.status(400).json({ message: 'Invalid role selected for signup' });
        }

        let user = await User.findOne({ email: normalizedEmail });
        if (user) {
            return res.status(400).json({ message: 'User already exists' });
        }

        user = new User({
            name: name.trim(),
            email: normalizedEmail,
            password,
            role
        });

        await user.save();
        const token = generateToken(user.id);

        res.status(201).json({
            token,
            user: formatUserResponse(user)
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: err.message || 'Server Error' });
    }
};

// @desc    Authenticate user & get token
// @route   POST /api/auth/login
// @access  Public
exports.loginUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ message: 'Please enter all fields' });
        }

        const normalizedEmail = email.trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail });

        if (!user || !(await user.matchPassword(password))) {
            return res.status(400).json({ message: 'Invalid credentials' });
        }

        const token = generateToken(user.id);

        res.json({
            token,
            user: formatUserResponse(user)
        });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: err.message || 'Server Error' });
    }
};

// @desc    Authenticate or Register user with Google ID Token
// @route   POST /api/auth/google
// @access  Public
exports.googleLogin = async (req, res) => {
    try {
        const { credential } = req.body;
        if (!credential || typeof credential !== 'string' || !credential.trim()) {
            return res.status(400).json({ message: 'Google ID token is required' });
        }

        const googleClientId = process.env.GOOGLE_CLIENT_ID;
        if (!googleClientId || googleClientId === 'dummy-client-id' || googleClientId === 'your_google_client_id') {
            return res.status(500).json({ message: 'Google authentication is not configured on the server' });
        }

        let payload;
        try {
            payload = await verifyGoogleIdTokenImpl(credential.trim(), googleClientId);
        } catch {
            return res.status(401).json({ message: 'Invalid or expired Google token' });
        }

        if (!payload || payload.aud !== googleClientId) {
            return res.status(401).json({ message: 'Invalid Google token audience' });
        }

        if (!payload.email || payload.email_verified !== true) {
            return res.status(401).json({ message: 'Google account email is not verified' });
        }

        const normalizedEmail = payload.email.trim().toLowerCase();
        let user = await User.findOne({ email: normalizedEmail });

        if (!user) {
            const randomPassword = crypto.randomBytes(20).toString('hex');
            user = new User({
                name: (payload.name && payload.name.trim()) || normalizedEmail.split('@')[0],
                email: normalizedEmail,
                password: randomPassword,
                role: 'customer',
                profilePicture: payload.picture || ''
            });
            await user.save();
        }

        const token = generateToken(user.id);

        res.json({
            token,
            user: formatUserResponse(user)
        });
    } catch (err) {
        console.error('Google Auth Error:', err);
        res.status(500).json({ message: 'Google Authentication failed' });
    }
};

// @desc    Update user password
// @route   PUT /api/auth/update-password
// @access  Private
exports.updatePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: 'Please provide current and new password' });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({ message: 'New password must be at least 6 characters long' });
        }

        const user = await User.findById(req.user.id);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const isMatch = await user.matchPassword(currentPassword);
        if (!isMatch) {
            return res.status(400).json({ message: 'Incorrect current password' });
        }

        user.password = newPassword;
        await user.save();

        res.json({ message: 'Password updated successfully' });
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: err.message || 'Server Error' });
    }
};

// @desc    Update user profile
// @route   PUT /api/auth/profile
// @access  Private
exports.updateProfile = async (req, res) => {
    try {
        const { name, phone, profilePicture } = req.body;
        const user = await User.findById(req.user.id);

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        if (name !== undefined) {
            if (!name.trim()) {
                return res.status(400).json({ message: 'Name cannot be empty' });
            }
            user.name = name.trim();
        }
        if (phone !== undefined) user.phone = String(phone).trim();
        if (profilePicture !== undefined) user.profilePicture = profilePicture;

        await user.save();

        res.json(formatUserResponse(user));
    } catch (err) {
        console.error(err.message);
        res.status(500).json({ message: err.message || 'Server Error' });
    }
};
