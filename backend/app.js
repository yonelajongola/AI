const express = require('express');
const session = require('express-session');

const { ENV, TENANT, isProduction } = require('./config');
const apiRouter = require('./api');
const logger = require('./logger');

function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction,
    maxAge: 1000 * 60 * 60 * 8
  };
}

function createApp() {
  const app = express();

  if (isProduction && !process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is required in production.');
  }

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(session({
    secret: process.env.SESSION_SECRET || 'dev_secret',
    resave: false,
    saveUninitialized: false,
    cookie: getSessionCookieOptions()
  }));

  app.use('/api', apiRouter);

  app.get('/health', (req, res) => {
    logger.info({ message: 'Health check', status: 'ok', tenant: TENANT });
    res.json({ status: 'ok', env: ENV, tenant: TENANT });
  });

  return app;
}

module.exports = { createApp, getSessionCookieOptions };
