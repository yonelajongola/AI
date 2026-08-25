const crypto = require('crypto');
const logger = require('../logger');

// Generates a new secret value; updating the env var is the operator's responsibility.
async function rotateSecret(secretName) {
  if (typeof secretName !== 'string' || secretName.trim() === '') {
    throw new TypeError('secretName must be a non-empty string');
  }
  const value = crypto.randomBytes(32).toString('hex');
  logger.info({ message: 'New secret value generated', secretName });
  return { value, secretName };
}

module.exports = { rotateSecret };
