// User upsert via Supabase (replaces Azure SQL)
const { supabase } = require('./supabase');

async function migrateUsers(localUsers) {
  for (const user of localUsers) {
    const { error } = await supabase
      .from('users')
      .upsert(
        { email: user.email, passwordHash: user.passwordHash, role: user.role || 'worker' },
        { onConflict: 'email' }
      );
    if (error) throw error;
  }
}

module.exports = { migrateUsers };
