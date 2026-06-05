const express = require('express');
const session = require('express-session');

const { ENV, TENANT } = require('./config');
const apiRouter = require('./api');
const logger = require('./logger');

function createApp() {
  const app = express();

  app.use(session({
    secret: process.env.SESSION_SECRET || 'dev_secret',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false }
  }));

  app.use('/api', apiRouter);

  app.get('/health', (req, res) => {
    logger.info({ message: 'Health check', status: 'ok', tenant: TENANT });
    res.json({ status: 'ok', env: ENV, tenant: TENANT });
  });

  return app;
}

module.exports = { createApp };
