// Data Access Layer: User data via Supabase (users table)
const bcrypt = require('bcrypt');
const { supabase } = require('./supabase');

async function getUserByEmail(email) {
  const { data, error } = await supabase
    .from('users')
    .select('email, passwordHash, role')
    .eq('email', email)
    .single();
  if (error) return null;
  return data;
}

async function verifyPassword(user, password) {
  return bcrypt.compare(password, user.passwordHash);
}

module.exports = { getUserByEmail, verifyPassword };
