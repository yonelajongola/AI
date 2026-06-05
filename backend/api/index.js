// API Layer: Handles HTTP endpoints and routing
const express = require('express');
const bodyParser = require('body-parser');
const session = require('express-session');
const { authenticate } = require('../security/auth');
const { getUserService } = require('../services/userService');

const router = express.Router();

router.use(bodyParser.json());

// Example: Login endpoint
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await getUserService().login(email, password);
    if (user) {
      req.session.user = user;
      res.json({ success: true, user });
    } else {
      res.status(401).json({ success: false, message: 'Invalid credentials' });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Example: Protected endpoint
router.get('/profile', authenticate, (req, res) => {
  res.json({ user: req.session.user });
});

module.exports = router;
