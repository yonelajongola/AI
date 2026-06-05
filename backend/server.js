// Entry point for new modular backend
const express = require('express');
const session = require('express-session');

const { ENV, TENANT } = require('./config');
const apiRouter = require('./api');
const logger = require('./logger');
const { HealthMonitor } = require('./services/healthMonitor');
const { scheduleSecretRotation } = require('./security/autoSecretRotation');

const app = express();

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev_secret',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false }
}));

app.use('/api', apiRouter);

// Health check endpoint
app.get('/health', (req, res) => {
  logger.info({ message: 'Health check', status: 'ok', tenant: TENANT });
  res.json({ status: 'ok', env: ENV, tenant: TENANT });
});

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
app.listen(PORT, () => {
  logger.info(`Modular backend running on port ${PORT} [env=${ENV}, tenant=${TENANT}]`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info({ message: 'SIGTERM received, shutting down gracefully' });
  monitor.stop();
  process.exit(0);
});
