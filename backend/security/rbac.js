// Role-based access control middleware
function requireRole(role) {
  return (req, res, next) => {
    if (req.session && req.session.user && req.session.user.role === role) {
      return next();
    }
    res.status(403).json({ success: false, message: 'Forbidden' });
  };
}

module.exports = { requireRole };
