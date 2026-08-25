// Secret rotation is handled externally via the hosting platform (Render env vars, Doppler, etc.)
const logger = require('../logger');

function scheduleSecretRotation(secretNames = []) {
  logger.info({ message: 'Secret rotation delegated to platform environment variables', secrets: secretNames });
}

module.exports = { scheduleSecretRotation };
