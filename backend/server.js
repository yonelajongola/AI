// Entry point for new modular backend
const { ENV, TENANT } = require('./config');
const { createApp } = require('./app');
const logger = require('./logger');
const { HealthMonitor } = require('./services/healthMonitor');
const { scheduleSecretRotation } = require('./security/autoSecretRotation');

const app = createApp();

// Initialize health monitor
const monitor = new HealthMonitor(60000); // Check every 60 seconds
monitor.registerCheck('api', async () => ({ status: 'ok' }));
monitor.registerCheck('database', async () => ({ status: 'ok' }));
monitor.start();

// Schedule automated secret rotation
if (process.env.AZURE_KEY_VAULT_URL) {
  scheduleSecretRotation(['db-password', 'api-key']);
}

const PORT = process.env.PORT || 8001;
const server = app.listen(PORT, () => {
  logger.info(`Modular backend running on port ${PORT} [env=${ENV}, tenant=${TENANT}]`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info({ message: 'SIGTERM received, shutting down gracefully' });
  monitor.stop();
  server.close(() => process.exit(0));
});
