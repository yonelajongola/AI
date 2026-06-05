// API Key middleware
function requireApiKey(req, res, next) {
  const key = req.headers['x-api-key'] || req.query.api_key;
  if (key && key === process.env.API_KEY) {
    return next();
  }
  res.status(401).json({ success: false, message: 'Invalid API key' });
}

module.exports = { requireApiKey };
