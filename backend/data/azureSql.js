// Azure SQL integration using mssql
const sql = require('mssql');

const config = {
  user: process.env.AZURE_SQL_USER,
  password: process.env.AZURE_SQL_PASSWORD,
  server: process.env.AZURE_SQL_SERVER, // e.g. 'your-server.database.windows.net'
  database: process.env.AZURE_SQL_DB,
  options: {
    encrypt: true
  }
};

async function getConnection() {
  return sql.connect(config);
}

async function migrateUsers(localUsers) {
  const pool = await getConnection();
  await pool.request().query(`
    IF OBJECT_ID('dbo.Users', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.Users (
        email NVARCHAR(320) NOT NULL PRIMARY KEY,
        passwordHash NVARCHAR(512) NOT NULL,
        role NVARCHAR(100) NOT NULL,
        updatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
      )
    END
  `);

  for (const user of localUsers) {
    await pool.request()
      .input('email', sql.NVarChar, user.email)
      .input('passwordHash', sql.NVarChar, user.passwordHash)
      .input('role', sql.NVarChar, user.role)
      .query(`
        MERGE dbo.Users AS target
        USING (SELECT @email AS email) AS source
        ON target.email = source.email
        WHEN MATCHED THEN
          UPDATE SET passwordHash = @passwordHash, role = @role, updatedAt = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN
          INSERT (email, passwordHash, role)
          VALUES (@email, @passwordHash, @role);
      `);
  }

  await pool.close();
}

module.exports = { getConnection, migrateUsers };
