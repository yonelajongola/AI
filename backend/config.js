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
const isProduction = ENV === 'production' || Boolean(process.env.WEBSITE_SITE_NAME);

function getEnvVar(key, fallback) {
  return process.env[`${TENANT.toUpperCase()}_${key}`] || process.env[key] || fallback;
}

function requireEnvVar(key, fallback) {
  const value = getEnvVar(key, fallback);
  const normalized = typeof value === 'string' ? value.trim() : value;

  if (normalized === undefined || normalized === null || normalized === '') {
    throw new Error(`${key} is required but was not configured.`);
  }

  return normalized;
}

module.exports = {
  ENV,
  TENANT,
  isProduction,
  getEnvVar,
  requireEnvVar
};
