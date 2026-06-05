// Data migration script: local map to Azure SQL
const { migrateUsers } = require('./azureSql');

function parseLoginPasswordMap(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!raw) {
    return [];
  }

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return [];
  }

  return Object.entries(parsed)
    .map(([email, storedPassword]) => ({
      email: String(email || '').trim().toLowerCase(),
      passwordHash: String(storedPassword || '').trim(),
      role: 'worker'
    }))
    .filter((user) => user.email && user.passwordHash);
}

async function migrateAll() {
  const users = parseLoginPasswordMap(process.env.LOCAL_DEV_LOGIN_PASSWORD_MAP);

  if (users.length === 0) {
    throw new Error('No users found in LOCAL_DEV_LOGIN_PASSWORD_MAP for migration.');
  }

  await migrateUsers(users);
  console.log(`User migration complete. Migrated ${users.length} users.`);
}

migrateAll().catch((error) => {
  console.error('Migration failed:', error.message || error);
  process.exitCode = 1;
});
