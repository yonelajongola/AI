// Automated Health Checks and Monitoring
const logger = require('../logger');
const axios = require('axios');

class HealthMonitor {
  constructor(checkInterval = 60000) { // 60 seconds
    this.checkInterval = checkInterval;
    this.checks = {};
  }

  registerCheck(name, checkFn) {
    this.checks[name] = checkFn;
  }

  async runChecks() {
    const results = {};
    for (const [name, checkFn] of Object.entries(this.checks)) {
      try {
        results[name] = await checkFn();
      } catch (err) {
        results[name] = { status: 'failed', error: err.message };
        logger.warn({ message: 'Health check failed', check: name, error: err.message });
      }
    }
    return results;
  }

  start() {
    this.interval = setInterval(async () => {
      const results = await this.runChecks();
      const allHealthy = Object.values(results).every(r => r.status === 'ok');
      
      logger.info({
        message: 'Health check cycle completed',
        healthy: allHealthy,
        checks: results
      });
    }, this.checkInterval);
    
    logger.info({ message: 'Health monitor started', interval: this.checkInterval });
  }

  stop() {
    clearInterval(this.interval);
    logger.info({ message: 'Health monitor stopped' });
  }
}

module.exports = { HealthMonitor };
