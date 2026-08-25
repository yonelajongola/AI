// File storage via Supabase Storage (replaces Azure Blob Storage)
const { supabase } = require('./supabase');

async function uploadBackup(filename, buffer) {
  const { error } = await supabase.storage
    .from('backups')
    .upload(filename, buffer, { upsert: true });
  if (error) throw error;
}

async function downloadBackup(filename) {
  const { data, error } = await supabase.storage
    .from('backups')
    .download(filename);
  if (error) throw error;
  return data;
}

module.exports = { uploadBackup, downloadBackup };
