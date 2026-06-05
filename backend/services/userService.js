// Service Layer: Business logic for user management
const { getUserByEmail, verifyPassword } = require('../data/userRepository');

function getUserService() {
  return {
    async login(email, password) {
      const user = await getUserByEmail(email);
      if (user && await verifyPassword(user, password)) {
        return { email: user.email, role: user.role };
      }
      return null;
    },
    // Add more business logic methods here
  };
}

module.exports = { getUserService };
