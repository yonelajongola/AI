// Azure Key Vault integration
const { DefaultAzureCredential } = require('@azure/identity');
const { SecretClient } = require('@azure/keyvault-secrets');

const KEY_VAULT_URL = process.env.AZURE_KEY_VAULT_URL;

function getKeyVaultClient() {
  const credential = new DefaultAzureCredential();
  return new SecretClient(KEY_VAULT_URL, credential);
}

module.exports = { getKeyVaultClient };
