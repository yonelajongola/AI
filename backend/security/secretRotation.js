// Secret rotation utility (stub)
// In production, integrate with Azure Key Vault SDK
function rotateSecret(secretName) {
  // TODO: Implement Azure Key Vault secret rotation
  console.log(`Rotating secret: ${secretName}`);
}

module.exports = { rotateSecret };
