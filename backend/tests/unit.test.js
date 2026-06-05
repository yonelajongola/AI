const assert = require('assert');
const { authenticate } = require('../security/auth');
const { getUserService } = require('../services/userService');

describe('User Service', () => {
  it('returns user on valid credentials', async () => {
    const userService = getUserService();
    const user = await userService.login('test@example.com', 'password123');
    assert.deepStrictEqual(user, { email: 'test@example.com', role: 'admin' });
  });

  it('returns null on invalid credentials', async () => {
    const userService = getUserService();
    const user = await userService.login('invalid@example.com', 'wrongpassword');
    assert.strictEqual(user, null);
  });
});

describe('Auth Middleware', () => {
  it('returns 401 on missing session user', () => {
    let statusCode = null;
    let payload = null;
    const req = { session: {} };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      }
    };

    authenticate(req, res, () => {
      throw new Error('next should not be called');
    });

    assert.strictEqual(statusCode, 401);
    assert.deepStrictEqual(payload, { success: false, message: 'Unauthorized' });
  });

  it('allows requests with a session user', () => {
    let nextCalled = false;
    const req = { session: { user: { email: 'test@example.com', role: 'admin' } } };
    const res = {};

    authenticate(req, res, () => {
      nextCalled = true;
    });

    assert.strictEqual(nextCalled, true);
  });
});
