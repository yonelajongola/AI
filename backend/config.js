// Environment and tenant config loader
try {
  require('dotenv').config();
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') {
    throw error;
  }
}

const ENV = process.env.NODE_ENV || 'development';
const TENANT = process.env.TENANT || 'default';

module.exports = {
  ENV,
  TENANT,
  getEnvVar(key, fallback) {
    return process.env[`${TENANT.toUpperCase()}_${key}`] || process.env[key] || fallback;
  }
};
