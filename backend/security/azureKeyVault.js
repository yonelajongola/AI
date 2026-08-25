// Secrets are read directly from environment variables
function getSecret(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Secret '${name}' is not set in environment variables.`);
  return value;
}

module.exports = { getSecret };
