// Multi-tenancy: Tenant context and user isolation
const tenants = [
  { id: 'default', name: 'FoodieBar HQ' },
  // Add more tenants here
];

function getTenantById(id) {
  return tenants.find(t => t.id === id);
}

module.exports = { getTenantById };
