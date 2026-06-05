// Automated Secret Rotation Service
const { SecretClient } = require('@azure/keyvault-secrets');
const { DefaultAzureCredential } = require('@azure/identity');
const crypto = require('crypto');
const logger = require('../logger');

const KEY_VAULT_URL = process.env.AZURE_KEY_VAULT_URL;
const credential = new DefaultAzureCredential();
const client = new SecretClient(KEY_VAULT_URL, credential);

// Rotate a secret every 90 days or on demand
async function rotateSecret(secretName) {
  try {
    const newValue = crypto.randomBytes(32).toString('hex');
    await client.setSecret(secretName, newValue);
    logger.info({ message: 'Secret rotated', secretName, timestamp: new Date() });
    return newValue;
  } catch (err) {
    logger.error({ message: 'Secret rotation failed', secretName, error: err.message });
    throw err;
  }
}

// Schedule automatic rotation every 90 days
function scheduleSecretRotation(secretNames = ['db-password', 'api-key']) {
  const ROTATION_INTERVAL = 90 * 24 * 60 * 60 * 1000; // 90 days
  
  secretNames.forEach(secretName => {
    setInterval(async () => {
      try {
        await rotateSecret(secretName);
      } catch (err) {
        logger.error({ message: 'Scheduled rotation failed', secretName });
      }
    }, ROTATION_INTERVAL);
  });
  
  logger.info({ message: 'Secret rotation scheduled', secrets: secretNames });
}

module.exports = { rotateSecret, scheduleSecretRotation };
