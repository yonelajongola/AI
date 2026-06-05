// Azure Blob Storage integration
const { BlobServiceClient } = require('@azure/storage-blob');

const AZURE_STORAGE_CONNECTION_STRING = process.env.AZURE_STORAGE_CONNECTION_STRING;

function getBlobServiceClient() {
  return BlobServiceClient.fromConnectionString(AZURE_STORAGE_CONNECTION_STRING);
}

module.exports = { getBlobServiceClient };
