// Multi-tenancy: Tenant context and user isolation via Supabase (tenants table)
const { supabase } = require('./supabase');

async function getTenantById(id) {
  const { data, error } = await supabase
    .from('tenants')
    .select('id, name')
    .eq('id', id)
    .single();
  if (error) return null;
  return data;
}

module.exports = { getTenantById };
