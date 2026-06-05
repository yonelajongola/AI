#!/usr/bin/env bash
set -euo pipefail
set -f

# Azure Secure Lab bootstrap script.
# This script provisions core resources and security controls from the CLI runbook.

LOCATION="${LOCATION:-brazilsouth}"
RG="${RG:-rg-zjongola-student-sec}"
LAW="${LAW:-law-sec-lab}"
NSG="${NSG:-nsg-sec-lab}"
KV="${KV:-kvseclab$RANDOM}"
APP_PLAN="${APP_PLAN:-asp-sec-lab}"
APP_NAME="${APP_NAME:-app-sec-lab-$RANDOM}"
ACTION_GROUP="${ACTION_GROUP:-ag-sec-lab}"
ALERT_EMAIL="${ALERT_EMAIL:-zjongola@gmail.com}"
STAFF_SECRET_NAME="${STAFF_SECRET_NAME:-StaffDirectoryJson}"
# Entra ID app registration — optional; if set, configure-dashboard-azure-auth.sh is invoked
AAD_CLIENT_ID="${AAD_CLIENT_ID:-}"
AAD_CLIENT_SECRET="${AAD_CLIENT_SECRET:-}"
# Role mapping: CSV lists of Entra role/group claim values mapped to each dashboard role
APP_ROLE_OWNER_MATCHES="${APP_ROLE_OWNER_MATCHES:-owner}"
APP_ROLE_MANAGER_MATCHES="${APP_ROLE_MANAGER_MATCHES:-manager}"
APP_ROLE_ASSISTANT_MANAGER_MATCHES="${APP_ROLE_ASSISTANT_MANAGER_MATCHES:-assistant-manager,assistant_manager}"
APP_ROLE_WORKER_MATCHES="${APP_ROLE_WORKER_MATCHES:-worker}"
WORKER_PROFILE_CLAIMS="${WORKER_PROFILE_CLAIMS:-extension_workerprofile,workerprofile,worker_profile,jobtitle}"
DRY_RUN="${DRY_RUN:-false}"
ENABLE_DEFENDER="${ENABLE_DEFENDER:-true}"
ENABLE_SENTINEL="${ENABLE_SENTINEL:-true}"
ENABLE_SUB_ACTIVITY_DIAGNOSTICS="${ENABLE_SUB_ACTIVITY_DIAGNOSTICS:-true}"
SUB_ACTIVITY_DIAGNOSTIC_NAME="${SUB_ACTIVITY_DIAGNOSTIC_NAME:-sub-activity-to-law}"
SENTINEL_CONNECTOR_ID="${SENTINEL_CONNECTOR_ID:-asc-default}"
# Security Events VM (off by default — requires VM compute quota in the subscription)
ENABLE_SECURITY_EVENTS_VM="${ENABLE_SECURITY_EVENTS_VM:-false}"
VM_NAME="${VM_NAME:-vm-sec-win}"
VM_SIZE="${VM_SIZE:-Standard_B1s}"
VM_ADMIN_USER="${VM_ADMIN_USER:-labadmin}"
VM_VNET="${VM_VNET:-vnet-sec-lab}"
VM_SUBNET="${VM_SUBNET:-default}"
DCR_NAME="${DCR_NAME:-dcr-sec-windows-events}"

run_cmd() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[DRY-RUN] $*"
  else
    eval "$@"
  fi
}

ensure_provider() {
  local namespace="$1"
  local state
  state="$(az provider show --namespace "$namespace" --query registrationState -o tsv 2>/dev/null || true)"
  if [[ "$state" != "Registered" ]]; then
    echo "Registering provider: $namespace"
    az provider register --namespace "$namespace" --wait >/dev/null
  fi
}

precheck_appservice_quota() {
  local rg="$1"
  local location="$2"
  local test_plan="asp-quota-check-$RANDOM"
  local err_file
  err_file="$(mktemp)"

  if az appservice plan create \
    --name "$test_plan" \
    --resource-group "$rg" \
    --location "$location" \
    --sku B1 \
    --is-linux >/dev/null 2>"$err_file"; then
    az appservice plan delete --name "$test_plan" --resource-group "$rg" --yes >/dev/null 2>&1 || true
    rm -f "$err_file"
    return 0
  fi

  if az appservice plan create \
    --name "$test_plan" \
    --resource-group "$rg" \
    --location "$location" \
    --sku F1 >/dev/null 2>>"$err_file"; then
    az appservice plan delete --name "$test_plan" --resource-group "$rg" --yes >/dev/null 2>&1 || true
    rm -f "$err_file"
    return 0
  fi

  echo "App Service quota precheck failed for location '$location'."
  if grep -qi "Current Limit (Basic VMs): 0\|Current Limit (Free VMs): 0" "$err_file"; then
    echo "No App Service quota is available (Basic/Free). Request quota increase in Azure Portal."
  fi
  echo "Open quota page: https://portal.azure.com/#view/Microsoft_Azure_Capacity/QuotaMenuBlade/~/overview"
  rm -f "$err_file"
  return 1
}

run_monitor_cmd() {
  local cmd="$1"
  local attempts=0
  local max_attempts=6
  local err_file
  err_file="$(mktemp)"

  while (( attempts < max_attempts )); do
    if eval "$cmd" >/dev/null 2>"$err_file"; then
      rm -f "$err_file"
      return 0
    fi

    if grep -qi "Please register the subscription .* with Microsoft.Insights" "$err_file"; then
      echo "Microsoft.Insights not ready yet; retrying monitor command..."
      az provider register --namespace Microsoft.Insights --wait >/dev/null || true
      sleep 10
      attempts=$((attempts + 1))
      continue
    fi

    cat "$err_file"
    rm -f "$err_file"
    return 1
  done

  cat "$err_file"
  rm -f "$err_file"
  return 1
}

put_arm_json() {
  local uri="$1"
  local payload_file="$2"
  local token
  token="$(az account get-access-token --resource https://management.azure.com/ --query accessToken -o tsv)"
  curl -fsS -X PUT \
    -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" \
    --data-binary "@$payload_file" \
    "$uri" >/dev/null
}

enable_defender_plans() {
  local plans=(AppServices KeyVaults Arm CloudPosture StorageAccounts Containers)
  local plan

  for plan in "${plans[@]}"; do
    az rest \
      --method PUT \
      --uri "https://management.azure.com/subscriptions/$SUBSCRIPTION_ID/providers/Microsoft.Security/pricings/$plan?api-version=2024-01-01" \
      --body '{"properties":{"pricingTier":"Standard"}}' >/dev/null
  done
}

ensure_sentinel_solution() {
  if az resource show \
    --resource-group "$RG" \
    --resource-type Microsoft.OperationsManagement/solutions \
    --name "SecurityInsights($LAW)" >/dev/null 2>&1; then
    return 0
  fi

  az resource create \
    --resource-group "$RG" \
    --resource-type Microsoft.OperationsManagement/solutions \
    --name "SecurityInsights($LAW)" \
    --is-full-object \
    --properties "{\"location\":\"$LOCATION\",\"plan\":{\"name\":\"SecurityInsights($LAW)\",\"product\":\"OMSGallery/SecurityInsights\",\"publisher\":\"Microsoft\",\"promotionCode\":\"\"},\"properties\":{\"workspaceResourceId\":\"$LAW_ID\"},\"name\":\"SecurityInsights($LAW)\",\"type\":\"Microsoft.OperationsManagement/solutions\"}" >/dev/null
}

ensure_sentinel_onboarding() {
  local payload_file
  payload_file="$(mktemp)"
  printf '{"properties":{}}' > "$payload_file"

  put_arm_json \
    "https://management.azure.com/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.OperationalInsights/workspaces/$LAW/providers/Microsoft.SecurityInsights/onboardingStates/default?api-version=2024-03-01" \
    "$payload_file"

  rm -f "$payload_file"
}

ensure_sentinel_defender_connector() {
  local payload_file
  payload_file="$(mktemp)"

  jq -n \
    --arg subscription_id "$SUBSCRIPTION_ID" \
    '{kind:"AzureSecurityCenter",properties:{subscriptionId:$subscription_id,dataTypes:{alerts:{state:"Enabled"}}}}' > "$payload_file"

  put_arm_json \
    "https://management.azure.com/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.OperationalInsights/workspaces/$LAW/providers/Microsoft.SecurityInsights/dataConnectors/$SENTINEL_CONNECTOR_ID?api-version=2024-03-01" \
    "$payload_file"

  rm -f "$payload_file"
}

ensure_subscription_activity_diagnostics() {
  local logs_json
  logs_json='[{"category":"Administrative","enabled":true},{"category":"Security","enabled":true},{"category":"ServiceHealth","enabled":true},{"category":"Alert","enabled":true},{"category":"Recommendation","enabled":true},{"category":"Policy","enabled":true},{"category":"Autoscale","enabled":true},{"category":"ResourceHealth","enabled":true}]'

  az monitor diagnostic-settings subscription create \
    --name "$SUB_ACTIVITY_DIAGNOSTIC_NAME" \
    --subscription "$SUBSCRIPTION_ID" \
    --workspace "$LAW_ID" \
    --logs "$logs_json" >/dev/null
}

ensure_security_events_vm() {
  # Skip VM flow when compute quota/SKU is unavailable in this region.
  local usage_count
  usage_count="$(az vm list-usage --location "$LOCATION" -o json 2>/dev/null | jq 'length' 2>/dev/null || echo 0)"
  if [[ "$usage_count" == "0" ]]; then
    echo "Skipping Windows VM provisioning: no VM compute quota in '$LOCATION'."
    echo "Request quota: https://portal.azure.com/#view/Microsoft_Azure_Capacity/QuotaMenuBlade/~/overview"
    return 0
  fi

  local sku_count
  sku_count="$(az vm list-skus --location "$LOCATION" --resource-type virtualMachines --size "$VM_SIZE" -o json 2>/dev/null | jq 'length' 2>/dev/null || echo 0)"
  if [[ "$sku_count" == "0" ]]; then
    echo "Skipping Windows VM provisioning: VM size '$VM_SIZE' unavailable in '$LOCATION'."
    return 0
  fi

  # Step 1: Generate a password and store it in Key Vault.
  local admin_password
  admin_password="$(cat /proc/sys/kernel/random/uuid | tr -d '-' | cut -c1-16)!Aa1"
  az keyvault secret set \
    --vault-name "$KV" \
    --name "VmSecWinAdminPassword" \
    --value "$admin_password" >/dev/null

  # Step 2: Create a VNet + subnet if they don't already exist.
  if ! az network vnet show --resource-group "$RG" --name "$VM_VNET" >/dev/null 2>&1; then
    az network vnet create \
      --resource-group "$RG" \
      --name "$VM_VNET" \
      --location "$LOCATION" \
      --address-prefix "10.0.0.0/16" \
      --subnet-name "$VM_SUBNET" \
      --subnet-prefix "10.0.0.0/24" >/dev/null
  fi

  # Step 3: Deploy Windows VM via ARM template to work around local az vm create issues.
  local template_file
  template_file="$(mktemp --suffix=.json)"
  local subnet_id
  subnet_id="/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.Network/virtualNetworks/$VM_VNET/subnets/$VM_SUBNET"
  local nsg_id
  nsg_id="$(az network nsg show --resource-group "$RG" --name "$NSG" --query id -o tsv)"

  jq -n \
    --arg location "$LOCATION" \
    --arg vm_name "$VM_NAME" \
    --arg vm_size "$VM_SIZE" \
    --arg admin_user "$VM_ADMIN_USER" \
    --arg admin_password "$admin_password" \
    --arg subnet_id "$subnet_id" \
    --arg nsg_id "$nsg_id" \
    '{
      "$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
      contentVersion: "1.0.0.0",
      resources: [
        {
          type: "Microsoft.Network/networkInterfaces",
          apiVersion: "2023-04-01",
          name: "\($vm_name)-nic",
          location: $location,
          properties: {
            ipConfigurations: [{
              name: "ipconfig1",
              properties: {
                privateIPAllocationMethod: "Dynamic",
                subnet: {id: $subnet_id}
              }
            }],
            networkSecurityGroup: {id: $nsg_id}
          }
        },
        {
          type: "Microsoft.Compute/virtualMachines",
          apiVersion: "2023-03-01",
          name: $vm_name,
          location: $location,
          dependsOn: ["[resourceId(\"Microsoft.Network/networkInterfaces\",\"\($vm_name)-nic\")]"],
          properties: {
            hardwareProfile: {vmSize: $vm_size},
            osProfile: {
              computerName: $vm_name,
              adminUsername: $admin_user,
              adminPassword: $admin_password,
              windowsConfiguration: {provisionVMAgent: true, enableAutomaticUpdates: true}
            },
            storageProfile: {
              imageReference: {
                publisher: "MicrosoftWindowsServer",
                offer: "WindowsServer",
                sku: "2022-datacenter-azure-edition",
                version: "latest"
              },
              osDisk: {
                createOption: "FromImage",
                managedDisk: {storageAccountType: "StandardSSD_LRS"},
                deleteOption: "Delete"
              }
            },
            networkProfile: {
              networkInterfaces: [{
                id: "[resourceId(\"Microsoft.Network/networkInterfaces\",\"\($vm_name)-nic\")]",
                properties: {deleteOption: "Delete"}
              }]
            },
            diagnosticsProfile: {bootDiagnostics: {enabled: false}}
          }
        }
      ]
    }' > "$template_file"

  if az vm show --resource-group "$RG" --name "$VM_NAME" >/dev/null 2>&1; then
    echo "VM '$VM_NAME' already exists; reusing it."
  else
    echo "Deploying Windows VM $VM_NAME via ARM template..."
    az deployment group create \
      --resource-group "$RG" \
      --template-file "$template_file" \
      --parameters "{}" >/dev/null
  fi
  rm -f "$template_file"

  # Step 4: Install Azure Monitor Agent on the VM.
  echo "Installing Azure Monitor Agent on $VM_NAME..."
  az vm extension set \
    --resource-group "$RG" \
    --vm-name "$VM_NAME" \
    --name "AzureMonitorWindowsAgent" \
    --publisher "Microsoft.Azure.Monitor" \
    --version "1.0" \
    --auto-upgrade-minor-version true \
    --settings '{}' >/dev/null

  # Step 5: Create a Data Collection Rule for Windows Security Events.
  local dcr_file
  dcr_file="$(mktemp --suffix=.json)"
  jq -n \
    --arg location "$LOCATION" \
    --arg law_id "$LAW_ID" \
    '{
      location: $location,
      properties: {
        dataSources: {
          windowsEventLogs: [{
            name: "securityEvents",
            streams: ["Microsoft-SecurityEvent"],
            xPathQueries: ["Security!*[System[(Level=1 or Level=2 or Level=3 or Level=4 or Level=0)]]"]
          }]
        },
        destinations: {
          logAnalytics: [{
            name: "lawdest",
            workspaceResourceId: $law_id
          }]
        },
        dataFlows: [{
          streams: ["Microsoft-SecurityEvent"],
          destinations: ["lawdest"]
        }]
      }
    }' > "$dcr_file"

  local dcr_id
  if az monitor data-collection rule show --resource-group "$RG" --name "$DCR_NAME" >/dev/null 2>&1; then
    echo "Data Collection Rule '$DCR_NAME' already exists; reusing it."
  else
    az monitor data-collection rule create \
      --resource-group "$RG" \
      --name "$DCR_NAME" \
      --location "$LOCATION" \
      --rule-file "$dcr_file" >/dev/null
  fi
  rm -f "$dcr_file"

  dcr_id="$(az monitor data-collection rule show \
    --resource-group "$RG" \
    --name "$DCR_NAME" \
    --query id -o tsv)"

  # Step 6: Associate the DCR with the VM.
  local vm_id
  vm_id="$(az vm show --resource-group "$RG" --name "$VM_NAME" --query id -o tsv)"
  if az monitor data-collection rule association show --name "assoc-$DCR_NAME" --resource "$vm_id" >/dev/null 2>&1; then
    echo "DCR association 'assoc-$DCR_NAME' already exists; reusing it."
  else
    az monitor data-collection rule association create \
      --name "assoc-$DCR_NAME" \
      --rule-id "$dcr_id" \
      --resource "$vm_id" >/dev/null
  fi

  # Step 7: Create Sentinel Windows Security Events connector via ARM.
  local payload_file
  payload_file="$(mktemp)"
  jq -n '{kind:"WindowsSecurityEvents",properties:{dataTypes:{windowsSecurityEventCollectionTier:"All"}}}' > "$payload_file"

  put_arm_json \
    "https://management.azure.com/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.OperationalInsights/workspaces/$LAW/providers/Microsoft.SecurityInsights/dataConnectors/sec-events-windows?api-version=2024-03-01" \
    "$payload_file" || true   # connector may require Sentinel SIEM connector license; log failure but continue

  rm -f "$payload_file"
  echo "Windows Security Events VM provisioning complete: $VM_NAME"
}

if ! command -v az >/dev/null 2>&1; then
  echo "Azure CLI (az) is required."
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required."
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "jq is required."
  exit 1
fi

SUBSCRIPTION_ID="$(az account show --query id -o tsv)"

echo "Using subscription: $SUBSCRIPTION_ID"
echo "Resource group: $RG"
echo "Dry run: $DRY_RUN"

if [[ "$DRY_RUN" != "true" ]]; then
  ensure_provider "Microsoft.OperationalInsights"
  ensure_provider "Microsoft.Network"
  ensure_provider "Microsoft.KeyVault"
  ensure_provider "Microsoft.Web"
  ensure_provider "Microsoft.Insights"
  ensure_provider "Microsoft.Security"
  ensure_provider "Microsoft.SecurityInsights"
  ensure_provider "Microsoft.OperationsManagement"
fi

run_cmd "az group create --name \"$RG\" --location \"$LOCATION\" >/dev/null"

echo "Creating Log Analytics workspace..."
run_cmd "az monitor log-analytics workspace create \
  --resource-group "$RG" \
  --workspace-name "$LAW" \
  --location "$LOCATION" >/dev/null"

echo "Creating NSG and deny rules..."
run_cmd "az network nsg create --resource-group \"$RG\" --name \"$NSG\" --location \"$LOCATION\" >/dev/null"
run_cmd "az network nsg rule create \
  --resource-group "$RG" \
  --nsg-name "$NSG" \
  --name deny-ssh-internet \
  --priority 100 \
  --direction Inbound \
  --access Deny \
  --protocol Tcp \
  --source-address-prefixes "\*" \
  --source-port-ranges "\*" \
  --destination-address-prefixes "\*" \
  --destination-port-ranges 22 >/dev/null"
run_cmd "az network nsg rule create \
  --resource-group "$RG" \
  --nsg-name "$NSG" \
  --name deny-rdp-internet \
  --priority 110 \
  --direction Inbound \
  --access Deny \
  --protocol Tcp \
  --source-address-prefixes "\*" \
  --source-port-ranges "\*" \
  --destination-address-prefixes "\*" \
  --destination-port-ranges 3389 >/dev/null"

echo "Creating Key Vault and secret..."
run_cmd "az keyvault create \
  --name "$KV" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --enable-rbac-authorization true >/dev/null"

if [[ "$DRY_RUN" == "true" ]]; then
  run_cmd "az keyvault secret set \
    --vault-name "$KV" \
    --name "DbPassword" \
    --value "ChangeMe-OnlyForLab-123!" >/dev/null"
  run_cmd "az keyvault secret set \
    --vault-name \"$KV\" \
    --name \"$STAFF_SECRET_NAME\" \
    --value '{example-staff-json}' >/dev/null"
else
  KV_ID="$(az keyvault show --name "$KV" --query id -o tsv)"
  CURRENT_USER_OBJECT_ID="$(az ad signed-in-user show --query id -o tsv 2>/dev/null || true)"

  if [[ -n "$CURRENT_USER_OBJECT_ID" ]]; then
    az role assignment create \
      --assignee-object-id "$CURRENT_USER_OBJECT_ID" \
      --assignee-principal-type User \
      --role "Key Vault Administrator" \
      --scope "$KV_ID" >/dev/null || true
  fi

  SECRET_SET=false
  for _ in {1..18}; do
    if az keyvault secret set \
      --vault-name "$KV" \
      --name "DbPassword" \
      --value "ChangeMe-OnlyForLab-123!" >/dev/null 2>&1; then
      SECRET_SET=true
      break
    fi
    sleep 10
  done

  if [[ "$SECRET_SET" != "true" ]]; then
    echo "Failed to set Key Vault secret after waiting for RBAC propagation."
    exit 1
  fi

  STAFF_EXAMPLE_JSON='{"staffList":[{"empId":"FBXXX","firstName":"Sample","lastName":"User","role":"Role","department":"Department","salaryZar":0,"shift":"Day","email":"sample.user@example.com"}]}'
  az keyvault secret set \
    --vault-name "$KV" \
    --name "$STAFF_SECRET_NAME" \
    --value "$STAFF_EXAMPLE_JSON" >/dev/null
fi

echo "Creating App Service and managed identity..."
APP_RUNTIME="NODE:20-lts"
APP_AVAILABLE=true
if [[ "$DRY_RUN" == "true" ]]; then
  run_cmd "az appservice plan create \
    --name \"$APP_PLAN\" \
    --resource-group \"$RG\" \
    --location \"$LOCATION\" \
    --sku B1 \
    --is-linux >/dev/null"
  run_cmd "az webapp create \
    --name \"$APP_NAME\" \
    --resource-group \"$RG\" \
    --plan \"$APP_PLAN\" \
    --runtime \"$APP_RUNTIME\" >/dev/null"
else
  if ! precheck_appservice_quota "$RG" "$LOCATION"; then
    APP_AVAILABLE=false
    echo "Skipping App Service provisioning because quota precheck failed."
  fi

  if [[ "$APP_AVAILABLE" == "true" ]]; then
    if ! az appservice plan create \
      --name "$APP_PLAN" \
      --resource-group "$RG" \
      --location "$LOCATION" \
      --sku B1 \
      --is-linux >/dev/null 2>&1; then
      echo "B1 Linux plan unavailable in this subscription/region. Falling back to F1 Windows plan."
      if az appservice plan create \
        --name "$APP_PLAN" \
        --resource-group "$RG" \
        --location "$LOCATION" \
        --sku F1 >/dev/null 2>&1; then
        APP_RUNTIME="NODE|20-lts"
      else
        APP_AVAILABLE=false
        echo "App Service plan creation skipped: no available App Service quota in this subscription."
      fi
    fi
  fi

  if [[ "$APP_AVAILABLE" == "true" ]]; then
    az webapp create \
      --name "$APP_NAME" \
      --resource-group "$RG" \
      --plan "$APP_PLAN" \
      --runtime "$APP_RUNTIME" >/dev/null
  fi
fi

if [[ "$DRY_RUN" == "true" ]]; then
  APP_PRINCIPAL_ID="<dry-run-principal-id>"
  KV_ID="/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.KeyVault/vaults/$KV"
else
  if [[ "$APP_AVAILABLE" == "true" ]]; then
    APP_PRINCIPAL_ID="$(az webapp identity assign --name "$APP_NAME" --resource-group "$RG" --query principalId -o tsv)"
  else
    APP_PRINCIPAL_ID=""
  fi
fi

if [[ -n "$APP_PRINCIPAL_ID" ]]; then
  run_cmd "az role assignment create \
    --assignee-object-id "$APP_PRINCIPAL_ID" \
    --assignee-principal-type ServicePrincipal \
    --role "Key Vault Secrets User" \
    --scope "$KV_ID" >/dev/null"

  run_cmd "az webapp config appsettings set \
    --name \"$APP_NAME\" \
    --resource-group \"$RG\" \
    --settings KEY_VAULT_NAME=\"$KV\" STAFF_SECRET_NAME=\"$STAFF_SECRET_NAME\" \
      APP_ROLE_OWNER_MATCHES=\"$APP_ROLE_OWNER_MATCHES\" \
      APP_ROLE_MANAGER_MATCHES=\"$APP_ROLE_MANAGER_MATCHES\" \
      APP_ROLE_ASSISTANT_MANAGER_MATCHES=\"$APP_ROLE_ASSISTANT_MANAGER_MATCHES\" \
      APP_ROLE_WORKER_MATCHES=\"$APP_ROLE_WORKER_MATCHES\" \
      WORKER_PROFILE_CLAIMS=\"$WORKER_PROFILE_CLAIMS\" >/dev/null"

  if [[ -n "$AAD_CLIENT_ID" ]]; then
    echo "Configuring App Service Authentication with Microsoft Entra ID..."
    TENANT_ID="${TENANT_ID:-$(az account show --query tenantId -o tsv 2>/dev/null)}"
    KV_NAME="$KV" RG="$RG" APP_NAME="$APP_NAME" \
      AAD_CLIENT_ID="$AAD_CLIENT_ID" \
      AAD_CLIENT_SECRET="$AAD_CLIENT_SECRET" \
      TENANT_ID="$TENANT_ID" \
      STAFF_SECRET_NAME="$STAFF_SECRET_NAME" \
      APP_ROLE_OWNER_MATCHES="$APP_ROLE_OWNER_MATCHES" \
      APP_ROLE_MANAGER_MATCHES="$APP_ROLE_MANAGER_MATCHES" \
      APP_ROLE_ASSISTANT_MANAGER_MATCHES="$APP_ROLE_ASSISTANT_MANAGER_MATCHES" \
      APP_ROLE_WORKER_MATCHES="$APP_ROLE_WORKER_MATCHES" \
      WORKER_PROFILE_CLAIMS="$WORKER_PROFILE_CLAIMS" \
      ASSIGN_KEY_VAULT_ROLE=false \
      DRY_RUN="$DRY_RUN" \
      "$(dirname "$0")/configure-dashboard-azure-auth.sh"
  fi
fi

echo "Configuring diagnostics and alerting..."
if [[ "$DRY_RUN" == "true" ]]; then
  LAW_ID="/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.OperationalInsights/workspaces/$LAW"
else
  LAW_ID="$(az monitor log-analytics workspace show --resource-group "$RG" --workspace-name "$LAW" --query id -o tsv)"
fi

if [[ "$DRY_RUN" != "true" && "$ENABLE_DEFENDER" == "true" ]]; then
  echo "Enabling Defender for Cloud plans..."
  enable_defender_plans
fi

if [[ "$DRY_RUN" != "true" && "$ENABLE_SUB_ACTIVITY_DIAGNOSTICS" == "true" ]]; then
  echo "Routing subscription activity logs to Log Analytics..."
  ensure_subscription_activity_diagnostics
fi

if [[ "$DRY_RUN" != "true" && "$ENABLE_SENTINEL" == "true" ]]; then
  echo "Onboarding Microsoft Sentinel and Defender connector..."
  ensure_sentinel_solution
  ensure_sentinel_onboarding
  ensure_sentinel_defender_connector
fi

if [[ "$DRY_RUN" != "true" && "$ENABLE_SECURITY_EVENTS_VM" == "true" ]]; then
  echo "Provisioning Windows VM and Security Events data collection..."
  ensure_provider "Microsoft.Compute"
  ensure_security_events_vm
fi

if [[ "$DRY_RUN" != "true" ]]; then
  run_monitor_cmd "az monitor diagnostic-settings create \
    --name \"kv-to-law\" \
    --resource \"$KV_ID\" \
    --workspace \"$LAW_ID\" \
    --logs '[{\"category\":\"AuditEvent\",\"enabled\":true}]' \
    --metrics '[{\"category\":\"AllMetrics\",\"enabled\":true}]'"
else
  run_cmd "az monitor diagnostic-settings create \
    --name \"kv-to-law\" \
    --resource \"$KV_ID\" \
    --workspace \"$LAW_ID\" \
    --logs '[{\"category\":\"AuditEvent\",\"enabled\":true}]' \
    --metrics '[{\"category\":\"AllMetrics\",\"enabled\":true}]' >/dev/null"
fi
if [[ "$DRY_RUN" != "true" ]]; then
  run_monitor_cmd "az monitor action-group create \
    --name \"$ACTION_GROUP\" \
    --resource-group \"$RG\" \
    --short-name \"secalert\" \
    --action email SecOps \"$ALERT_EMAIL\""
else
  run_cmd "az monitor action-group create \
    --name \"$ACTION_GROUP\" \
    --resource-group \"$RG\" \
    --short-name \"secalert\" \
    --action email SecOps \"$ALERT_EMAIL\" >/dev/null"
fi

if [[ "$DRY_RUN" == "true" ]]; then
  APP_ID="/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.Web/sites/$APP_NAME"
  AG_ID="/subscriptions/$SUBSCRIPTION_ID/resourceGroups/$RG/providers/Microsoft.Insights/actionGroups/$ACTION_GROUP"
else
  if [[ "$APP_AVAILABLE" == "true" ]]; then
    APP_ID="$(az webapp show --name "$APP_NAME" --resource-group "$RG" --query id -o tsv)"
  else
    APP_ID=""
  fi
  AG_ID="$(az monitor action-group show --name "$ACTION_GROUP" --resource-group "$RG" --query id -o tsv)"
fi

if [[ -n "$APP_ID" ]]; then
  if [[ "$DRY_RUN" != "true" ]]; then
    run_monitor_cmd "az monitor metrics alert create \
      --name \"high-cpu-webapp\" \
      --resource-group \"$RG\" \
      --scopes \"$APP_ID\" \
      --condition \"total CpuTime > 80\" \
      --window-size 5m \
      --evaluation-frequency 1m \
      --action \"$AG_ID\" \
      --description \"Alert when web app CpuTime exceeds threshold\""
  else
    run_cmd "az monitor metrics alert create \
      --name \"high-cpu-webapp\" \
      --resource-group \"$RG\" \
      --scopes \"$APP_ID\" \
      --condition \"total CpuTime > 80\" \
      --window-size 5m \
      --evaluation-frequency 1m \
      --action \"$AG_ID\" \
      --description \"Alert when web app CpuTime exceeds threshold\" >/dev/null"
  fi
else
  echo "Skipped web app alert creation because web app provisioning was unavailable."
fi

echo
echo "Provisioning complete."
echo "Resource Group: $RG"
echo "Log Analytics: $LAW"
echo "NSG: $NSG"
echo "Key Vault: $KV"
if [[ "$APP_AVAILABLE" == "true" ]]; then
  echo "Web App: $APP_NAME"
else
  echo "Web App: <skipped-no-quota>"
fi
if [[ "$ENABLE_DEFENDER" == "true" ]]; then
  echo "Defender Plans: enabled"
fi
if [[ "$ENABLE_SENTINEL" == "true" ]]; then
  echo "Microsoft Sentinel: onboarded"
  echo "Sentinel Connector: $SENTINEL_CONNECTOR_ID"
fi
if [[ "$ENABLE_SUB_ACTIVITY_DIAGNOSTICS" == "true" ]]; then
  echo "Subscription Activity Logs: $SUB_ACTIVITY_DIAGNOSTIC_NAME"
fi
if [[ "$ENABLE_SECURITY_EVENTS_VM" == "true" ]]; then
  echo "Windows Security Events VM: $VM_NAME"
  echo "Data Collection Rule: $DCR_NAME"
fi
echo
echo "Next manual steps:"
if [[ -z "$AAD_CLIENT_ID" && "$APP_AVAILABLE" == "true" ]]; then
  echo "1) Configure App Service Authentication by running:"
  echo "   AAD_CLIENT_ID=<entra-app-id> AAD_CLIENT_SECRET=<secret> \\"
  echo "   RG=\"$RG\" APP_NAME=\"$APP_NAME\" KV_NAME=\"$KV\" \\"
  echo "   ./scripts/configure-dashboard-azure-auth.sh"
  echo "   (See azure-secure-project-cli.md for Entra app registration steps.)"
  echo "2) Configure Conditional Access and MFA in Entra ID"
  if [[ "$ENABLE_SECURITY_EVENTS_VM" != "true" ]]; then
    echo "3) Set ENABLE_SECURITY_EVENTS_VM=true when VM compute quota is available to enable"
    echo "   Windows Security Events streaming into Sentinel   (quota request:"
    echo "   https://portal.azure.com/#view/Microsoft_Azure_Capacity/QuotaMenuBlade/~/overview)"
  fi
  echo "4) Review Sentinel analytics rules and data retention settings"
else
  echo "1) Configure Conditional Access and MFA in Entra ID"
  if [[ "$ENABLE_SECURITY_EVENTS_VM" != "true" ]]; then
    echo "2) Set ENABLE_SECURITY_EVENTS_VM=true when VM compute quota is available to enable"
    echo "   Windows Security Events streaming into Sentinel   (quota request:"
    echo "   https://portal.azure.com/#view/Microsoft_Azure_Capacity/QuotaMenuBlade/~/overview)"
  fi
  echo "3) Review Sentinel analytics rules and data retention settings"
fi
echo
echo "Tip: set DRY_RUN=true to preview commands without applying changes."
