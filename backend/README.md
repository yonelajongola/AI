# Modular Backend for FoodieBar

This backend is refactored for enterprise readiness:
- Layered architecture (API, Service, Data, Security)
- Easy to extend for multi-tenancy, RBAC, and Azure integration
- Ready for CI/CD and containerization

## Structure
- backend/api: HTTP endpoints
- backend/services: Business logic
- backend/data: Data access
- backend/security: Auth, RBAC, security middleware

## Next Steps
- Integrate with real user DB or Azure Key Vault
- Add RBAC and multi-tenant support
- Add structured logging and monitoring
- Add CI/CD pipeline and IaC templates

To run:
```sh
cd backend
npm install
node server.js
```
