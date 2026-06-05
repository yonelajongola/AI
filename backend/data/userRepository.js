// Data Access Layer: User data and password verification
const bcrypt = require('bcrypt');
const users = [
  {
    email: 'test@example.com',
    passwordHash: bcrypt.hashSync('password123', 10),
    role: 'admin'
  }
];

async function getUserByEmail(email) {
  return users.find(u => u.email === email);
}

async function verifyPassword(user, password) {
  return bcrypt.compare(password, user.passwordHash);
}

module.exports = { getUserByEmail, verifyPassword };
