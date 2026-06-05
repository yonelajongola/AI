// Data Access Layer: User data and password verification
const bcrypt = require('bcrypt');
const users = [
  // Example user; replace with DB or env integration
  { email: 'admin@foodiebar.com', passwordHash: '$2b$10$example', role: 'admin' }
];

async function getUserByEmail(email) {
  return users.find(u => u.email === email);
}

async function verifyPassword(user, password) {
  return bcrypt.compare(password, user.passwordHash);
}

module.exports = { getUserByEmail, verifyPassword };
