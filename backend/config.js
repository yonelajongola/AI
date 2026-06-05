// Environment and tenant config loader
require('dotenv').config();

const ENV = process.env.NODE_ENV || 'development';
const TENANT = process.env.TENANT || 'default';

module.exports = {
  ENV,
  TENANT,
  getEnvVar(key, fallback) {
    return process.env[`${TENANT.toUpperCase()}_${key}`] || process.env[key] || fallback;
  }
};
