# FOODIEBAR Staff Credentials & Vault Structure

## Local Development Setup

Use unique per-user passwords stored in Azure Key Vault for non-local environments.

The password map in `.env.local` should contain unique, strong per-user passwords for local-only testing.

Supported stored credential formats:

- Plaintext legacy value: `temporary-password`
- PBKDF2 hash: `pbkdf2$<iterations>$<salt>$<hexDigest>`
- scrypt hash: `scrypt$<salt>$<hexDigest>`

Use hashed values for any shared or long-lived environment.

---

## Staff Directory & Credentials

### 👔 Management
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB001 | Nia Moyo | Owner | nia.moyo@foodiebar.example | <set-in-key-vault-or-env> | Management | R52,000 |
| FB002 | Kito Mara | Manager | kito.mara@foodiebar.example | <set-in-key-vault-or-env> | Management | R37,000 |
| FB003 | Zola Nene | Assistant Manager | zola.nene@foodiebar.example | <set-in-key-vault-or-env> | Management | R31,500 |

### 👨‍💼 Operations & Supervision
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB019 | Ayo Kane | Supervisor | ayo.kane@foodiebar.example | <set-in-key-vault-or-env> | Operations | R23,000 |

### 🍽️ Front of House
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB028 | Mia Sena | Waiter | mia.sena@foodiebar.example | <set-in-key-vault-or-env> | Front of House | R13,800 |
| FB037 | Lena Dube | Cashier | lena.dube@foodiebar.example | <set-in-key-vault-or-env> | Front of House | R14,500 |

### 👨‍🍳 Kitchen
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB041 | Sami Noor | Cook | sami.noor@foodiebar.example | <set-in-key-vault-or-env> | Kitchen | R16,800 |
| FB044 | Bora Kendi | Grill Operator | bora.kendi@foodiebar.example | <set-in-key-vault-or-env> | Kitchen | R16,100 |
| FB045 | Niko Tale | Fryer Operator | niko.tale@foodiebar.example | <set-in-key-vault-or-env> | Kitchen | R15,700 |

### 📦 Support & Logistics
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB052 | Rami Nelo | Cleaner | rami.nelo@foodiebar.example | <set-in-key-vault-or-env> | Support | R12,900 |
| FB055 | Tomi Abe | Driver | tomi.abe@foodiebar.example | <set-in-key-vault-or-env> | Logistics | R15,700 |
| FB058 | Sori Vale | Stock Controller | sori.vale@foodiebar.example | <set-in-key-vault-or-env> | Inventory | R21,200 |

### 🏢 Administration
| Employee ID | Name | Role | Email | Password | Department | Salary |
|---|---|---|---|---|---|---|
| FB061 | Rita Vale | HR/Admin | rita.vale@foodiebar.example | <set-in-key-vault-or-env> | Admin | R27,500 |
| FB064 | Lilo Yen | Marketing | lilo.yen@foodiebar.example | <set-in-key-vault-or-env> | Admin | R24,800 |
| FB070 | Jules Mina | IT Support | jules.mina@foodiebar.example | <set-in-key-vault-or-env> | IT | R29,000 |

---

## Azure Key Vault Setup (Production)

When deploying to Azure App Service, set up two secrets in Azure Key Vault:

### Secret 1: `StaffDirectoryJson`
Contains the staff directory data in JSON format:

```json
{
  "staffList": [
    {
      "empId": "FB001",
      "firstName": "Nia",
      "lastName": "Moyo",
      "role": "Owner",
      "department": "Management",
      "salaryZar": 52000,
      "shift": "Day",
      "email": "nia.moyo@foodiebar.example",
      "employmentType": "Full-Time",
      "startDate": "2023-01-15",
      "managerName": "Candice Adams",
      "active": true
    },
    {
      "empId": "FB002",
      "firstName": "Kito",
      "lastName": "Mara",
      "role": "Manager",
      "department": "Management",
      "salaryZar": 37000,
      "shift": "Day",
      "email": "kito.mara@foodiebar.example",
      "employmentType": "Full-Time",
      "startDate": "2023-02-01",
      "managerName": "Nia Moyo",
      "active": true
    }
    // ... all 15 staff members
  ]
}
```

### Secret 2: `StaffLoginPasswordMapJson`
Contains the password mapping:

```json
{
  "nia.moyo@foodiebar.example": "pbkdf2$210000$unique-salt$hex-digest",
  "kito.mara@foodiebar.example": "scrypt$unique-salt$hex-digest"
}
```

---

## How to Set Up in Azure Portal

1. **Create Key Vault** (if not exists)
   ```bash
   az keyvault create --name <vault-name> --resource-group <rg> --location <location>
   ```

2. **Create StaffDirectoryJson Secret**
   ```bash
   az keyvault secret set \
     --vault-name <vault-name> \
     --name "StaffDirectoryJson" \
     --file staff-directory.json
   ```

3. **Create StaffLoginPasswordMapJson Secret**
   ```bash
   az keyvault secret set \
     --vault-name <vault-name> \
     --name "StaffLoginPasswordMapJson" \
     --file password-map.json
   ```

4. **Configure App Service**
   ```bash
   az webapp config appsettings set \
     --resource-group <rg> \
     --name <app-name> \
     --settings KEY_VAULT_NAME="<vault-name>"
   ```

5. **Assign Managed Identity**
   - App Service → Identity → Enable System Assigned
   - Key Vault → Access Control → Add "Key Vault Secrets User" role to the service principal

---

## Local Testing

To use the local `.env.local` setup:

```bash
npm install
npm start
```

Visit: `http://localhost:8000/login.html`

**Quick Login Method** (no password needed):
- Use the 🚀 Quick Profile Selector dropdown
- Choose role + worker profile
- Click "Quick Login →"

**Password Login Method**:
- Use any staff email from the table above
- Password: `<set-in-key-vault-or-env>`
- Click "Sign In"

---

## Environment Variables

| Variable | Value | Purpose |
|---|---|---|
| `KEY_VAULT_NAME` | Empty (local) or vault name (prod) | Azure Key Vault reference |
| `LOCAL_DEV_AUTH_ENABLED` | `true` | Enable local dev mode |
| `LOCAL_DEV_LOGIN_PASSWORD_MAP` | JSON object | Maps emails to passwords |
| `STAFF_SECRET_NAME` | `StaffDirectoryJson` | Key Vault secret name for staff |
| `LOGIN_PASSWORD_SECRET_NAME` | `StaffLoginPasswordMapJson` | Key Vault secret name for passwords |

---

## Dashboard Access by Role

Once logged in, each role sees their specific dashboard:

- **Owner/Manager**: Full business operations & payroll view
- **Assistant Manager**: Shift monitoring & coverage only
- **Supervisor**: Live operations floor control
- **Marketing**: Sales performance & campaign analytics
- **IT Support**: System monitoring & security
- **Inventory**: Stock control & reorder management
- **HR/Admin**: Employee records & payroll
- **Front of House**: Personal shift & payslip only
- **Support/Logistics**: Role-specific task dashboards

All data is synced with the vault structure, ensuring consistency across dev and production environments.
