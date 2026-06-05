import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { DefaultAzureCredential } from "@azure/identity";
import { SecretClient } from "@azure/keyvault-secrets";
import OpenAI from "openai";
import { RealtimeDataGenerator } from "./realtime-data.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 8000);
const NODE_ENV = String(process.env.NODE_ENV || "development").trim().toLowerCase();
const SAFE_ENVIRONMENT = NODE_ENV === "production" || Boolean(process.env.WEBSITE_SITE_NAME);
const KEY_VAULT_NAME = process.env.KEY_VAULT_NAME || "";
const STAFF_SECRET_NAME = process.env.STAFF_SECRET_NAME || "StaffDirectoryJson";
const LOGIN_PASSWORD_SECRET_NAME = process.env.LOGIN_PASSWORD_SECRET_NAME || "StaffLoginPasswordMapJson";
const IS_AZURE_APP_SERVICE = Boolean(process.env.WEBSITE_SITE_NAME);

// ── Key Vault client (lazy singleton) ─────────────────────────────────────
// Initialised on first use so the IMDS endpoint is ready before we probe it.
// Reusing one credential + SecretClient avoids re-probing the credential chain
// on every request (DefaultAzureCredential is expensive to construct on cold
// paths because it iterates through ~8 credential providers).
let _kvClient = null;
function getKvClient() {
  if (!_kvClient) {
    if (!KEY_VAULT_NAME) throw new Error("KEY_VAULT_NAME is not configured.");
    const cred = new DefaultAzureCredential();
    _kvClient = new SecretClient(`https://${KEY_VAULT_NAME}.vault.azure.net`, cred);
  }
  return _kvClient;
}

// ── Key Vault secret cache (in-process TTL) ────────────────────────────────
// Avoids a live network round-trip to Key Vault on every request.
// TTL is short enough to pick up rotated secrets within a few minutes.
const KV_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const _kvCache = new Map(); // secretName → { value, expiresAt }

async function getKvSecret(secretName) {
  const now = Date.now();
  const cached = _kvCache.get(secretName);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const client = getKvClient();
  const secret = await client.getSecret(secretName);
  if (!secret.value) throw new Error(`Key Vault secret '${secretName}' is empty.`);
  _kvCache.set(secretName, { value: secret.value, expiresAt: now + KV_CACHE_TTL_MS });
  return secret.value;
}
const REQUIRE_KEY_VAULT_SECRETS = String(process.env.REQUIRE_KEY_VAULT_SECRETS || (SAFE_ENVIRONMENT ? "true" : "false")).trim().toLowerCase() === "true";
const LOCAL_DEV_AUTH_ENABLED = String(process.env.LOCAL_DEV_AUTH_ENABLED || "false").trim().toLowerCase() === "true";
const LOCAL_DEV_DATA_FALLBACK_ENABLED = String(process.env.LOCAL_DEV_DATA_FALLBACK_ENABLED || "false").trim().toLowerCase() === "true";
const LOCAL_DEV_DEFAULT_ROLE = String(process.env.LOCAL_DEV_DEFAULT_ROLE || "worker").trim().toLowerCase();
const LOCAL_DEV_DEFAULT_WORKER_PROFILE = String(process.env.LOCAL_DEV_DEFAULT_WORKER_PROFILE || "Waiter").trim();
const LOCAL_DEV_LOGIN_EMAIL = String(process.env.LOCAL_DEV_LOGIN_EMAIL || "sample.user@example.com").trim().toLowerCase();
const LOCAL_DEV_LOGIN_PASSWORD = String(process.env.LOCAL_DEV_LOGIN_PASSWORD || "").trim();
const LOCAL_DEV_LOGIN_PASSWORD_MAP = parseLocalPasswordMap(process.env.LOCAL_DEV_LOGIN_PASSWORD_MAP);
const LOCAL_DEV_PASSWORD_MIN_LENGTH = Math.max(1, Number(process.env.LOCAL_DEV_PASSWORD_MIN_LENGTH || 8));
const LOCAL_DEV_PASSWORD_REQUIRE_UPPER = String(process.env.LOCAL_DEV_PASSWORD_REQUIRE_UPPER || "true").toLowerCase() !== "false";
const LOCAL_DEV_PASSWORD_REQUIRE_LOWER = String(process.env.LOCAL_DEV_PASSWORD_REQUIRE_LOWER || "true").toLowerCase() !== "false";
const LOCAL_DEV_PASSWORD_REQUIRE_DIGIT = String(process.env.LOCAL_DEV_PASSWORD_REQUIRE_DIGIT || "true").toLowerCase() !== "false";
const LOCAL_DEV_PASSWORD_REQUIRE_SPECIAL = String(process.env.LOCAL_DEV_PASSWORD_REQUIRE_SPECIAL || "true").toLowerCase() !== "false";
const LOCAL_DEV_AUTH_COOKIE = "dashboard_dev_principal";
const DEV_AUTH_COOKIE_SECRET = String(process.env.DEV_AUTH_COOKIE_SECRET || "").trim();
const PAYSLIP_AUTH_SECRET = String(process.env.PAYSLIP_AUTH_SECRET || "").trim();
const PAYSLIP_AUTH_WINDOW_MINUTES = Math.max(1, Number(process.env.PAYSLIP_AUTH_WINDOW_MINUTES || 10));
const LOGIN_RATE_LIMIT_WINDOW_MS = Math.max(1000, Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000));
const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = Math.max(1, Number(process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS || 5));
const AZURE_OPENAI_ENDPOINT = String(process.env.AZURE_OPENAI_ENDPOINT || "").trim();
const AZURE_OPENAI_KEY = String(process.env.AZURE_OPENAI_KEY || "").trim();
const AZURE_OPENAI_ENDPOINT_SECRET_NAME = String(process.env.AZURE_OPENAI_ENDPOINT_SECRET_NAME || "AzureOpenAIEndpoint").trim();
const AZURE_OPENAI_KEY_SECRET_NAME = String(process.env.AZURE_OPENAI_KEY_SECRET_NAME || "AzureOpenAIKey").trim();
const AZURE_OPENAI_DEPLOYMENT = String(process.env.AZURE_OPENAI_DEPLOYMENT || "").trim();
const AZURE_OPENAI_DEPLOYMENT_SECRET_NAME = String(process.env.AZURE_OPENAI_DEPLOYMENT_SECRET_NAME || "AzureOpenAIDeployment").trim();
const AZURE_OPENAI_API_VERSION = String(process.env.AZURE_OPENAI_API_VERSION || "2024-10-21").trim();
const INTERNAL_HEALTH_API_KEY = String(process.env.INTERNAL_HEALTH_API_KEY || "").trim();
const LOCAL_DEV_CORS_ORIGINS = parseCsvEnv(process.env.LOCAL_DEV_CORS_ORIGINS, SAFE_ENVIRONMENT ? [] : [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);
const dashboardRoot = path.join(__dirname, "dashboard");
const EASY_AUTH_LOGIN_PATH = "/.auth/login/aad";
const EASY_AUTH_LOGOUT_PATH = "/.auth/logout";
const CLIENT_PRINCIPAL_HEADER = "x-ms-client-principal";
const CLIENT_PRINCIPAL_NAME_HEADER = "x-ms-client-principal-name";
const PASSWORD_HASH_ALGORITHMS = new Set(["plain", "pbkdf2", "scrypt"]);
const APP_ROLE_MATCHES = {
  owner: parseCsvEnv(process.env.APP_ROLE_OWNER_MATCHES, ["owner"]),
  manager: parseCsvEnv(process.env.APP_ROLE_MANAGER_MATCHES, ["manager"]),
  "assistant-manager": parseCsvEnv(process.env.APP_ROLE_ASSISTANT_MANAGER_MATCHES, ["assistant-manager", "assistant_manager"]),
  worker: parseCsvEnv(process.env.APP_ROLE_WORKER_MATCHES, ["worker"])
};
const WORKER_PROFILE_CLAIMS = parseCsvEnv(process.env.WORKER_PROFILE_CLAIMS, [
  "extension_workerprofile",
  "workerprofile",
  "worker_profile",
  "jobtitle"
]);
const WORKER_PROFILE_ALIASES = {
  waiter: "Waiter",
  cashiers: "Cashier",
  cashier: "Cashier",
  supervisor: "Supervisor",
  cook: "Cook",
  "grill operator": "Grill Operator",
  "fryer operator": "Fryer Operator",
  cleaner: "Cleaner",
  drivers: "Driver",
  driver: "Driver",
  "stock controller": "Stock Controller",
  "hr admin": "HR/Admin",
  "hr/admin": "HR/Admin",
  marketing: "Marketing",
  "it support": "IT Support"
};
const KNOWN_WORKER_PROFILES = new Set(Object.keys(WORKER_PROFILE_ALIASES));
const MANAGEMENT_ROLES = new Set(["owner", "manager", "assistant-manager"]);
const DEV_STAFF_LIST = [
  { empId: "FB001", firstName: "Nia", lastName: "Moyo", role: "Owner", department: "Management", salaryZar: 52000, shift: "Day", email: "nia.moyo@foodiebar.example" },
  { empId: "FB002", firstName: "Kito", lastName: "Mara", role: "Manager", department: "Management", salaryZar: 37000, shift: "Day", email: "kito.mara@foodiebar.example" },
  { empId: "FB003", firstName: "Zola", lastName: "Nene", role: "Assistant Manager", department: "Management", salaryZar: 31500, shift: "Evening", email: "zola.nene@foodiebar.example" },
  { empId: "FB019", firstName: "Ayo", lastName: "Kane", role: "Supervisor", department: "Operations", salaryZar: 23000, shift: "Evening", email: "ayo.kane@foodiebar.example" },
  { empId: "FB028", firstName: "Mia", lastName: "Sena", role: "Waiter", department: "Front of House", salaryZar: 13800, shift: "Day", email: "mia.sena@foodiebar.example" },
  { empId: "FB037", firstName: "Lena", lastName: "Dube", role: "Cashier", department: "Front of House", salaryZar: 14500, shift: "Day", email: "lena.dube@foodiebar.example" },
  { empId: "FB041", firstName: "Sami", lastName: "Noor", role: "Cook", department: "Kitchen", salaryZar: 16800, shift: "Evening", email: "sami.noor@foodiebar.example" },
  { empId: "FB044", firstName: "Bora", lastName: "Kendi", role: "Grill Operator", department: "Kitchen", salaryZar: 16100, shift: "Evening", email: "bora.kendi@foodiebar.example" },
  { empId: "FB045", firstName: "Niko", lastName: "Tale", role: "Fryer Operator", department: "Kitchen", salaryZar: 15700, shift: "Night", email: "niko.tale@foodiebar.example" },
  { empId: "FB052", firstName: "Rami", lastName: "Nelo", role: "Cleaner", department: "Support", salaryZar: 12900, shift: "Night", email: "rami.nelo@foodiebar.example" },
  { empId: "FB055", firstName: "Tomi", lastName: "Abe", role: "Driver", department: "Logistics", salaryZar: 15700, shift: "Night", email: "tomi.abe@foodiebar.example" },
  { empId: "FB058", firstName: "Sori", lastName: "Vale", role: "Stock Controller", department: "Inventory", salaryZar: 21200, shift: "Day", email: "sori.vale@foodiebar.example" },
  { empId: "FB061", firstName: "Rita", lastName: "Vale", role: "HR/Admin", department: "Admin", salaryZar: 27500, shift: "Day", email: "rita.vale@foodiebar.example" },
  { empId: "FB064", firstName: "Lilo", lastName: "Yen", role: "Marketing", department: "Admin", salaryZar: 24800, shift: "Day", email: "lilo.yen@foodiebar.example" },
  { empId: "FB070", firstName: "Jules", lastName: "Mina", role: "IT Support", department: "IT", salaryZar: 29000, shift: "Day", email: "jules.mina@foodiebar.example" }
];
const MENU_ITEMS = [
  { id: "burger-combo", emoji: "🍔", name: "Burger Combo", price: 122, dailySales: 84, allergens: ["gluten", "dairy"], roles: ["waiter", "cashier", "cook", "marketing"], stock: 42 },
  { id: "crispy-wrap", emoji: "🌯", name: "Crispy Chicken Wrap", price: 94, dailySales: 61, allergens: ["gluten", "egg"], roles: ["waiter", "cashier", "cook"], stock: 36 },
  { id: "loaded-fries", emoji: "🍟", name: "Loaded Fries", price: 65, dailySales: 73, allergens: ["dairy"], roles: ["waiter", "cashier", "fryer operator"], stock: 18 },
  { id: "spicy-wings", emoji: "🍗", name: "Spicy Wings", price: 88, dailySales: 49, allergens: ["egg"], roles: ["waiter", "cook", "fryer operator"], stock: 24 },
  { id: "family-box", emoji: "🥡", name: "Family Box", price: 248, dailySales: 28, allergens: ["gluten", "dairy", "egg"], roles: ["cashier", "marketing", "manager"], stock: 9 },
  { id: "milkshake-deluxe", emoji: "🥤", name: "Milkshake Deluxe", price: 56, dailySales: 45, allergens: ["dairy"], roles: ["waiter", "cashier"], stock: 15 }
];
const AI_MANAGEMENT_ROLE_PROFILES = {
  owner: "Owner",
  manager: "Manager",
  "assistant manager": "Assistant Manager",
  "assistant-manager": "Assistant Manager"
};
const AI_WORKER_PROFILE_FOCUS = {
  Cashier: "Focus on till throughput, payment accuracy, queue pressure, upsell prompts, and guest recovery.",
  Cleaner: "Focus on hygiene risk, missed cleaning rounds, incident prevention, and support-area readiness.",
  Cook: "Focus on kitchen workload, prep readiness, ticket pressure, and station coordination.",
  Driver: "Focus on delivery delays, route efficiency, handoff timing, and service recovery risk.",
  "Fryer Operator": "Focus on fryer queue pressure, batch timing, oil quality, waste control, and safety.",
  "Grill Operator": "Focus on grill workload, protein prep, ticket bottlenecks, and station balance.",
  "HR/Admin": "Focus on staffing records, payroll governance, compliance risk, and people operations follow-up.",
  "IT Support": "Focus on uptime, login/security alerts, user access, system health, and incident escalation.",
  Marketing: "Focus on campaign ROI, sales momentum, customer growth, repeat behavior, and next best offer.",
  "Stock Controller": "Focus on stock risk, reorder priorities, waste, supplier timing, and margin protection.",
  Supervisor: "Focus on live floor control, department coverage, escalations, workload balance, and service flow.",
  Waiter: "Focus on table flow, guest experience, peak-hour pressure, upsell timing, and service recovery.",
  Worker: "Focus on assigned shift priorities, operational efficiency, safety, and next-best action."
};
const AI_REQUEST_ROLE_ALIASES = new Map([
  ["assistant manager", "Assistant Manager"],
  ["assistant-manager", "Assistant Manager"],
  ["cashier", "Cashier"],
  ["cleaner", "Cleaner"],
  ["cook", "Cook"],
  ["driver", "Driver"],
  ["fryer operator", "Fryer Operator"],
  ["grill operator", "Grill Operator"],
  ["hr", "HR/Admin"],
  ["hr admin", "HR/Admin"],
  ["hr/admin", "HR/Admin"],
  ["inventory", "Stock Controller"],
  ["it", "IT Support"],
  ["it support", "IT Support"],
  ["manager", "Manager"],
  ["marketing", "Marketing"],
  ["owner", "Owner"],
  ["stock controller", "Stock Controller"],
  ["supervisor", "Supervisor"],
  ["waiter", "Waiter"],
  ["worker", "Worker"]
]);
const DEPARTMENT_MANAGER_DEFAULTS = {
  kitchen: "Lebo Mokoena",
  "front of house": "Zanele Khumalo",
  bar: "Anele Jacobs",
  operations: "Sam Dube",
  logistics: "Mandla Nkosi",
  inventory: "Cynthia Peters",
  management: "Candice Adams",
  hr: "Candice Adams",
  "human resources": "Candice Adams",
  marketing: "Aphiwe Naidoo",
  finance: "Thabo Nene",
  it: "Daniel Mthembu",
  support: "Nomsa Dlamini",
  security: "Patrick Maseko",
  maintenance: "Mpho Mkhize",
  admin: "Candice Adams"
};
const PROTECTED_PAGE_FILES = [
  "index.html",
  "dashboard.html",
  "cleaner-dashboard.html",
  "marketing-dashboard.html",
  "it-dashboard.html",
  "inventory-dashboard.html",
  "hr-dashboard.html",
  "owner.html",
  "manager.html",
  "assistant-manager.html",
  "worker.html",
  "waiter-dashboard.html",
  "supervisor-dashboard.html",
  "worker-profile-dashboard.html",
  "payslip-view.html"
];
const IT_ACTION_LOG_LIMIT = 60;
const IT_ACTION_AUDIT = [];
const IT_LOCKED_USERS = new Map();
const IT_ACCESS_RESETS = new Map();
const CLEANER_ACTION_LOG_LIMIT = 80;
const LOGIN_ATTEMPT_LOG = new Map();
const CLEANER_STATE = {
  schedule: [
    { time: "10:00", task: "Wipe dining tables and sanitize chairs", state: "done" },
    { time: "11:00", task: "Restroom deep clean and refill supplies", state: "done" },
    { time: "12:00", task: "Kitchen prep area surface sanitation", state: "done" },
    { time: "13:00", task: "Bin collection and waste separation", state: "pending" },
    { time: "14:00", task: "Drive-thru floor mop and touchpoints", state: "pending" },
    { time: "15:00", task: "Dining B spill-risk inspection round", state: "pending" }
  ],
  missedAlerts: [
    "Floor hazard check in Dispatch delayed by 18 minutes",
    "Restroom soap refill in Zone C not confirmed",
    "Waste bin tag update missing for recyclable stream"
  ],
  incidents: [
    { code: "INC-411", detail: "Spill near drinks station", status: "Resolved" },
    { code: "INC-417", detail: "Leaking tap in restroom B", status: "Reported" },
    { code: "INC-420", detail: "Broken bin lid at Dispatch", status: "Open" }
  ],
  hygieneTrend: [84, 88, 89, 91, 92, 90, 93],
  actions: [
    { key: "start-round", label: "Start Cleaning Round" },
    { key: "mark-sanitized", label: "Mark Area Sanitized" },
    { key: "report-incident", label: "Report Incident" },
    { key: "refresh-board", label: "Refresh Board" }
  ],
  actionLog: []
};

const RUNTIME_STATE_FILE = String(
  process.env.RUNTIME_STATE_FILE
  || (IS_AZURE_APP_SERVICE
    ? "/home/site/wwwroot/.state/runtime-state.json"
    : path.join(__dirname, ".state", "runtime-state.json"))
).trim();

function persistRuntimeState() {
  const payload = {
    itActionAudit: IT_ACTION_AUDIT,
    itLockedUsers: Array.from(IT_LOCKED_USERS.entries()),
    itAccessResets: Array.from(IT_ACCESS_RESETS.entries()),
    cleanerState: CLEANER_STATE,
    devStaffList: DEV_STAFF_LIST
  };

  try {
    const dir = path.dirname(RUNTIME_STATE_FILE);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(RUNTIME_STATE_FILE, JSON.stringify(payload), "utf-8");
  } catch (error) {
    console.warn(`[State] Failed to persist runtime state: ${error?.message || error}`);
  }
}

function hydrateRuntimeState() {
  try {
    if (!fs.existsSync(RUNTIME_STATE_FILE)) {
      return;
    }

    const raw = fs.readFileSync(RUNTIME_STATE_FILE, "utf-8");
    if (!raw) {
      return;
    }

    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed?.itActionAudit)) {
      IT_ACTION_AUDIT.splice(0, IT_ACTION_AUDIT.length, ...parsed.itActionAudit.slice(0, IT_ACTION_LOG_LIMIT));
    }

    if (Array.isArray(parsed?.itLockedUsers)) {
      IT_LOCKED_USERS.clear();
      parsed.itLockedUsers.forEach(([key, value]) => {
        if (key) {
          IT_LOCKED_USERS.set(key, value);
        }
      });
    }

    if (Array.isArray(parsed?.itAccessResets)) {
      IT_ACCESS_RESETS.clear();
      parsed.itAccessResets.forEach(([key, value]) => {
        if (key) {
          IT_ACCESS_RESETS.set(key, value);
        }
      });
    }

    if (parsed?.cleanerState && typeof parsed.cleanerState === "object") {
      if (Array.isArray(parsed.cleanerState.schedule)) {
        CLEANER_STATE.schedule = parsed.cleanerState.schedule;
      }
      if (Array.isArray(parsed.cleanerState.missedAlerts)) {
        CLEANER_STATE.missedAlerts = parsed.cleanerState.missedAlerts;
      }
      if (Array.isArray(parsed.cleanerState.incidents)) {
        CLEANER_STATE.incidents = parsed.cleanerState.incidents;
      }
      if (Array.isArray(parsed.cleanerState.hygieneTrend)) {
        CLEANER_STATE.hygieneTrend = parsed.cleanerState.hygieneTrend;
      }
      if (Array.isArray(parsed.cleanerState.actions)) {
        CLEANER_STATE.actions = parsed.cleanerState.actions;
      }
      if (Array.isArray(parsed.cleanerState.actionLog)) {
        CLEANER_STATE.actionLog = parsed.cleanerState.actionLog.slice(0, CLEANER_ACTION_LOG_LIMIT);
      }
    }

    if (Array.isArray(parsed?.devStaffList)) {
      DEV_STAFF_LIST.splice(0, DEV_STAFF_LIST.length, ...parsed.devStaffList.map(mapStaffRecord));
    }
  } catch (error) {
    console.warn(`[State] Failed to load runtime state: ${error?.message || error}`);
  }
}

hydrateRuntimeState();

const app = express();
app.disable("x-powered-by");

app.use((req, res, next) => {
  const requestOrigin = String(req.headers.origin || "").trim();
  if (requestOrigin && LOCAL_DEV_CORS_ORIGINS.includes(requestOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", requestOrigin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Vary", "Origin");
  }

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data:",
    "connect-src 'self'",
    "form-action 'self'"
  ].join("; ");

  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=() ");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  if (useSecureCookies()) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(express.json());

if (LOCAL_DEV_AUTH_ENABLED && NODE_ENV === "production") {
  throw new Error("LOCAL_DEV_AUTH_ENABLED must be false in production.");
}

if (REQUIRE_KEY_VAULT_SECRETS && !KEY_VAULT_NAME) {
  throw new Error("KEY_VAULT_NAME must be configured when REQUIRE_KEY_VAULT_SECRETS is enabled.");
}

let effectiveDevCookieSecret = DEV_AUTH_COOKIE_SECRET;
if (LOCAL_DEV_AUTH_ENABLED && !effectiveDevCookieSecret) {
  effectiveDevCookieSecret = crypto.randomBytes(32).toString("hex");
  console.warn("[Auth] DEV_AUTH_COOKIE_SECRET is not set. Using an ephemeral process secret.");
}

let effectivePayslipAuthSecret = PAYSLIP_AUTH_SECRET;
if (!effectivePayslipAuthSecret) {
  if (SAFE_ENVIRONMENT) {
    throw new Error("PAYSLIP_AUTH_SECRET must be configured.");
  }
  effectivePayslipAuthSecret = crypto.randomBytes(32).toString("hex");
  console.warn("[Auth] PAYSLIP_AUTH_SECRET is not set. Using an ephemeral process secret.");
}

// Initialize real-time data generator for live insights
const realtimeSeedStaff = (LOCAL_DEV_AUTH_ENABLED || LOCAL_DEV_DATA_FALLBACK_ENABLED) ? DEV_STAFF_LIST : [];
const realtimeDataGenerator = new RealtimeDataGenerator(realtimeSeedStaff);
realtimeDataGenerator.startLiveStream();
console.log("[Server] Real-time data stream initialized");

function parseCsvEnv(value, defaults = []) {
  const parsed = String(value || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  return parsed.length > 0 ? parsed : defaults;
}

async function resolveAzureOpenAIKey() {
  if (AZURE_OPENAI_KEY) {
    return AZURE_OPENAI_KEY;
  }

  if (KEY_VAULT_NAME && AZURE_OPENAI_KEY_SECRET_NAME) {
    return getKvSecret(AZURE_OPENAI_KEY_SECRET_NAME);
  }

  return "";
}

async function resolveAzureOpenAIEndpoint() {
  if (AZURE_OPENAI_ENDPOINT) {
    return AZURE_OPENAI_ENDPOINT;
  }

  if (KEY_VAULT_NAME && AZURE_OPENAI_ENDPOINT_SECRET_NAME) {
    return getKvSecret(AZURE_OPENAI_ENDPOINT_SECRET_NAME);
  }

  return "";
}

async function resolveAzureOpenAIDeployment() {
  if (AZURE_OPENAI_DEPLOYMENT) {
    return AZURE_OPENAI_DEPLOYMENT;
  }

  if (KEY_VAULT_NAME && AZURE_OPENAI_DEPLOYMENT_SECRET_NAME) {
    return getKvSecret(AZURE_OPENAI_DEPLOYMENT_SECRET_NAME);
  }

  return "";
}

async function getAzureOpenAISetupState() {
  const endpoint = await resolveAzureOpenAIEndpoint();
  const deployment = await resolveAzureOpenAIDeployment();
  return {
    configured: Boolean(endpoint && deployment),
    endpoint,
    deployment,
    apiVersion: AZURE_OPENAI_API_VERSION,
    keySource: AZURE_OPENAI_KEY ? "environment" : (KEY_VAULT_NAME && AZURE_OPENAI_KEY_SECRET_NAME ? "key-vault" : "missing"),
    required: [
      "AZURE_OPENAI_ENDPOINT or KEY_VAULT_NAME + AZURE_OPENAI_ENDPOINT_SECRET_NAME",
      "AZURE_OPENAI_DEPLOYMENT or KEY_VAULT_NAME + AZURE_OPENAI_DEPLOYMENT_SECRET_NAME",
      "AZURE_OPENAI_KEY or KEY_VAULT_NAME + AZURE_OPENAI_KEY_SECRET_NAME"
    ]
  };
}

async function getAzureOpenAIClient() {
  const key = await resolveAzureOpenAIKey();
  const endpoint = await resolveAzureOpenAIEndpoint();
  const deployment = await resolveAzureOpenAIDeployment();

  if (!endpoint || !deployment || !key) {
    throw new Error("Azure OpenAI is not configured. Set endpoint, deployment, and API key or Key Vault secret.");
  }

  const normalizedEndpoint = endpoint.replace(/\/$/, "");
  const client = new OpenAI({
    apiKey: key,
    baseURL: `${normalizedEndpoint}/openai/deployments/${deployment}`,
    defaultQuery: { "api-version": AZURE_OPENAI_API_VERSION },
    defaultHeaders: { "api-key": key }
  });

  return {
    client,
    deployment
  };
}

function getAIRequestContext(session) {
  const role = normalizeProfileValue(session?.role || "");
  if (AI_MANAGEMENT_ROLE_PROFILES[role]) {
    return {
      roleProfile: AI_MANAGEMENT_ROLE_PROFILES[role],
      roleKey: role
    };
  }

  if (role !== "worker") {
    return null;
  }

  const workerProfile = titleCaseWorkerProfile(session?.workerProfile || "") || "Worker";
  return {
    roleProfile: workerProfile,
    roleKey: normalizeProfileValue(workerProfile)
  };
}

function normalizeAIRequestedRole(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return null;
  }

  const normalized = normalizeProfileValue(raw);
  return AI_REQUEST_ROLE_ALIASES.get(normalized) || null;
}

function validateAIRequestedRole(req, res, aiContext) {
  const suppliedRole = req.body && Object.prototype.hasOwnProperty.call(req.body, "role")
    ? String(req.body.role || "").trim()
    : "";

  if (!suppliedRole) {
    return true;
  }

  const requestedRole = normalizeAIRequestedRole(suppliedRole);
  if (!requestedRole) {
    res.status(400).json({ error: `Unknown AI role '${suppliedRole}'.` });
    return false;
  }

  if (normalizeProfileValue(requestedRole) !== normalizeProfileValue(aiContext.roleProfile)) {
    res.status(403).json({
      error: "Requested AI role does not match the signed-in user's role scope."
    });
    return false;
  }

  return true;
}

function getMenuProfileKey(session) {
  if (session?.role === "owner" || session?.role === "manager" || session?.role === "assistant-manager") {
    return session.role;
  }

  return normalizeProfileValue(session?.workerProfile || "");
}

function serializeMenuItem(item) {
  return {
    id: item.id,
    emoji: item.emoji,
    name: item.name,
    price: item.price,
    dailySales: item.dailySales,
    allergens: item.allergens
  };
}

function buildFoodInsights(session) {
  const profileKey = getMenuProfileKey(session);
  const relevantItems = MENU_ITEMS
    .filter((item) => item.roles.includes(profileKey))
    .sort((a, b) => b.dailySales - a.dailySales);
  const topSellers = MENU_ITEMS
    .slice()
    .sort((a, b) => b.dailySales - a.dailySales)
    .slice(0, 4);
  const allergenSummary = Array.from(new Set(MENU_ITEMS.flatMap((item) => item.allergens))).sort();
  const lowStockAlerts = MENU_ITEMS
    .filter((item) => item.stock <= 15)
    .map((item) => item.name);
  const focusItems = relevantItems.length ? relevantItems : topSellers;
  const leadItem = focusItems[0]?.name || "top sellers";

  return {
    source: "seed",
    aiInsight: `Prioritize ${leadItem} recommendations and confirm allergens before checkout.`,
    relevantItems: focusItems.map(serializeMenuItem),
    topSellers: topSellers.map(serializeMenuItem),
    allergenSummary,
    lowStockAlerts,
    totalMenuItems: MENU_ITEMS.length
  };
}

function checkMenuAllergen(itemId, allergyTag) {
  const item = MENU_ITEMS.find((entry) => entry.id === itemId);
  const normalizedAllergy = normalizeProfileValue(allergyTag);
  if (!item) {
    return null;
  }

  const conflict = item.allergens.some((allergen) => normalizeProfileValue(allergen).includes(normalizedAllergy));
  return {
    item: serializeMenuItem(item),
    conflict,
    aiSuggestion: conflict
      ? `${item.name} contains ${allergyTag}. Recommend an alternative item before confirming the order.`
      : `${item.name} has no listed ${allergyTag} allergen, but confirm kitchen cross-contact notes.`
  };
}

function buildRoleAIPrompt(session, roleProfile, payload) {
  const shift = String(payload?.shift || "Unknown");
  const teamSize = Number(payload?.teamSize || 0);
  const dashboardMetrics = payload?.kpis && typeof payload.kpis === "object" ? payload.kpis : (payload?.metrics || {});
  const metricPairs = Object.entries(dashboardMetrics || {})
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");

  const baseContext = [
    `You are FoodieBar's operational AI copilot for the ${roleProfile} role.`,
    "Use a concise, practical tone.",
    "Return exactly 3 short bullets:",
    "1. Current performance insight",
    "2. Near-term prediction or risk",
    "3. Recommended action for this role",
    "Do not mention missing data or disclaimers unless the data is clearly insufficient.",
    `Role: ${roleProfile}`,
    `Shift: ${shift}`,
    `Team size: ${teamSize}`,
    metricPairs ? `Metrics:\n${metricPairs}` : "Metrics: none provided"
  ].join("\n");

  if (roleProfile === "Owner") {
    return `${baseContext}\nFocus on executive revenue, payroll pressure, margin risk, cross-department performance, and strategic intervention priority.`;
  }

  if (roleProfile === "Manager") {
    return `${baseContext}\nFocus on revenue versus payroll balance, staffing pressure, department efficiency, risk, and the next management intervention.`;
  }

  if (roleProfile === "Assistant Manager") {
    return `${baseContext}\nFocus on live shift coverage, incident escalation, staffing gaps, and immediate operational support actions.`;
  }

  if (AI_WORKER_PROFILE_FOCUS[roleProfile]) {
    return `${baseContext}\n${AI_WORKER_PROFILE_FOCUS[roleProfile]}`;
  }

  return `${baseContext}\nFocus on this user's assigned role, operational efficiency, safety, and next-best action.`;
}

function toPowerBISummary(content, roleProfile) {
  const bullets = String(content || "")
    .split(/\n+/)
    .map((line) => line.replace(/^[-*•\d.\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 3);

  return {
    roleProfile,
    narrative: bullets.join(" "),
    smartNarrative: bullets.join(" "),
    textCard: bullets[0] || "No AI insight returned.",
    bullets,
    generatedAt: new Date().toISOString()
  };
}

function parseLocalPasswordMap(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.entries(parsed).reduce((acc, entry) => {
      const key = String(entry[0] || "").trim().toLowerCase();
      const val = String(entry[1] || "").trim();
      if (key && val) {
        acc[key] = val;
      }
      return acc;
    }, {});
  } catch {
    return {};
  }
}

function normalizeClaimType(type) {
  return String(type || "").trim().toLowerCase();
}

function normalizeClaimValue(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeProfileValue(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\/_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeReturnPath(value, fallback = "/dashboard.html") {
  const candidate = String(value || "").trim();
  // Block empty, external, protocol-relative, and backslash-redirect paths
  if (!candidate.startsWith("/") || /^\/[/\\]/.test(candidate)) {
    return fallback;
  }

  return candidate;
}

function normalizeItUserToken(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function recordItAction(entry) {
  IT_ACTION_AUDIT.unshift(entry);
  if (IT_ACTION_AUDIT.length > IT_ACTION_LOG_LIMIT) {
    IT_ACTION_AUDIT.length = IT_ACTION_LOG_LIMIT;
  }
  persistRuntimeState();
}

function inferDefaultStartDate(empId) {
  const numericPart = Number(String(empId || "").replace(/[^0-9]/g, "")) || 1;
  const year = numericPart % 2 === 0 ? 2024 : 2025;
  const month = String(((numericPart - 1) % 12) + 1).padStart(2, "0");
  const day = String(((numericPart * 3) % 27) + 1).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function inferDefaultManagerName(department) {
  const normalized = normalizeProfileValue(department);
  return DEPARTMENT_MANAGER_DEFAULTS[normalized] || "Candice Adams";
}

function applyDefaultStaffMetadata(record) {
  return {
    ...record,
    employmentType: String(record.employmentType || "").trim() || "Full-Time",
    startDate: String(record.startDate || "").trim() || inferDefaultStartDate(record.empId),
    managerName: String(record.managerName || "").trim() || inferDefaultManagerName(record.department),
    active: record.active === false ? false : true,
    deactivatedAt: String(record.deactivatedAt || "").trim(),
    deactivatedBy: String(record.deactivatedBy || "").trim(),
    reactivatedAt: String(record.reactivatedAt || "").trim(),
    reactivatedBy: String(record.reactivatedBy || "").trim()
  };
}

function buildEasyAuthLoginUrl(next) {
  const redirectPath = normalizeReturnPath(next, "/dashboard.html");
  return `/login.html?next=${encodeURIComponent(redirectPath)}`;
}

function buildEasyAuthLogoutUrl(next) {
  const redirectPath = normalizeReturnPath(next, "/login.html");
  // When KV password auth is active (cookie-based), use our own logout endpoint
  // regardless of whether we're on Azure. Easy Auth is not configured in this setup.
  if (!IS_AZURE_APP_SERVICE || KEY_VAULT_NAME) {
    return `/api/auth/logout?next=${encodeURIComponent(redirectPath)}`;
  }
  return `${EASY_AUTH_LOGOUT_PATH}?post_logout_redirect_uri=${encodeURIComponent(redirectPath)}`;
}

function useSecureCookies() {
  return IS_AZURE_APP_SERVICE || NODE_ENV === "production";
}

function signCookiePayload(payload) {
  return crypto.createHmac("sha256", effectiveDevCookieSecret).update(payload).digest("base64url");
}

function clearDevPrincipalCookie(res) {
  const secureFlag = useSecureCookies() ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${LOCAL_DEV_AUTH_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=0`);
}

function timingSafeStringEqual(a, b) {
  const left = Buffer.from(String(a || ""), "utf-8");
  const right = Buffer.from(String(b || ""), "utf-8");
  if (left.length !== right.length) {
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function parseCookieHeader(cookieHeader) {
  const raw = String(cookieHeader || "");
  if (!raw) {
    return {};
  }

  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .reduce((acc, part) => {
      const idx = part.indexOf("=");
      if (idx <= 0) {
        return acc;
      }
      const key = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      acc[key] = value;
      return acc;
    }, {});
}

function decodeDevPrincipalCookie(req) {
  // Cookie-based auth is used in two modes:
  //   1. Local dev  — LOCAL_DEV_AUTH_ENABLED=true (startup throws if this is true in production)
  //   2. KV password auth — KEY_VAULT_NAME is set; login is validated against Key Vault and a
  //      HMAC-signed cookie is issued.  Easy Auth is NOT required in this mode.
  // When neither mode is active the cookie is ignored entirely.
  const cookieAuthEnabled = LOCAL_DEV_AUTH_ENABLED || Boolean(KEY_VAULT_NAME);
  if (!cookieAuthEnabled) {
    return null;
  }

  const cookies = parseCookieHeader(req.headers.cookie);
  const encoded = cookies[LOCAL_DEV_AUTH_COOKIE];
  if (!encoded) {
    return null;
  }

  try {
    const [payload, signature] = String(encoded).split(".");
    if (!payload || !signature) {
      return null;
    }
    const expectedSignature = signCookiePayload(payload);
    if (!timingSafeStringEqual(signature, expectedSignature)) {
      return null;
    }

    const decoded = Buffer.from(payload, "base64url").toString("utf-8");
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setDevPrincipalCookie(res, principal) {
  const payload = Buffer.from(JSON.stringify(principal), "utf-8").toString("base64url");
  const signature = signCookiePayload(payload);
  const secureFlag = useSecureCookies() ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${LOCAL_DEV_AUTH_COOKIE}=${payload}.${signature}; Path=/; HttpOnly; SameSite=Lax${secureFlag}; Max-Age=28800`);
}

function getClientIpAddress(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (forwarded) {
    return forwarded;
  }

  return String(req.ip || req.socket?.remoteAddress || "unknown").trim();
}

function getLoginAttemptKey(req, email) {
  return `${getClientIpAddress(req)}|${String(email || "").trim().toLowerCase()}`;
}

function getLoginRateLimitState(req, email) {
  const key = getLoginAttemptKey(req, email);
  const now = Date.now();
  const existing = LOGIN_ATTEMPT_LOG.get(key);

  if (!existing || now - existing.windowStart >= LOGIN_RATE_LIMIT_WINDOW_MS) {
    const fresh = { count: 0, windowStart: now };
    LOGIN_ATTEMPT_LOG.set(key, fresh);
    return { key, state: fresh };
  }

  return { key, state: existing };
}

function registerFailedLoginAttempt(req, email) {
  const { state } = getLoginRateLimitState(req, email);
  state.count += 1;
}

function clearFailedLoginAttempts(req, email) {
  LOGIN_ATTEMPT_LOG.delete(getLoginAttemptKey(req, email));
}

function getLoginRateLimitRetryAfterSeconds(state) {
  const elapsed = Date.now() - state.windowStart;
  const remainingMs = Math.max(0, LOGIN_RATE_LIMIT_WINDOW_MS - elapsed);
  return Math.max(1, Math.ceil(remainingMs / 1000));
}

function buildPayslipAuthCode(targetEmployee, session, bucketOffset = 0) {
  const empId = String(targetEmployee?.empId || "").trim().toUpperCase();
  const actor = String(session?.username || session?.name || "unknown").trim().toLowerCase();
  const bucketSpanMs = PAYSLIP_AUTH_WINDOW_MINUTES * 60 * 1000;
  const bucket = Math.floor(Date.now() / bucketSpanMs) + bucketOffset;
  const payload = `${empId}|${actor}|${bucket}`;
  const signature = crypto
    .createHmac("sha256", effectivePayslipAuthSecret)
    .update(payload)
    .digest("base64url")
    .slice(0, 20);

  return `${bucket}.${signature}`;
}

function resolveLocalLoginPassword(email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  return LOCAL_DEV_LOGIN_PASSWORD_MAP[normalizedEmail] || LOCAL_DEV_LOGIN_PASSWORD || null;
}

function splitPasswordHashParts(value) {
  const parts = String(value || "").split("$");
  if (parts.length < 2) {
    return null;
  }

  const algorithm = String(parts[0] || "").trim().toLowerCase();
  if (!PASSWORD_HASH_ALGORITHMS.has(algorithm)) {
    return null;
  }

  return {
    algorithm,
    parts: parts.slice(1)
  };
}

function verifyPbkdf2Password(inputPassword, configParts) {
  const [iterationsRaw, salt, digest] = configParts;
  const iterations = Number(iterationsRaw || 0);
  if (!iterations || !salt || !digest) {
    return false;
  }

  const expected = Buffer.from(String(digest), "hex");
  const derived = crypto.pbkdf2Sync(String(inputPassword || ""), salt, iterations, expected.length, "sha512");
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function verifyScryptPassword(inputPassword, configParts) {
  const [salt, digest] = configParts;
  if (!salt || !digest) {
    return false;
  }

  const expected = Buffer.from(String(digest), "hex");
  const derived = crypto.scryptSync(String(inputPassword || ""), salt, expected.length);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function verifyStoredPassword(inputPassword, storedPassword) {
  const normalizedStored = String(storedPassword || "").trim();
  const hashConfig = splitPasswordHashParts(normalizedStored);

  if (!hashConfig || hashConfig.algorithm === "plain") {
    const plainValue = hashConfig && hashConfig.algorithm === "plain"
      ? String(hashConfig.parts[0] || "")
      : normalizedStored;
    return timingSafeStringEqual(String(inputPassword || ""), plainValue);
  }

  if (hashConfig.algorithm === "pbkdf2") {
    return verifyPbkdf2Password(inputPassword, hashConfig.parts);
  }

  if (hashConfig.algorithm === "scrypt") {
    return verifyScryptPassword(inputPassword, hashConfig.parts);
  }

  return false;
}

function normalizeLoginPasswordPayload(rawValue) {
  const parsed = JSON.parse(rawValue);

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.credentials && Array.isArray(parsed.credentials)) {
    return parsed.credentials.reduce((acc, row) => {
      const email = String(row?.email || "").trim().toLowerCase();
      const password = String(row?.password || "").trim();
      if (email && password) {
        acc[email] = password;
      }
      return acc;
    }, {});
  }

  if (Array.isArray(parsed)) {
    return parsed.reduce((acc, row) => {
      const email = String(row?.email || "").trim().toLowerCase();
      const password = String(row?.password || "").trim();
      if (email && password) {
        acc[email] = password;
      }
      return acc;
    }, {});
  }

  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    return Object.entries(parsed).reduce((acc, entry) => {
      const email = String(entry[0] || "").trim().toLowerCase();
      const password = String(entry[1] || "").trim();
      if (email && password) {
        acc[email] = password;
      }
      return acc;
    }, {});
  }

  throw new Error("Invalid login password payload format.");
}

async function loadLoginPasswordMapFromKeyVault() {
  const raw = await getKvSecret(LOGIN_PASSWORD_SECRET_NAME);
  return normalizeLoginPasswordPayload(raw);
}

async function resolveLoginPassword(email) {
  const normalizedEmail = String(email || "").trim().toLowerCase();

  if (KEY_VAULT_NAME) {
    const mapFromKeyVault = await loadLoginPasswordMapFromKeyVault();
    return mapFromKeyVault[normalizedEmail] || null;
  }

  return resolveLocalLoginPassword(normalizedEmail);
}

function evaluateLocalPasswordPolicy(password) {
  const value = String(password || "");
  return {
    minLength: value.length >= LOCAL_DEV_PASSWORD_MIN_LENGTH,
    upper: /[A-Z]/.test(value),
    lower: /[a-z]/.test(value),
    digit: /[0-9]/.test(value),
    special: /[^A-Za-z0-9]/.test(value)
  };
}

function localPasswordPolicyMissingItems(checks) {
  const missing = [];
  if (!checks.minLength) missing.push(`at least ${LOCAL_DEV_PASSWORD_MIN_LENGTH} characters`);
  if (LOCAL_DEV_PASSWORD_REQUIRE_UPPER && !checks.upper) missing.push("one uppercase letter");
  if (LOCAL_DEV_PASSWORD_REQUIRE_LOWER && !checks.lower) missing.push("one lowercase letter");
  if (LOCAL_DEV_PASSWORD_REQUIRE_DIGIT && !checks.digit) missing.push("one number");
  if (LOCAL_DEV_PASSWORD_REQUIRE_SPECIAL && !checks.special) missing.push("one special character");
  return missing;
}

function isLocalPasswordPolicyCompliant(password) {
  const checks = evaluateLocalPasswordPolicy(password);

  if (!checks.minLength) return false;
  if (LOCAL_DEV_PASSWORD_REQUIRE_UPPER && !checks.upper) return false;
  if (LOCAL_DEV_PASSWORD_REQUIRE_LOWER && !checks.lower) return false;
  if (LOCAL_DEV_PASSWORD_REQUIRE_DIGIT && !checks.digit) return false;
  if (LOCAL_DEV_PASSWORD_REQUIRE_SPECIAL && !checks.special) return false;
  return true;
}

function inferDevIdentityFromStaff(staffRecord) {
  const normalizedRole = normalizeProfileValue(staffRecord?.role);

  if (normalizedRole === "owner") {
    return { role: "owner", workerProfile: null };
  }

  if (normalizedRole === "manager" || normalizedRole === "general manager" || normalizedRole === "branch manager") {
    return { role: "manager", workerProfile: null };
  }

  if (normalizedRole === "assistant manager") {
    return { role: "assistant-manager", workerProfile: null };
  }

  const profile = titleCaseWorkerProfile(normalizedRole) || staffRecord?.role || LOCAL_DEV_DEFAULT_WORKER_PROFILE;
  return { role: "worker", workerProfile: profile };
}

function buildDevPrincipal(role, workerProfile, loginEmail, forcedDisplayName) {
  const normalizedRole = String(role || LOCAL_DEV_DEFAULT_ROLE).trim().toLowerCase();
  const normalizedProfile = normalizeProfileValue(workerProfile || LOCAL_DEV_DEFAULT_WORKER_PROFILE);
  const profileLabel = titleCaseWorkerProfile(normalizedProfile) || LOCAL_DEV_DEFAULT_WORKER_PROFILE;
  const emailValue = String(loginEmail || LOCAL_DEV_LOGIN_EMAIL || "local.dev.user@example.invalid").trim().toLowerCase();
  const emailLocalPart = emailValue.split("@")[0] || "local.dev.user";
  const displayName = String(forcedDisplayName || "").trim() || emailLocalPart
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || "Local Dev User";
  const mappedClaim = APP_ROLE_MATCHES[normalizedRole]?.[0] || normalizedRole;
  const claims = [
    { typ: "roles", val: mappedClaim },
    { typ: "name", val: displayName },
    { typ: "preferred_username", val: emailValue }
  ];

  if (normalizedRole === "worker") {
    claims.push({ typ: WORKER_PROFILE_CLAIMS[0] || "workerprofile", val: profileLabel });
  }

  return {
    auth_typ: "LocalDevMock",
    name_typ: "name",
    role_typ: "roles",
    userId: `local-dev-${emailLocalPart}`,
    userDetails: emailValue,
    claims
  };
}

function normalizeStaffPayload(rawValue) {
  const parsed = JSON.parse(rawValue);

  if (Array.isArray(parsed)) {
    return { staffList: parsed };
  }

  if (parsed && typeof parsed === "object" && Array.isArray(parsed.staffList)) {
    return { staffList: parsed.staffList };
  }

  throw new Error("Invalid staff payload format.");
}

async function loadStaffPayloadFromKeyVault() {
  const raw = await getKvSecret(STAFF_SECRET_NAME);
  return normalizeStaffPayload(raw);
}

function parseClientPrincipal(headerValue) {
  if (!headerValue || typeof headerValue !== "string") {
    return null;
  }

  try {
    const decoded = Buffer.from(headerValue, "base64").toString("utf-8");
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getClaimValues(principal, claimTypes) {
  const claimTypeSet = new Set(claimTypes.map((item) => normalizeClaimType(item)));
  const claims = Array.isArray(principal?.claims) ? principal.claims : [];

  return claims
    .filter((claim) => claimTypeSet.has(normalizeClaimType(claim.typ)))
    .map((claim) => String(claim.val || "").trim())
    .filter(Boolean);
}

function getAllPrincipalMatchValues(principal) {
  const matchClaims = [
    "roles",
    "role",
    "groups",
    "group",
    "http://schemas.microsoft.com/ws/2008/06/identity/claims/role"
  ];

  const values = new Set();
  getClaimValues(principal, matchClaims).forEach((value) => values.add(normalizeClaimValue(value)));

  return values;
}

function resolveAppRole(principal) {
  const values = getAllPrincipalMatchValues(principal);

  for (const role of Object.keys(APP_ROLE_MATCHES)) {
    if (APP_ROLE_MATCHES[role].some((match) => values.has(match))) {
      return role;
    }
  }

  return null;
}

function titleCaseWorkerProfile(value) {
  const normalized = normalizeProfileValue(value);
  if (!normalized) {
    return null;
  }

  if (WORKER_PROFILE_ALIASES[normalized]) {
    return WORKER_PROFILE_ALIASES[normalized];
  }

  return normalized
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function resolveWorkerProfile(principal) {
  const explicitProfile = getClaimValues(principal, WORKER_PROFILE_CLAIMS)
    .map((value) => normalizeProfileValue(value))
    .find((value) => KNOWN_WORKER_PROFILES.has(value));

  if (explicitProfile) {
    return titleCaseWorkerProfile(explicitProfile);
  }

  const matchedRole = Array.from(getAllPrincipalMatchValues(principal))
    .map((value) => normalizeProfileValue(value))
    .find((value) => KNOWN_WORKER_PROFILES.has(value));
  return matchedRole ? titleCaseWorkerProfile(matchedRole) : null;
}

function getRoleSegment(session) {
  if (session.role === "owner" || session.role === "manager") {
    return "manager-ops";
  }

  if (session.role === "assistant-manager") {
    return "assistant-monitoring";
  }

  const profile = normalizeProfileValue(session.workerProfile);
  if (profile === "supervisor") return "live-operations";
  if (profile === "cashier" || profile === "waiter") return "front-of-house";
  if (profile === "cook" || profile === "grill operator" || profile === "fryer operator") return "kitchen";
  if (profile === "cleaner") return "support";
  if (profile === "driver") return "logistics";
  if (profile === "stock controller") return "inventory";
  if (profile === "hr admin" || profile === "hr/admin") return "admin-hr";
  if (profile === "marketing") return "marketing";
  if (profile === "it support") return "it-support";
  return "front-of-house";
}

function canManageEmployees(session) {
  return session?.role === "owner" || getRoleSegment(session) === "admin-hr";
}

function mapStaffRecord(record) {
  const normalized = applyDefaultStaffMetadata(record);
  return {
    empId: normalized.empId || "-",
    firstName: normalized.firstName || "",
    lastName: normalized.lastName || "",
    role: normalized.role || "",
    department: normalized.department || "",
    salaryZar: Number(normalized.salaryZar || 0),
    shift: normalized.shift || "",
    email: String(normalized.email || "").toLowerCase(),
    employmentType: normalized.employmentType || "Full-Time",
    startDate: normalized.startDate || "",
    managerName: normalized.managerName || "",
    active: normalized.active !== false,
    deactivatedAt: normalized.deactivatedAt || "",
    deactivatedBy: normalized.deactivatedBy || "",
    reactivatedAt: normalized.reactivatedAt || "",
    reactivatedBy: normalized.reactivatedBy || ""
  };
}

function pickCurrentEmployee(staffList, session) {
  const username = String(session.username || "").toLowerCase();
  if (!username) {
    return null;
  }
  return staffList.find((item) => item.email === username) || null;
}

function countBy(staffList, key) {
  return staffList.reduce((acc, item) => {
    const bucket = String(item[key] || "Unspecified");
    acc[bucket] = (acc[bucket] || 0) + 1;
    return acc;
  }, {});
}

function toChartEntries(counts) {
  return Object.entries(counts)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value);
}

function toEmployeeRow(staff, includeSalary) {
  const row = {
    EmpID: staff.empId,
    FirstName: staff.firstName,
    LastName: staff.lastName,
    Name: `${staff.firstName} ${staff.lastName}`.trim(),
    Role: staff.role,
    Department: staff.department,
    Shift: staff.shift,
    Email: staff.email,
    EmploymentType: staff.employmentType || "Full-Time",
    StartDate: staff.startDate || "",
    Manager: staff.managerName || "",
    Status: staff.active === false ? "Inactive" : "Active",
    IsActive: staff.active !== false,
    DeactivatedAt: staff.deactivatedAt || "",
    DeactivatedBy: staff.deactivatedBy || "",
    ReactivatedAt: staff.reactivatedAt || "",
    ReactivatedBy: staff.reactivatedBy || ""
  };

  if (includeSalary) {
    row["Salary (ZAR)"] = `R${staff.salaryZar.toLocaleString()}`;
  }

  return row;
}

function toPayslipRow(staff) {
  return {
    EmpID: staff.empId,
    Employee: `${staff.firstName} ${staff.lastName}`.trim(),
    Role: staff.role,
    Shift: staff.shift,
    "Gross Pay": `R${staff.salaryZar.toLocaleString()}`,
    "Payslip Month": "Current"
  };
}

function formatCurrencyZar(value) {
  return `R ${Number(value || 0).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildPayslipDetails(staff) {
  const basicSalary = Number(staff.salaryZar || 0);
  const overtimeHours = staff.empId === "FB005" ? 10 : 0;
  const overtimeRate = 75;
  const overtimePay = overtimeHours * overtimeRate;
  const bonus = 0;
  const grossSalary = basicSalary + overtimePay + bonus;
  const paye = Number((grossSalary * 0.10).toFixed(2));
  const uif = Number((grossSalary * 0.01).toFixed(2));
  const totalDeductions = Number((paye + uif).toFixed(2));
  const netPay = Number((grossSalary - totalDeductions).toFixed(2));

  const now = new Date();
  const payMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const monthLabel = payMonth.toLocaleString("en-ZA", { month: "long", year: "numeric" });
  const lastDay = new Date(payMonth.getFullYear(), payMonth.getMonth() + 1, 0).getDate();
  const paymentDate = `${lastDay} ${monthLabel}`;

  return {
    company: "FOODIEBAR (PTY) LTD",
    monthLabel,
    paymentMethod: "Bank Transfer",
    paymentDate,
    notes: "Overtime calculated based on approved extra hours worked.",
    employee: staff,
    basicSalary,
    overtimeHours,
    overtimeRate,
    overtimePay,
    bonus,
    grossSalary,
    paye,
    uif,
    totalDeductions,
    netPay
  };
}

function serializePayslipView(details) {
  return {
    company: details.company,
    monthLabel: details.monthLabel,
    employee: {
      empId: details.employee.empId,
      name: `${details.employee.firstName} ${details.employee.lastName}`.trim(),
      role: details.employee.role,
      department: details.employee.department,
      shift: details.employee.shift,
      email: details.employee.email
    },
    earnings: {
      basicSalary: formatCurrencyZar(details.basicSalary),
      overtimeHours: `${details.overtimeHours} hrs`,
      overtimeRate: `${formatCurrencyZar(details.overtimeRate)}/hr`,
      overtimePay: formatCurrencyZar(details.overtimePay),
      bonus: formatCurrencyZar(details.bonus),
      grossSalary: formatCurrencyZar(details.grossSalary)
    },
    deductions: {
      paye: formatCurrencyZar(details.paye),
      uif: formatCurrencyZar(details.uif),
      totalDeductions: formatCurrencyZar(details.totalDeductions)
    },
    netPay: formatCurrencyZar(details.netPay),
    payment: {
      method: details.paymentMethod,
      date: details.paymentDate
    },
    notes: details.notes
  };
}

function canDownloadAnyPayslip(session) {
  const segment = getRoleSegment(session);
  return segment === "manager-ops" || segment === "admin-hr";
}

function canDownloadPayslipForEmployee(session, currentEmployee, targetEmployee) {
  if (canDownloadAnyPayslip(session)) {
    return true;
  }

  if (!currentEmployee || !targetEmployee) {
    return false;
  }

  return String(currentEmployee.empId || "") === String(targetEmployee.empId || "");
}

function isValidPayslipAuthCode(targetEmployee, session, authCode) {
  const provided = String(authCode || "").trim();
  if (!provided.includes(".")) {
    return false;
  }

  const currentBucketCode = buildPayslipAuthCode(targetEmployee, session, 0);
  const previousBucketCode = buildPayslipAuthCode(targetEmployee, session, -1);
  return provided === currentBucketCode || provided === previousBucketCode;
}

function buildPayslipText(details) {
  const employeeName = `${details.employee.firstName} ${details.employee.lastName}`.trim();
  return [
    details.company,
    `Employee Payslip - ${details.monthLabel}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Employee Details",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `Employee ID: ${details.employee.empId}`,
    `Name: ${employeeName}`,
    `Role: ${details.employee.role}`,
    `Department: ${details.employee.department}`,
    `Shift: ${details.employee.shift}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Earnings",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `Basic Salary: ${formatCurrencyZar(details.basicSalary)}`,
    `Overtime Hours: ${details.overtimeHours} hrs`,
    `Overtime Rate: ${formatCurrencyZar(details.overtimeRate)}/hr`,
    `Overtime Pay: ${formatCurrencyZar(details.overtimePay)}`,
    `Bonus: ${formatCurrencyZar(details.bonus)}`,
    `Gross Salary: ${formatCurrencyZar(details.grossSalary)}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Deductions",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `PAYE (10%): ${formatCurrencyZar(details.paye)}`,
    `UIF (1%): ${formatCurrencyZar(details.uif)}`,
    `Total Deductions: ${formatCurrencyZar(details.totalDeductions)}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Net Pay",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `Take-Home Pay: ${formatCurrencyZar(details.netPay)}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Payment Details",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    `Payment Method: ${details.paymentMethod}`,
    `Payment Date: ${details.paymentDate}`,
    "",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    "Notes",
    "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━",
    details.notes,
    "",
    "Authorized Signature: __________________"
  ].join("\n");
}

function csvEscape(value) {
  const stringValue = String(value ?? "");
  if (/[,"\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

function toCsv(rows, orderedColumns) {
  if (!rows || rows.length === 0) {
    return "";
  }

  const columns = Array.isArray(orderedColumns) && orderedColumns.length
    ? orderedColumns
    : Object.keys(rows[0]);

  const header = columns.map(csvEscape).join(",");
  const lines = rows.map((row) => columns.map((column) => csvEscape(row[column])).join(","));
  return [header, ...lines].join("\n");
}

function applyMarketingFilters(rows, query) {
  const campaign = String(query?.campaign || "").trim();
  const category = String(query?.category || "").trim();
  const shift = String(query?.shift || "").trim();

  return (rows || []).filter((row) => {
    const campaignOk = !campaign || row.Campaign === campaign;
    const categoryOk = !category || row.Category === category;
    const shiftOk = !shift || row.Shift === shift;
    return campaignOk && categoryOk && shiftOk;
  });
}

function cloneCleanerState() {
  return JSON.parse(JSON.stringify(CLEANER_STATE));
}

function isCleanerSession(session) {
  return getRoleSegment(session) === "support" && normalizeProfileValue(session?.workerProfile) === "cleaner";
}

function addCleanerActionLog(entry) {
  CLEANER_STATE.actionLog.unshift(entry);
  if (CLEANER_STATE.actionLog.length > CLEANER_ACTION_LOG_LIMIT) {
    CLEANER_STATE.actionLog.length = CLEANER_ACTION_LOG_LIMIT;
  }
  persistRuntimeState();
}

function styleSectionHeader(ws, rowNumber, text) {
  ws.mergeCells(`A${rowNumber}:F${rowNumber}`);
  const cell = ws.getCell(`A${rowNumber}`);
  cell.value = text;
  cell.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2B2B2B" } };
  cell.alignment = { horizontal: "left", vertical: "middle" };
}

function setLabelValue(ws, rowNumber, label, value, isCurrency = false) {
  ws.getCell(`A${rowNumber}`).value = label;
  ws.getCell(`A${rowNumber}`).font = { bold: true };
  ws.mergeCells(`B${rowNumber}:F${rowNumber}`);
  const valueCell = ws.getCell(`B${rowNumber}`);
  valueCell.value = value;
  valueCell.alignment = { horizontal: isCurrency ? "right" : "left" };
  if (isCurrency) {
    valueCell.numFmt = '"R" #,##0.00';
  }
}

async function buildPayslipWorkbook(details) {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("Payslip");

  ws.columns = [
    { width: 28 },
    { width: 20 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
    { width: 14 }
  ];

  ws.mergeCells("A1:F1");
  ws.getCell("A1").value = details.company;
  ws.getCell("A1").font = { bold: true, size: 16, color: { argb: "FFFFFFFF" } };
  ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
  ws.getCell("A1").alignment = { horizontal: "center" };

  ws.mergeCells("A2:F2");
  ws.getCell("A2").value = `Employee Payslip - ${details.monthLabel}`;
  ws.getCell("A2").font = { bold: true, size: 12 };
  ws.getCell("A2").alignment = { horizontal: "center" };

  styleSectionHeader(ws, 4, "Employee Details");
  setLabelValue(ws, 5, "Employee ID", details.employee.empId);
  setLabelValue(ws, 6, "Name", `${details.employee.firstName} ${details.employee.lastName}`.trim());
  setLabelValue(ws, 7, "Role", details.employee.role);
  setLabelValue(ws, 8, "Department", details.employee.department);
  setLabelValue(ws, 9, "Shift", details.employee.shift);

  styleSectionHeader(ws, 11, "Earnings");
  setLabelValue(ws, 12, "Basic Salary", details.basicSalary, true);
  setLabelValue(ws, 13, "Overtime Hours", details.overtimeHours);
  setLabelValue(ws, 14, "Overtime Rate", details.overtimeRate, true);
  ws.getCell("A15").value = "Overtime Pay";
  ws.getCell("A15").font = { bold: true };
  ws.mergeCells("B15:F15");
  ws.getCell("B15").value = { formula: "B13*B14" };
  ws.getCell("B15").numFmt = '"R" #,##0.00';
  ws.getCell("B15").alignment = { horizontal: "right" };
  setLabelValue(ws, 16, "Bonus", details.bonus, true);
  ws.getCell("A17").value = "Gross Salary";
  ws.getCell("A17").font = { bold: true };
  ws.mergeCells("B17:F17");
  ws.getCell("B17").value = { formula: "B12+B15+B16" };
  ws.getCell("B17").numFmt = '"R" #,##0.00';
  ws.getCell("B17").alignment = { horizontal: "right" };

  styleSectionHeader(ws, 19, "Deductions");
  ws.getCell("A20").value = "PAYE (10%)";
  ws.getCell("A20").font = { bold: true, color: { argb: "FFC0392B" } };
  ws.mergeCells("B20:F20");
  ws.getCell("B20").value = { formula: "B17*0.10" };
  ws.getCell("B20").numFmt = '"R" #,##0.00';
  ws.getCell("B20").alignment = { horizontal: "right" };
  ws.getCell("A21").value = "UIF (1%)";
  ws.getCell("A21").font = { bold: true, color: { argb: "FFC0392B" } };
  ws.mergeCells("B21:F21");
  ws.getCell("B21").value = { formula: "B17*0.01" };
  ws.getCell("B21").numFmt = '"R" #,##0.00';
  ws.getCell("B21").alignment = { horizontal: "right" };
  ws.getCell("A22").value = "Total Deductions";
  ws.getCell("A22").font = { bold: true, color: { argb: "FFC0392B" } };
  ws.mergeCells("B22:F22");
  ws.getCell("B22").value = { formula: "B20+B21" };
  ws.getCell("B22").numFmt = '"R" #,##0.00';
  ws.getCell("B22").alignment = { horizontal: "right" };

  styleSectionHeader(ws, 24, "Net Pay");
  ws.getCell("A25").value = "Take-Home Pay";
  ws.getCell("A25").font = { bold: true, color: { argb: "FF166534" }, size: 12 };
  ws.mergeCells("B25:F25");
  ws.getCell("B25").value = { formula: "B17-B22" };
  ws.getCell("B25").numFmt = '"R" #,##0.00';
  ws.getCell("B25").alignment = { horizontal: "right" };
  ws.getCell("B25").font = { bold: true, color: { argb: "FF166534" }, size: 12 };

  styleSectionHeader(ws, 27, "Payment Details");
  setLabelValue(ws, 28, "Payment Method", details.paymentMethod);
  setLabelValue(ws, 29, "Payment Date", details.paymentDate);

  styleSectionHeader(ws, 31, "Notes");
  ws.mergeCells("A32:F32");
  ws.getCell("A32").value = details.notes;
  ws.getCell("A32").alignment = { wrapText: true };
  ws.mergeCells("A34:F34");
  ws.getCell("A34").value = "Authorized Signature: __________________";
  ws.getCell("A34").font = { italic: true };

  for (let row = 4; row <= 34; row += 1) {
    for (let col = 1; col <= 6; col += 1) {
      ws.getCell(row, col).border = {
        top: { style: "thin", color: { argb: "FFD1D5DB" } },
        left: { style: "thin", color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin", color: { argb: "FFD1D5DB" } },
        right: { style: "thin", color: { argb: "FFD1D5DB" } }
      };
    }
  }

  return workbook;
}

function buildDashboardView(session, staffList) {
  const segment = getRoleSegment(session);
  const totalEmployees = staffList.length;
  const totalPayroll = staffList.reduce((sum, item) => sum + item.salaryZar, 0);
  const averageSalary = totalEmployees > 0 ? Math.round(totalPayroll / totalEmployees) : 0;
  const departmentCounts = countBy(staffList, "department");
  const shiftCounts = countBy(staffList, "shift");
  const roleCounts = countBy(staffList, "role");
  const currentEmployee = pickCurrentEmployee(staffList, session);

  const activeStaff = staffList.filter((item) => item.active !== false);
  const activeByDepartment = countBy(activeStaff, "department");
  const activeUsers = activeStaff.length;

  const lowShifts = Object.entries(shiftCounts)
    .filter(([, value]) => value <= 2)
    .map(([label]) => label);

  const setSystemProfile = (title, type, focus, azureAccess, graphAccess, powerBiPages) => ({
    title,
    type,
    focus,
    azureAccess,
    graphAccess,
    powerBiPages
  });

  const departmentPayrollRows = Object.keys(departmentCounts).sort().map((department) => {
    const members = staffList.filter((item) => item.department === department);
    const payroll = members.reduce((sum, item) => sum + item.salaryZar, 0);
    return {
      Department: department,
      Headcount: String(members.length),
      "Payroll (ZAR)": `R${payroll.toLocaleString()}`,
      "Avg Salary": `R${(members.length ? Math.round(payroll / members.length) : 0).toLocaleString()}`
    };
  });

  const base = {
    segment,
    roleLabel: MANAGEMENT_ROLES.has(session.role) ? session.role : (session.workerProfile || "Worker"),
    systemProfile: setSystemProfile(
      "Operational Dashboard",
      "Role-based operations surface",
      "Operational visibility based on access policy",
      "Scoped operational data",
      "Identity-based access",
      ["Role dashboard overview"]
    ),
    summary: {
      totalEmployees,
      totalPayroll,
      averageSalary
    },
    filters: {
      departments: Object.keys(departmentCounts).sort(),
      roles: Object.keys(roleCounts).sort(),
      shifts: Object.keys(shiftCounts).sort(),
      enabled: false
    },
    charts: [
      { title: "Department Distribution", items: toChartEntries(departmentCounts) },
      { title: "Shift Coverage", items: toChartEntries(shiftCounts) }
    ],
    kpis: [],
    actions: [],
    employeeRows: [],
    payslipRows: [],
    notices: []
  };

  if (segment === "manager-ops") {
    base.filters.enabled = true;
    base.systemProfile = setSystemProfile(
      "Manager Operational Control System",
      "Full business operations system",
      "Running daily business and decision making",
      "Full access to operations, payroll summaries, sales and inventory",
      "Manage staff roles, approve shifts, and view full org structure",
      [
        "Staff performance overview",
        "Payroll summary (department level)",
        "Shift planning and coverage",
        "Sales vs staffing efficiency"
      ]
    );
    base.kpis = [
      { label: "Total Employees", value: String(totalEmployees), meta: "Operational headcount", tone: "neutral" },
      { label: "Department Payroll", value: `R${totalPayroll.toLocaleString()}`, meta: "Summary-level payroll", tone: "up" },
      { label: "Shift Coverage", value: String(Object.keys(shiftCounts).length), meta: lowShifts.length ? `${lowShifts.length} understaffed` : "All shifts covered", tone: lowShifts.length ? "down" : "up" },
      { label: "Sales Staffing Ratio", value: `${Math.max(1, Math.round((totalEmployees / Math.max(1, Object.keys(departmentCounts).length)) * 10))}:10`, meta: "Efficiency indicator", tone: "neutral" }
    ];
    base.actions = [
      "Review staff performance by department",
      "Approve shift adjustments and role assignments",
      "Track payroll summary variance by department",
      "Balance sales-to-staffing efficiency"
    ];
    base.employeeRows = departmentPayrollRows;
    base.payslipRows = [];
    base.charts = [
      { title: "Staff Performance Overview", items: toChartEntries(activeByDepartment) },
      { title: "Shift Planning & Coverage", items: toChartEntries(shiftCounts) }
    ];
    base.notices.push("Manager payroll visibility is department-summary only.");
    return base;
  }

  if (segment === "assistant-monitoring") {
    base.systemProfile = setSystemProfile(
      "Assistant Manager Monitoring System",
      "Oversight and support system",
      "Support manager and monitor operations",
      "Read-only access to operational data",
      "View team structure and assignments only",
      [
        "Shift coverage status",
        "Attendance tracking",
        "Department staffing levels",
        "Understaffed shift alerts"
      ]
    );
    base.kpis = [
      { label: "Shift Coverage", value: String(Object.keys(shiftCounts).length), meta: "Read-only monitoring", tone: "neutral" },
      { label: "Attendance Tracked", value: String(activeUsers), meta: "Active employees", tone: "up" },
      { label: "Understaffed Shifts", value: String(lowShifts.length), meta: lowShifts.join(", ") || "None", tone: lowShifts.length ? "down" : "up" },
      { label: "Department Staffing", value: String(Object.keys(departmentCounts).length), meta: "Coverage lens", tone: "neutral" }
    ];
    base.actions = [
      "Monitor coverage and attendance exceptions",
      "Escalate understaffed shifts to manager",
      "Track staffing levels per department"
    ];
    base.employeeRows = activeStaff.map((item) => ({
      Name: `${item.firstName} ${item.lastName}`.trim(),
      Role: item.role,
      Department: item.department,
      Shift: item.shift
    }));
    base.notices.push("Assistant Manager has read-only operational access.");
    base.notices.push("Salary details are restricted.");
    base.charts = [
      { title: "Department Staffing Levels", items: toChartEntries(activeByDepartment) },
      { title: "Understaffed Shift Alerts", items: toChartEntries(shiftCounts) }
    ];
    return base;
  }

  if (segment === "live-operations") {
    base.systemProfile = setSystemProfile(
      "Supervisor Live Operations System",
      "Real-time floor control system",
      "Floor control and real-time coordination",
      "Shift schedules and live workforce data",
      "View assigned staff per shift",
      [
        "Current shift staffing",
        "Active employees per department",
        "Real-time workload balance",
        "Understaffed shift alerts"
      ]
    );
    const currentShift = currentEmployee?.shift || "Day";
    const shiftTeam = activeStaff.filter((item) => item.shift === currentShift);
    const activeByDeptShift = countBy(shiftTeam, "department");
    base.kpis = [
      { label: "Current Shift", value: currentShift, meta: "Supervisor scope", tone: "neutral" },
      { label: "Shift Staffing", value: String(shiftTeam.length), meta: "Active employees", tone: "up" },
      { label: "Understaffed Alerts", value: String(lowShifts.length), meta: lowShifts.join(", ") || "None", tone: lowShifts.length ? "down" : "up" },
      { label: "Workload Balance", value: Object.keys(activeByDeptShift).length ? "Balanced" : "Review", meta: "Live distribution", tone: "neutral" }
    ];
    base.actions = [
      "Coordinate staff allocation during active shift",
      "Resolve low-coverage departments in real time",
      "Escalate workload imbalances"
    ];
    base.employeeRows = shiftTeam.map((item) => ({
      Name: `${item.firstName} ${item.lastName}`.trim(),
      Role: item.role,
      Department: item.department,
      Shift: item.shift,
      Status: item.active ? "Active" : "Inactive"
    }));
    base.charts = [
      { title: "Active Employees Per Department", items: toChartEntries(activeByDeptShift) },
      { title: "Real-Time Shift Coverage", items: toChartEntries(shiftCounts) }
    ];
    base.notices.push("Supervisor dashboard is optimized for live operations decisions.");
    return base;
  }

  if (segment === "admin-hr") {
    base.filters.enabled = true;
    base.systemProfile = setSystemProfile(
      "HR Management System",
      "People operations and compliance system",
      "Employee records, payroll controls, and workforce governance",
      "Full access to employee and payroll data",
      "Role governance and org-level visibility",
      [
        "Employee master records",
        "Payroll controls",
        "Shift governance",
        "HR analytics"
      ]
    );
    base.kpis = [
      { label: "Employee Records", value: String(totalEmployees), meta: "HR visibility", tone: "neutral" },
      { label: "Payroll Summary", value: `R${totalPayroll.toLocaleString()}`, meta: "All payslips", tone: "up" },
      { label: "Average Salary", value: `R${averageSalary.toLocaleString()}`, meta: "Department breakdown", tone: "neutral" },
      { label: "Departments", value: String(Object.keys(departmentCounts).length), meta: "HR coordination", tone: "up" }
    ];
    base.actions = ["Maintain employee records", "Review all payslips", "Track salary summaries", "Support departmental planning"];
    base.employeeRows = staffList.map((item) => toEmployeeRow(item, true));
    base.payslipRows = staffList.map(toPayslipRow);
    return base;
  }

  if (segment === "marketing") {
    const now = Date.now();
    const campaigns = ["Summer Combo Blast", "Weekend Flash", "Burger Boost", "Loyalty Push", "Social Reels"]; 
    const productCatalog = [
      { item: "Burger Combo", category: "Combos", basePrice: 122 },
      { item: "Crispy Chicken Wrap", category: "Wraps", basePrice: 94 },
      { item: "Loaded Fries", category: "Sides", basePrice: 65 },
      { item: "Spicy Wings", category: "Starters", basePrice: 88 },
      { item: "Family Box", category: "Family", basePrice: 248 },
      { item: "Milkshake Deluxe", category: "Beverages", basePrice: 56 }
    ];
    const customerSegments = ["Students", "Families", "Professionals", "Tourists"];
    const channels = ["In-store", "Delivery"];
    const shifts = ["Morning", "Day", "Evening"];
    const salesRows = [];

    for (let dayOffset = 44; dayOffset >= 0; dayOffset -= 1) {
      const day = new Date(now - dayOffset * 24 * 60 * 60 * 1000);
      const isoDate = day.toISOString().slice(0, 10);

      for (let idx = 0; idx < 12; idx += 1) {
        const product = productCatalog[(dayOffset + idx) % productCatalog.length];
        const shift = shifts[(dayOffset + idx) % shifts.length];
        const campaign = campaigns[(dayOffset + idx * 2) % campaigns.length];
        const channel = channels[(dayOffset + idx) % channels.length];
        const customerType = (dayOffset + idx) % 3 === 0 ? "Returning" : "New";
        const segmentLabel = customerSegments[(dayOffset + idx * 3) % customerSegments.length];
        const quantity = ((dayOffset + idx) % 4) + 1;
        const multiplier = shift === "Evening" ? 1.2 : shift === "Day" ? 1.05 : 0.9;
        const amount = Math.round(product.basePrice * quantity * multiplier);

        salesRows.push({
          OrderID: `ORD-${isoDate.replace(/-/g, "")}-${String(idx + 1).padStart(3, "0")}`,
          OrderDate: isoDate,
          Shift: shift,
          Campaign: campaign,
          Category: product.category,
          Product: product.item,
          Quantity: quantity,
          Amount: amount,
          Channel: channel,
          CustomerType: customerType,
          CustomerSegment: segmentLabel,
          CustomerID: `CUST-${String((dayOffset * 13 + idx * 7) % 160).padStart(3, "0")}`
        });
      }
    }

    const totalSales = salesRows.reduce((sum, row) => sum + row.Amount, 0);
    const totalOrders = salesRows.length;
    const averageOrderValue = totalOrders > 0 ? Number((totalSales / totalOrders).toFixed(2)) : 0;
    const campaignRevenue = salesRows.reduce((sum, row) => sum + row.Amount, 0);

    const halfway = Math.floor(salesRows.length / 2);
    const firstHalfRevenue = salesRows.slice(0, halfway).reduce((sum, row) => sum + row.Amount, 0);
    const secondHalfRevenue = salesRows.slice(halfway).reduce((sum, row) => sum + row.Amount, 0);
    const customerGrowthPct = firstHalfRevenue > 0
      ? Number((((secondHalfRevenue - firstHalfRevenue) / firstHalfRevenue) * 100).toFixed(1))
      : 0;

    const repeatCustomerIds = new Set(
      salesRows
        .filter((row) => row.CustomerType === "Returning")
        .map((row) => row.CustomerID)
    );
    const repeatCustomers = repeatCustomerIds.size;

    const salesByShiftMap = salesRows.reduce((acc, row) => {
      acc[row.Shift] = (acc[row.Shift] || 0) + row.Amount;
      return acc;
    }, {});
    const ordersBySegmentMap = countBy(salesRows, "CustomerSegment");
    const channelSalesMap = salesRows.reduce((acc, row) => {
      acc[row.Channel] = (acc[row.Channel] || 0) + row.Amount;
      return acc;
    }, {});
    const campaignRevenueMap = salesRows.reduce((acc, row) => {
      acc[row.Campaign] = (acc[row.Campaign] || 0) + row.Amount;
      return acc;
    }, {});
    const productRevenueMap = salesRows.reduce((acc, row) => {
      if (!acc[row.Product]) {
        acc[row.Product] = { quantity: 0, revenue: 0 };
      }
      acc[row.Product].quantity += row.Quantity;
      acc[row.Product].revenue += row.Amount;
      return acc;
    }, {});

    const campaignCostMap = {
      "Summer Combo Blast": 22000,
      "Weekend Flash": 13500,
      "Burger Boost": 18500,
      "Loyalty Push": 9800,
      "Social Reels": 12000
    };

    const campaignTable = campaigns.map((campaign) => {
      const revenue = campaignRevenueMap[campaign] || 0;
      const cost = campaignCostMap[campaign] || 1;
      const roi = Number(((revenue - cost) / cost).toFixed(2));
      return {
        Campaign: campaign,
        Cost: cost,
        Revenue: revenue,
        ROI: roi
      };
    });

    const topSellingItems = Object.entries(productRevenueMap)
      .map(([item, summary]) => ({
        Item: item,
        "Quantity Sold": summary.quantity,
        Revenue: summary.revenue
      }))
      .sort((a, b) => b.Revenue - a.Revenue)
      .slice(0, 6);

    const topProduct = topSellingItems[0]?.Item || "Burger Combo";
    const bestCampaign = campaignTable
      .slice()
      .sort((a, b) => b.ROI - a.ROI)[0]?.Campaign || "Summer Combo Blast";
    const bestShift = Object.entries(salesByShiftMap)
      .sort((a, b) => b[1] - a[1])[0]?.[0] || "Evening";

    base.systemProfile = setSystemProfile(
      "Marketing Performance & Growth Dashboard",
      "Campaign and customer growth system",
      "Sales performance, campaign impact, and customer insights",
      "Sales and customer datasets secured in Azure",
      "Microsoft Graph-controlled role access",
      [
        "Sales performance over time",
        "Campaign ROI and spend impact",
        "Customer retention and growth",
        "Product performance and channels"
      ]
    );
    base.kpis = [
      { label: "Total Sales Revenue", value: `R${totalSales.toLocaleString()}`, meta: "SUM(Sales_Amount)", tone: "up" },
      { label: "Total Orders", value: String(totalOrders), meta: "COUNT(Order_ID)", tone: "neutral" },
      { label: "Average Order Value", value: `R${averageOrderValue.toLocaleString()}`, meta: "Total Sales / Total Orders", tone: "neutral" },
      { label: "Campaign Revenue", value: `R${campaignRevenue.toLocaleString()}`, meta: "Promotion-driven sales", tone: "up" },
      { label: "Customer Growth", value: `${customerGrowthPct}%`, meta: "Trend comparison", tone: customerGrowthPct >= 0 ? "up" : "down" },
      { label: "Repeat Customers", value: String(repeatCustomers), meta: "Retention signal", tone: "neutral" }
    ];
    base.actions = [
      "Launch Campaign",
      "View Campaign Report",
      "Export Sales Report",
      "Refresh Data"
    ];
    base.filters.enabled = true;
    base.charts = [
      { title: "Sales by Shift", items: toChartEntries(salesByShiftMap) },
      { title: "Revenue by Campaign", items: toChartEntries(campaignRevenueMap) }
    ];
    base.notices.push("Marketing dashboard highlights campaign impact, sales performance, and customer behavior trends.");
    base.notices.push("Data source: Azure-backed sales and customer records with Microsoft Graph access control.");

    base.marketingDashboard = {
      kpis: {
        totalSalesRevenue: totalSales,
        totalOrders,
        averageOrderValue,
        campaignRevenue,
        customerGrowthPct,
        repeatCustomers
      },
      salesPerformance: {
        rawSales: salesRows,
        salesByShift: toChartEntries(salesByShiftMap)
      },
      campaignAnalysis: {
        campaignRevenue: toChartEntries(campaignRevenueMap),
        campaignTable
      },
      customerAnalysis: {
        newVsReturning: [
          { label: "New", value: salesRows.filter((row) => row.CustomerType === "New").length },
          { label: "Returning", value: salesRows.filter((row) => row.CustomerType === "Returning").length }
        ],
        ordersPerSegment: toChartEntries(ordersBySegmentMap)
      },
      productPerformance: {
        topSellingItems
      },
      channelAnalysis: {
        salesByChannel: toChartEntries(channelSalesMap)
      },
      slicers: {
        dateModes: ["Day", "Week", "Month"],
        campaigns,
        categories: [...new Set(productCatalog.map((item) => item.category))],
        shifts
      },
      insights: [
        `${bestShift} shift generates the highest revenue trend.`,
        `${bestCampaign} currently shows the strongest campaign ROI.`,
        `Top product: ${topProduct}.`,
        `Customer retention trend is ${customerGrowthPct >= 0 ? "improving" : "declining"} by ${Math.abs(customerGrowthPct)}%.`
      ],
      actionPanel: {
        actions: [
          { key: "launch-campaign", label: "Launch Campaign" },
          { key: "view-campaign-report", label: "View Campaign Report" },
          { key: "export-sales-report", label: "Export Sales Report" },
          { key: "refresh-data", label: "Refresh Data" }
        ]
      }
    };

    return base;
  }

  if (segment === "it-support") {
    const now = Date.now();
    const loginActivity = [];

    staffList.slice(0, 28).forEach((item, index) => {
      const roleLabel = item.role || "Staff";
      const loginAt = new Date(now - index * 28 * 60 * 1000).toISOString();
      loginActivity.push({
        User: `${item.firstName} ${item.lastName}`.trim(),
        Role: roleLabel,
        Department: item.department,
        Shift: item.shift,
        LoginTime: loginAt,
        Status: "Successful"
      });

      if (index % 4 === 0) {
        loginActivity.push({
          User: `${item.firstName} ${item.lastName}`.trim(),
          Role: roleLabel,
          Department: item.department,
          Shift: item.shift,
          LoginTime: new Date(now - (index * 28 + 7) * 60 * 1000).toISOString(),
          Status: "Failed"
        });
      }

      if (index % 9 === 0) {
        loginActivity.push({
          User: `${item.firstName} ${item.lastName}`.trim(),
          Role: roleLabel,
          Department: item.department,
          Shift: item.shift,
          LoginTime: new Date(now - (index * 28 + 10) * 60 * 1000).toISOString(),
          Status: "Failed"
        });
      }
    });

    const failedLogins = loginActivity.filter((entry) => entry.Status === "Failed").length;
    const successfulLogins = loginActivity.filter((entry) => entry.Status === "Successful").length;
    const failedByUser = loginActivity.reduce((acc, entry) => {
      if (entry.Status !== "Failed") return acc;
      acc[entry.User] = (acc[entry.User] || 0) + 1;
      return acc;
    }, {});
    const suspiciousUsers = Object.entries(failedByUser)
      .filter(([, count]) => count >= 2)
      .map(([user, count]) => ({
        user,
        failures: count,
        note: "Multiple failed logins detected"
      }));

    const lockedUserCount = IT_LOCKED_USERS.size;
    const recentActions = IT_ACTION_AUDIT.slice(0, 6);
    const systemErrors = Math.max(1, Math.round(failedLogins * 0.35));
    const securityAlerts = suspiciousUsers.length + Math.max(1, Math.round(failedLogins * 0.15)) + lockedUserCount;
    const unauthorizedAttempts = failedLogins + suspiciousUsers.length + lockedUserCount;
    const activeSessions = Math.max(1, activeUsers - Math.round(failedLogins * 0.2) - lockedUserCount);
    const uptimePct = Number((97.4 + ((activeUsers % 7) * 0.21)).toFixed(2));

    const uptimeTrend = [
      { label: "06:00", uptime: 98.4, responseMs: 182 },
      { label: "09:00", uptime: 98.9, responseMs: 171 },
      { label: "12:00", uptime: 99.2, responseMs: 167 },
      { label: "15:00", uptime: 98.7, responseMs: 178 },
      { label: "18:00", uptime: 98.1, responseMs: 193 },
      { label: "21:00", uptime: uptimePct, responseMs: 188 }
    ];

    const serverStatus = [
      { Server: "API Gateway", Status: "Healthy", LastCheck: new Date(now - 2 * 60 * 1000).toISOString() },
      { Server: "Auth Service", Status: "Healthy", LastCheck: new Date(now - 3 * 60 * 1000).toISOString() },
      { Server: "Reporting Engine", Status: failedLogins > 10 ? "Warning" : "Healthy", LastCheck: new Date(now - 5 * 60 * 1000).toISOString() },
      { Server: "Data Sync", Status: suspiciousUsers.length > 0 ? "Warning" : "Healthy", LastCheck: new Date(now - 4 * 60 * 1000).toISOString() }
    ];

    const errorIncidents = [
      { "Error Type": "Login Timeout", Frequency: String(Math.max(1, Math.round(failedLogins * 0.4))), Status: "Open" },
      { "Error Type": "Token Validation", Frequency: String(Math.max(1, Math.round(failedLogins * 0.25))), Status: "Monitoring" },
      { "Error Type": "Data Sync Retry", Frequency: String(Math.max(1, Math.round(systemErrors * 0.5))), Status: "Resolved" },
      { "Error Type": "API Throttle", Frequency: String(Math.max(1, Math.round(systemErrors * 0.35))), Status: "Monitoring" }
    ];

    const errorsByCategory = [
      { label: "System", value: Math.max(1, Math.round(systemErrors * 0.45)) },
      { label: "Login", value: Math.max(1, Math.round(systemErrors * 0.35)) },
      { label: "Data", value: Math.max(1, Math.round(systemErrors * 0.2)) }
    ];

    const accessLevels = staffList.slice(0, 18).map((item) => {
      const roleValue = normalizeProfileValue(item.role);
      const userLabel = `${item.firstName} ${item.lastName}`.trim();
      const isLocked = IT_LOCKED_USERS.has(normalizeItUserToken(userLabel));
      let accessLevel = "Standard";
      if (isLocked) {
        accessLevel = "Locked";
      } else if (roleValue.includes("owner") || roleValue.includes("manager")) {
        accessLevel = "Privileged";
      } else if (roleValue.includes("it")) {
        accessLevel = "Admin";
      } else if (roleValue.includes("hr")) {
        accessLevel = "Extended";
      }
      return {
        User: userLabel,
        Role: item.role,
        "Access Level": accessLevel
      };
    });

    const usersByRole = toChartEntries(countBy(staffList, "role"));
    const loginsByShift = toChartEntries(countBy(loginActivity, "Shift"));

    base.filters.enabled = true;
    base.systemProfile = setSystemProfile(
      "IT System Monitoring Dashboard",
      "Security and system monitoring system",
      "System stability and security",
      "Full infrastructure access",
      "User login logs and security monitoring",
      [
        "System uptime",
        "Login activity tracking",
        "Error logs",
        "Security alerts",
        "Active users"
      ]
    );
    base.kpis = [
      { label: "Total Active Users", value: String(activeUsers), meta: "COUNTA(UserID)", tone: "up" },
      { label: "System Uptime", value: `${uptimePct}%`, meta: "(Active Time / Total Time) * 100", tone: "up" },
      { label: "Failed Login Attempts", value: String(failedLogins), meta: "COUNTIF(Status, Failed)", tone: failedLogins > 8 ? "down" : "neutral" },
      { label: "Security Alerts", value: String(securityAlerts), meta: suspiciousUsers.length ? "Investigate immediately" : "No critical anomalies", tone: securityAlerts > 4 ? "down" : "neutral" }
    ];
    base.actions = [
      "Reset user access",
      "Lock user account",
      "Generate IT report",
      "Refresh system data"
    ];
    base.employeeRows = loginActivity.map((item) => ({
      User: item.User,
      Role: item.Role,
      Department: item.Department,
      Shift: item.Shift,
      "Login Time": item.LoginTime,
      Status: item.Status
    }));
    base.notices.push(suspiciousUsers.length
      ? `${suspiciousUsers.length} suspicious login patterns detected. Review security activity now.`
      : "No suspicious login clusters detected in the current monitoring window.");
    base.notices.push("IT dashboard provides admin-only control actions and secure infrastructure visibility.");
    if (lockedUserCount > 0) {
      base.notices.push(`${lockedUserCount} user account${lockedUserCount > 1 ? "s are" : " is"} currently locked by IT controls.`);
    }
    if (recentActions.length > 0) {
      const latest = recentActions[0];
      base.notices.push(`Last IT action: ${latest.label} at ${new Date(latest.performedAt).toLocaleString("en-ZA")}.`);
    }
    base.charts = [
      { title: "Users by Role", items: usersByRole },
      { title: "Logins per Shift", items: loginsByShift }
    ];

    base.itDashboard = {
      kpis: {
        totalActiveUsers: activeUsers,
        systemUptimePct: uptimePct,
        failedLoginAttempts: failedLogins,
        activeSessions,
        systemErrors,
        securityAlerts,
        unauthorizedAttempts
      },
      performance: {
        uptimeTrend,
        serverStatus
      },
      security: {
        failedVsSuccessful: { failed: failedLogins, successful: successfulLogins },
        loginActivity,
        suspiciousUsers
      },
      activity: {
        usersByRole,
        loginsByShift
      },
      incidents: {
        errorTable: errorIncidents,
        errorsByCategory
      },
      accessControl: {
        unauthorizedAttempts,
        userAccess: accessLevels
      },
      controlPanel: {
        adminOnly: true,
        actions: [
          { key: "reset-access", label: "Reset User Access" },
          { key: "lock-account", label: "Lock User Account" },
          { key: "generate-report", label: "Generate IT Report" },
          { key: "refresh-data", label: "Refresh System Data" }
        ],
        recentActions: recentActions.map((entry) => ({
          key: entry.actionKey,
          label: entry.label,
          targetUser: entry.targetUser || "",
          performedBy: entry.performedBy,
          performedAt: entry.performedAt
        }))
      },
      slicers: {
        roles: Object.keys(roleCounts).sort(),
        loginStatuses: ["Successful", "Failed"],
        departments: Object.keys(departmentCounts).sort()
      },
      insights: [
        `System uptime is stable at ${uptimePct}%`,
        failedLogins > 5
          ? "High failed login attempts detected in Evening shift"
          : "Failed login attempts are within expected range",
        `Most users active in ${Object.keys(activeByDepartment).sort((a, b) => (activeByDepartment[b] || 0) - (activeByDepartment[a] || 0))[0] || "Operations"} department`,
        suspiciousUsers.length
          ? "Security alert triggered for repeated login failures"
          : "No repeated login-failure pattern detected",
        lockedUserCount > 0
          ? `${lockedUserCount} account lock control${lockedUserCount > 1 ? "s" : ""} currently active`
          : "No active account lock controls"
      ]
    };

    return base;
  }

  if (segment === "inventory") {
    const now = Date.now();
    const categories = ["Proteins", "Produce", "Dairy", "Pantry", "Beverages", "Supplies"];
    const inventoryItems = [
      { Item: "Beef Patties", Category: "Proteins", CurrentQty: 28, Unit: "Units", ReorderPoint: 50, MinLevel: 20, DailyUsage: 8, Value: 4200, Status: "critical", Supplier: "FreshMeat Co", LastUpdated: "2026-04-20 14:30", ETA: "2026-04-21", Movement30d: 240, RecommendedQty: 100 },
      { Item: "Chicken Breast", Category: "Proteins", CurrentQty: 42, Unit: "kg", ReorderPoint: 40, MinLevel: 15, DailyUsage: 6, Value: 5880, Status: "optimal", Supplier: "FreshMeat Co", LastUpdated: "2026-04-20 09:15", ETA: "", Movement30d: 180, RecommendedQty: 0 },
      { Item: "Tomato Sauce", Category: "Pantry", CurrentQty: 8, Unit: "L", ReorderPoint: 15, MinLevel: 5, DailyUsage: 2.5, Value: 640, Status: "critical", Supplier: "PantrySupply Inc", LastUpdated: "2026-04-20 16:00", ETA: "2026-04-22", Movement30d: 75, RecommendedQty: 60 },
      { Item: "Lettuce", Category: "Produce", CurrentQty: 12, Unit: "Heads", ReorderPoint: 20, MinLevel: 8, DailyUsage: 3.5, Value: 360, Status: "reorder", Supplier: "Fresh Produce Ltd", LastUpdated: "2026-04-20 08:00", ETA: "2026-04-21", Movement30d: 105, RecommendedQty: 40 },
      { Item: "Cheese Slices", Category: "Dairy", CurrentQty: 35, Unit: "kg", ReorderPoint: 30, MinLevel: 10, DailyUsage: 4, Value: 7350, Status: "optimal", Supplier: "Dairy Direct", LastUpdated: "2026-04-20 11:45", ETA: "", Movement30d: 120, RecommendedQty: 0 },
      { Item: "Coca-Cola (2L)", Category: "Beverages", CurrentQty: 15, Unit: "Bottles", ReorderPoint: 40, MinLevel: 20, DailyUsage: 4, Value: 2250, Status: "critical", Supplier: "Beverage Distributors", LastUpdated: "2026-04-20 15:30", ETA: "2026-04-21", Movement30d: 120, RecommendedQty: 80 },
      { Item: "Oil (Vegetable)", Category: "Pantry", CurrentQty: 18, Unit: "L", ReorderPoint: 15, MinLevel: 5, DailyUsage: 1.2, Value: 1440, Status: "optimal", Supplier: "PantrySupply Inc", LastUpdated: "2026-04-20 12:00", ETA: "", Movement30d: 36, RecommendedQty: 0 },
      { Item: "Napkins/Serviettes", Category: "Supplies", CurrentQty: 3, Unit: "Boxes", ReorderPoint: 8, MinLevel: 3, DailyUsage: 0.8, Value: 180, Status: "critical", Supplier: "SuppliesPlus", LastUpdated: "2026-04-20 17:00", ETA: "2026-04-22", Movement30d: 24, RecommendedQty: 20 }
    ];

    const wasteData = [
      { Date: "2026-04-20", Item: "Tomato (Spoiled)", Category: "Produce", Amount: 250, Reason: "Expired" },
      { Date: "2026-04-19", Item: "Chicken (Trim)", Category: "Proteins", Amount: 180, Reason: "Trim loss" },
      { Date: "2026-04-18", Item: "Lettuce (Wilted)", Category: "Produce", Amount: 145, Reason: "Spoilage" },
      { Date: "2026-04-17", Item: "Sauce (Spillage)", Category: "Pantry", Amount: 85, Reason: "Spillage" },
      { Date: "2026-04-16", Item: "Milk (Expiry)", Category: "Dairy", Amount: 320, Reason: "Expired" },
      { Date: "2026-04-15", Item: "Beef (Damage)", Category: "Proteins", Amount: 240, Reason: "Damaged" },
      { Date: "2026-04-14", Item: "Cheese (Mold)", Category: "Dairy", Amount: 160, Reason: "Mold" },
      { Date: "2026-04-13", Item: "Fries (Burn)", Category: "Produce", Amount: 95, Reason: "Burned during prep" }
    ];

    const auditLog = [
      { Timestamp: "2026-04-20 17:30", Action: "Stock Adjustment", Details: "Beef Patties: -5 units (Inventory correction)" },
      { Timestamp: "2026-04-20 16:15", Action: "Reorder Placed", Details: "Tomato Sauce: 60L ordered from PantrySupply Inc, ETA 2026-04-22" },
      { Timestamp: "2026-04-20 15:00", Action: "Waste Log", Details: "Lettuce spoilage: 12 heads, R145 loss" },
      { Timestamp: "2026-04-20 14:00", Action: "Stock Count", Details: "Physical count performed: Proteins section, variance -2%" },
      { Timestamp: "2026-04-20 12:30", Action: "Critical Alert", Details: "Coca-Cola stock below reorder point (15 units)" },
      { Timestamp: "2026-04-20 11:00", Action: "Delivery Received", Details: "Cheese Slices: 25kg received from Dairy Direct" },
      { Timestamp: "2026-04-20 09:45", Action: "Audit Complete", Details: "30-day inventory reconciliation: 98.2% accuracy" },
      { Timestamp: "2026-04-19 17:00", Action: "Stock Adjustment", Details: "Oil (Vegetable): +8L from yesterday's delivery correction" }
    ];

    const totalInventoryValue = inventoryItems.reduce((sum, item) => sum + Number(item.Value || 0), 0);
    const criticalCount = inventoryItems.filter((item) => item.Status === "critical").length;
    const totalWaste = wasteData.reduce((sum, waste) => sum + Number(waste.Amount || 0), 0);
    const totalMovement = inventoryItems.reduce((sum, item) => sum + Number(item.Movement30d || 0), 0);
    const totalUnits = inventoryItems.reduce((sum, item) => sum + Number(item.CurrentQty || 0), 0);
    const turnoverRate = totalUnits > 0 ? Math.min(100, Math.round((totalMovement / totalUnits) * 100)) : 0;

    base.systemProfile = setSystemProfile(
      "Stock Control & Inventory Management",
      "Real-time inventory tracking and control system",
      "Stock levels, waste reduction, reorder management, and cost control",
      "Inventory data secured in Azure with managed identity",
      "Inventory role access controlled via Microsoft Graph",
      [
        "Stock levels by category",
        "Fast-moving vs slow-moving items",
        "Waste tracking and cost impact",
        "Reorder recommendations",
        "Supplier and cost analysis"
      ]
    );
    base.kpis = [
      { label: "Total Stock Value", value: `R${totalInventoryValue.toLocaleString()}`, meta: "All active SKUs", tone: "neutral" },
      { label: "Critical Items", value: String(criticalCount), meta: "Below reorder point", tone: criticalCount > 2 ? "down" : "neutral" },
      { label: "Waste (30d)", value: `R${totalWaste.toLocaleString()}`, meta: "Spoilage & loss", tone: "down" },
      { label: "Stock Turnover", value: `${turnoverRate}%`, meta: "Movement velocity", tone: turnoverRate > 60 ? "up" : "neutral" }
    ];
    base.actions = [
      "Adjust Stock",
      "Generate Audit Report",
      "Mark Restocked",
      "Log Waste",
      "Refresh Data"
    ];
    base.notices.push("Inventory dashboard displays real-time stock levels, critical alerts, waste trends, and reorder management.");
    base.notices.push("Data source: Azure-backed inventory systems with Managed Identity access control.");

    base.inventoryDashboard = {
      inventoryItems,
      wasteData,
      auditLog,
      kpis: {
        totalInventoryValue,
        criticalCount,
        totalWaste,
        turnoverRate
      },
      slicers: {
        categories,
        statuses: ["critical", "reorder", "optimal", "overstock"],
        dateRanges: ["7d", "30d", "90d"]
      },
      insights: [
        `${criticalCount} items currently below reorder point – urgent action needed.`,
        `30-day waste total: R${totalWaste.toLocaleString()}. Focus: ${wasteData.slice(0, 1)[0]?.Item || "spoilage reduction"}.`,
        `Stock turnover rate: ${turnoverRate}% – ${turnoverRate > 70 ? "excellent velocity" : "monitor movement patterns"}.`,
        `Top reorder items: ${inventoryItems.filter((i) => i.Status === "reorder").map((i) => i.Item).slice(0, 2).join(", ") || "None pending"}.`
      ],
      actionPanel: {
        actions: [
          { key: "adjust-stock", label: "Adjust Stock" },
          { key: "mark-restocked", label: "Mark Restocked" },
          { key: "log-waste", label: "Log Waste" },
          { key: "generate-report", label: "Download Report" },
          { key: "refresh-data", label: "Refresh Data" }
        ]
      }
    };

    return base;
  }

  const ownPayslip = currentEmployee ? [toPayslipRow(currentEmployee)] : [];
  const roleGroupConfig = {
    "front-of-house": {
      title: "Front of House",
      type: "Self-service employee system",
      focus: "Individual work tracking",
      azure: "Personal records only",
      graph: "Identity authentication only",
      powerBi: ["My shift schedule", "Hours worked", "My payslip access", "Basic team shift view"],
      actions: ["Review my shift schedule", "Track my worked hours", "Access my payslip and shift team"]
    },
    kitchen: {
      title: "Kitchen Team",
      type: "Production workflow system",
      focus: "Food production efficiency",
      azure: "Kitchen orders and staff allocation",
      graph: "Kitchen team access only",
      powerBi: ["Order load per shift", "Kitchen staffing levels", "Preparation workload balance", "Peak hour demand tracking"],
      actions: ["Monitor order load and prep balance", "Track kitchen staffing levels", "Plan for peak demand"]
    },
    support: {
      title: "Support",
      type: "Task execution system",
      focus: "Cleanliness execution",
      azure: "Shift assignment data only",
      graph: "Identity verification only",
      powerBi: ["Assigned shift", "Cleaning area allocation", "Task completion status", "Shift coverage"],
      actions: ["Review assigned cleaning shift", "Complete area tasks", "Update task completion status"]
    },
    logistics: {
      title: "Logistics",
      type: "Delivery tracking system",
      focus: "Delivery efficiency",
      azure: "Delivery routes and order data",
      graph: "Driver authentication and shift access",
      powerBi: ["Active deliveries", "Completed deliveries", "Delivery time tracking", "Driver shift allocation"],
      actions: ["Track active delivery routes", "Monitor completion performance", "Balance driver shift allocation"]
    },
    inventory: {
      title: "Inventory",
      type: "Stock management system",
      focus: "Stock control and supply management",
      azure: "Full inventory database access",
      graph: "Inventory team access",
      powerBi: ["Stock levels", "Fast-moving items", "Restock alerts", "Waste tracking"],
      actions: ["Review stock levels and movement", "Action restock alerts", "Track inventory waste"]
    },
    "it-support": {
      title: "IT Support",
      type: "Security and system monitoring system",
      focus: "System stability and security",
      azure: "Full infrastructure access",
      graph: "User login logs and security monitoring",
      powerBi: ["System uptime", "Login activity tracking", "Error logs", "Security alerts", "Active users"],
      actions: ["Monitor infrastructure uptime", "Track login and security alerts", "Review active users and system errors"]
    }
  };

  const group = roleGroupConfig[segment] || roleGroupConfig["front-of-house"];
  base.systemProfile = setSystemProfile(
    group.title,
    group.type,
    group.focus,
    group.azure,
    group.graph,
    group.powerBi
  );
  base.kpis = [
    { label: "My Role", value: session.workerProfile || "Worker", meta: group.title, tone: "neutral" },
    { label: "Assigned Shift", value: currentEmployee?.shift || "Assigned", meta: "Current schedule", tone: "up" },
    { label: "Team Size (Shift)", value: String(currentEmployee ? staffList.filter((item) => item.shift === currentEmployee.shift).length : 0), meta: "Current shift", tone: "neutral" },
    { label: "Department", value: currentEmployee?.department || "Operations", meta: "Scope view", tone: "neutral" }
  ];
  base.actions = group.actions;
  base.employeeRows = currentEmployee ? [toEmployeeRow(currentEmployee, false)] : [];
  base.payslipRows = segment === "front-of-house" ? ownPayslip : [];
  base.notices.push(segment === "front-of-house"
    ? "Salary and payslip access is restricted to your own profile."
    : "Sensitive payroll data is restricted for this role.");
  return base;
}

function resolvePrincipalName(req, principal) {
  const headerName = String(req.headers[CLIENT_PRINCIPAL_NAME_HEADER] || "").trim();
  if (headerName) {
    return headerName;
  }

  const claimName = getClaimValues(principal, [
    "name",
    "preferred_username",
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"
  ])[0];

  if (claimName) {
    return claimName;
  }

  return String(principal?.userDetails || principal?.userId || "").trim() || null;
}

function getRequestAuthContext(req) {
  // Only trust the Azure Easy Auth header when running on App Service — on any other
  // host the header is user-controllable and must not be used as an auth source.
  const easyAuthPrincipal = IS_AZURE_APP_SERVICE
    ? parseClientPrincipal(req.headers[CLIENT_PRINCIPAL_HEADER])
    : null;
  const principal = easyAuthPrincipal || decodeDevPrincipalCookie(req);
  if (!principal) {
    return {
      principal: null,
      session: null,
      authError: null,
      status: "unauthenticated"
    };
  }

  const role = resolveAppRole(principal);
  if (!role) {
    return {
      principal,
      session: null,
      authError: {
        code: "role_assignment_required",
        message: "Your Microsoft Entra account is signed in but has no dashboard role mapping."
      },
      status: "forbidden"
    };
  }

  const name = resolvePrincipalName(req, principal);
  const username = String(principal.userDetails || name || principal.userId || "").trim() || null;
  const workerProfile = role === "worker" ? resolveWorkerProfile(principal) : null;

  return {
    principal,
    session: {
      username,
      name,
      role,
      workerProfile,
      authProvider: principal.auth_typ || null
    },
    authError: null,
    status: "authenticated"
  };
}

async function loadStaffDirectoryForAuth() {
  try {
    const payload = await loadStaffPayloadFromKeyVault();
    return (payload.staffList || []).map(mapStaffRecord);
  } catch (error) {
    if (LOCAL_DEV_AUTH_ENABLED && LOCAL_DEV_DATA_FALLBACK_ENABLED) {
      return DEV_STAFF_LIST.map(mapStaffRecord);
    }
    throw error;
  }
}

async function getAuthorizedAuthContext(req) {
  const authContext = getRequestAuthContext(req);

  if (authContext.status !== "authenticated") {
    return authContext;
  }

  const username = String(authContext.session?.username || "").trim().toLowerCase();
  if (!username || !username.includes("@")) {
    return {
      principal: authContext.principal,
      session: null,
      authError: {
        code: "email_claim_required",
        message: "Sign-in requires an email identity claim."
      },
      status: "forbidden"
    };
  }

  try {
    const staffList = await loadStaffDirectoryForAuth();
    const employee = pickCurrentEmployee(staffList, authContext.session);

    if (!employee) {
      return {
        principal: authContext.principal,
        session: null,
        authError: {
          code: "email_not_registered",
          message: "Your login email is not registered in the staff directory."
        },
        status: "forbidden"
      };
    }

    return {
      principal: authContext.principal,
      session: authContext.session,
      authError: null,
      status: "authenticated",
      staffList,
      employee
    };
  } catch (_error) {
    return {
      principal: authContext.principal,
      session: null,
      authError: {
        code: "staff_directory_unavailable",
        message: "Staff directory could not be loaded for email validation."
      },
      status: "error"
    };
  }
}

function sendAuthFailure(res, req, authContext) {
  if (authContext.status === "forbidden") {
    return res.status(403).json({
      error: authContext.authError.message,
      code: authContext.authError.code,
      logoutUrl: buildEasyAuthLogoutUrl("/login.html")
    });
  }

  if (authContext.status === "error") {
    return res.status(503).json({
      error: authContext.authError.message,
      code: authContext.authError.code
    });
  }

  return res.status(401).json({
    error: "Authentication required.",
    loginUrl: buildEasyAuthLoginUrl(req.originalUrl)
  });
}

function buildLoginRedirectUrl(req, authContext) {
  const next = normalizeReturnPath(req.originalUrl, "/dashboard.html");
  const params = new URLSearchParams();
  params.set("next", next);

  if (authContext?.authError?.code) {
    params.set("error", authContext.authError.code);
  }

  return `/login.html?${params.toString()}`;
}

function getSessionFromRequest(req) {
  return getRequestAuthContext(req).session;
}

function serializeBootstrap(authContext, req) {
  const localPasswordPolicy = {
    enabled: LOCAL_DEV_AUTH_ENABLED,
    minLength: LOCAL_DEV_PASSWORD_MIN_LENGTH,
    requireUpper: LOCAL_DEV_PASSWORD_REQUIRE_UPPER,
    requireLower: LOCAL_DEV_PASSWORD_REQUIRE_LOWER,
    requireDigit: LOCAL_DEV_PASSWORD_REQUIRE_DIGIT,
    requireSpecial: LOCAL_DEV_PASSWORD_REQUIRE_SPECIAL
  };

  return [
    `window.__BOOTSTRAP_SESSION__ = ${JSON.stringify(authContext.session)};`,
    `window.__BOOTSTRAP_AUTH_ERROR__ = ${JSON.stringify(authContext.authError)};`,
    `window.__AUTH_LOGIN_URL__ = ${JSON.stringify(buildEasyAuthLoginUrl(req.query?.next))};`,
    `window.__AUTH_LOGOUT_URL__ = ${JSON.stringify(buildEasyAuthLogoutUrl(req.query?.next))};`,
    `window.__LOCAL_PASSWORD_POLICY__ = ${JSON.stringify(localPasswordPolicy)};`,
    "window.__DEV_QUICK_LOGIN_ENABLED__ = false;"
  ].join("\n");
}

async function requireSession(req, res, next) {
  const authContext = await getAuthorizedAuthContext(req);
  if (authContext.status !== "authenticated") {
    return sendAuthFailure(res, req, authContext);
  }

  req.session = authContext.session;
  req.staffList = authContext.staffList;
  req.employee = authContext.employee;
  return next();
}

async function requirePageSession(req, res, next) {
  const authContext = await getAuthorizedAuthContext(req);
  if (authContext.status !== "authenticated") {
    return res.redirect(buildLoginRedirectUrl(req, authContext));
  }

  req.session = authContext.session;
  req.staffList = authContext.staffList;
  req.employee = authContext.employee;
  return next();
}

function requireRole(role) {
  return async (req, res, next) => {
    const authContext = req.session
      ? { status: "authenticated", session: req.session, authError: null }
      : await getAuthorizedAuthContext(req);

    if (authContext.status !== "authenticated") {
      return sendAuthFailure(res, req, authContext);
    }
    if (authContext.session.role !== role) {
      return res.status(403).json({ error: `${role} access required.` });
    }

    req.session = authContext.session;
    req.staffList = authContext.staffList;
    req.employee = authContext.employee;
    return next();
  };
}

function requireInternalHealthKey(req, res, next) {
  if (!INTERNAL_HEALTH_API_KEY) {
    return res.status(503).json({ error: "Internal health check key is not configured." });
  }

  const supplied = String(req.headers["x-health-api-key"] || "").trim();
  if (!supplied || !timingSafeStringEqual(supplied, INTERNAL_HEALTH_API_KEY)) {
    return res.status(401).json({ error: "Invalid internal health API key." });
  }

  return next();
}

app.post("/api/auth/login", async (req, res) => {
  if (!LOCAL_DEV_AUTH_ENABLED && !KEY_VAULT_NAME) {
    return res.status(403).json({ error: "Password login is disabled for this environment." });
  }

  const next = normalizeReturnPath(req.body?.next, "/dashboard.html");
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "").trim();

  // Reject oversized payloads before any hash work (DoS guard for slow-hash algos)
  if (password.length > 1024) {
    return res.status(400).json({ error: "Password exceeds maximum allowed length." });
  }

  const { state: loginRateState } = getLoginRateLimitState(req, email);

  if (loginRateState.count >= LOGIN_RATE_LIMIT_MAX_ATTEMPTS) {
    const retryAfterSeconds = getLoginRateLimitRetryAfterSeconds(loginRateState);
    res.set("Retry-After", String(retryAfterSeconds));
    return res.status(429).json({
      error: `Too many login attempts. Try again in ${retryAfterSeconds} seconds.`
    });
  }

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are required." });
  }

  try {
    const staffList = await loadStaffDirectoryForAuth();
    const staffRecord = staffList.find((item) => item.email === email);

    let expectedPassword;
    try {
      expectedPassword = await resolveLoginPassword(email);
    } catch (error) {
      return res.status(503).json({
        error: "Unable to load login credentials from Azure."
      });
    }

    // Always run a hash comparison to equalise response time regardless of whether
    // the email exists — prevents user-enumeration via timing side-channel.
    const passwordMatch = expectedPassword !== null && staffRecord
      ? verifyStoredPassword(password, expectedPassword)
      : false;

    if (!staffRecord || !passwordMatch) {
      registerFailedLoginAttempt(req, email);
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const inferredIdentity = inferDevIdentityFromStaff(staffRecord);
    const principal = buildDevPrincipal(
      inferredIdentity.role,
      inferredIdentity.workerProfile,
      staffRecord.email,
      `${staffRecord.firstName} ${staffRecord.lastName}`.trim()
    );
    setDevPrincipalCookie(res, principal);
    clearFailedLoginAttempts(req, email);

    return res.json({ success: true, redirectTo: next });
  } catch (error) {
    return res.status(503).json({
      error: "Unable to authenticate against the staff directory."
    });
  }
});

app.get("/api/auth/session", requireSession, (req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({ session: req.session });
});

app.get("/api/auth/bootstrap.js", async (req, res) => {
  const authContext = await getAuthorizedAuthContext(req);
  res.set("Cache-Control", "no-store");
  res.type("application/javascript");
  return res.send(serializeBootstrap(authContext, req));
});

app.get("/api/auth/login", (req, res) => {
  return res.redirect(buildEasyAuthLoginUrl(req.query.next));
});

app.get("/api/auth/logout", (req, res) => {
  const next = normalizeReturnPath(req.query.next, "/login.html");
  // Use Easy Auth logout only when on Azure App Service without KV password auth
  // (i.e. Easy Auth is the sole auth mechanism).  When KEY_VAULT_NAME is set the
  // app uses cookie-based auth — clear the cookie and redirect locally.
  if (IS_AZURE_APP_SERVICE && !KEY_VAULT_NAME) {
    return res.redirect(buildEasyAuthLogoutUrl(req.query.next));
  }
  clearDevPrincipalCookie(res);
  return res.redirect(next);
});

app.get("/api/auth/dev-login", async (req, res) => {
  return res.status(410).json({ error: "Dev quick login is permanently disabled." });
});

app.get("/api/auth/dev-logout", (req, res) => {
  return res.status(410).json({ error: "Dev quick logout is permanently disabled." });
});

// Easy Auth endpoints are only provided by Azure App Service.
// In local/dev runs, return users to the login page with a clear error message.
app.get(EASY_AUTH_LOGIN_PATH, (req, res) => {
  if (!IS_AZURE_APP_SERVICE) {
    const next = normalizeReturnPath(req.query.post_login_redirect_uri, "/dashboard.html");
    return res.redirect(`/login.html?error=azure_easy_auth_unavailable&next=${encodeURIComponent(next)}`);
  }

  return res.status(501).send("App Service Easy Auth should handle this route in Azure.");
});

app.get(EASY_AUTH_LOGOUT_PATH, (req, res) => {
  const next = normalizeReturnPath(req.query.post_logout_redirect_uri, "/login.html");
  // When using cookie-based KV auth (no Easy Auth), clear the cookie and redirect.
  // This handles any stale links or redirects that still point to the Easy Auth path.
  if (!IS_AZURE_APP_SERVICE || KEY_VAULT_NAME) {
    clearDevPrincipalCookie(res);
    return res.redirect(next);
  }

  return res.status(501).send("App Service Easy Auth should handle this route in Azure.");
});

app.get("/api/secure/staff", requireRole("owner"), async (_req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const payload = await loadStaffPayloadFromKeyVault();
    return res.json(payload);
  } catch (_error) {
    console.error("Unable to load secure staff payload from Azure Key Vault.");
    return res.status(500).json({
      error: "Secure staff data unavailable. Configure Azure Key Vault access for this app."
    });
  }
});

app.get("/api/dashboard/view", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
    return res.json({
      session: req.session,
      dashboard: buildDashboardView(req.session, staffList)
    });
  } catch (error) {
    if (LOCAL_DEV_AUTH_ENABLED && LOCAL_DEV_DATA_FALLBACK_ENABLED) {
      const staffList = DEV_STAFF_LIST.map(mapStaffRecord);
      return res.json({
        session: req.session,
        dashboard: buildDashboardView(req.session, staffList),
        warning: "Using local development workforce sample because Key Vault data is unavailable."
      });
    }

    return res.status(503).json({
      error: "Dashboard data unavailable. Configure Azure Key Vault access for this app."
    });
  }
});

app.get("/api/ai/status", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const aiContext = getAIRequestContext(req.session);
  const setup = await getAzureOpenAISetupState();

  return res.json({
    session: req.session,
    allowed: Boolean(aiContext),
    roleProfile: aiContext ? aiContext.roleProfile : null,
    roleKey: aiContext ? aiContext.roleKey : null,
    configured: setup.configured,
    provider: "Azure OpenAI",
    setup,
    connectGuide: [
      "Read the signed-in role and current dashboard KPIs.",
      "Highlight the strongest operational signal.",
      "Predict the nearest risk or pressure point.",
      "Recommend one next action within the user's role scope.",
      "Keep role guidance separated by RBAC."
    ]
  });
});

app.get("/api/ai/health", requireSession, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const setup = await getAzureOpenAISetupState();

  if (!setup.configured) {
    return res.json({
      connected: false,
      message: "Azure OpenAI is not configured"
    });
  }

  return res.json({
    connected: true,
    deployment: setup.deployment
  });
});

app.get("/api/menu/items", requireSession, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json({
    source: "seed",
    items: MENU_ITEMS.map(serializeMenuItem)
  });
});

app.get("/api/ai/food-insights", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");
  return res.json(buildFoodInsights(req.session));
});

app.post("/api/ai/allergen-check", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const itemId = String(req.body?.itemId || "").trim();
  const allergyTag = String(req.body?.allergyTag || "").trim().toLowerCase();

  if (!itemId || !allergyTag) {
    return res.status(400).json({ error: "itemId and allergyTag are required." });
  }

  const result = checkMenuAllergen(itemId, allergyTag);
  if (!result) {
    return res.status(404).json({ error: "Menu item not found." });
  }

  return res.json(result);
});

app.post("/api/ai/role-insight", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const aiContext = getAIRequestContext(req.session);
  if (!aiContext) {
    return res.status(403).json({
      error: "AI role insights are available only for authenticated FoodieBar users with a mapped role or worker profile."
    });
  }

  if (!validateAIRequestedRole(req, res, aiContext)) {
    return;
  }

  const setup = await getAzureOpenAISetupState();
  if (!setup.configured) {
    return res.status(503).json({
      error: "Azure OpenAI is not configured on this server.",
      setup
    });
  }

  try {
    const openAI = await getAzureOpenAIClient();
    const prompt = buildRoleAIPrompt(req.session, aiContext.roleProfile, req.body || {});
    const response = await openAI.client.chat.completions.create({
      model: openAI.deployment,
      temperature: 0.2,
      max_tokens: 220,
      messages: [
        {
          role: "system",
          content: "You generate short, operationally useful role-based insights for FoodieBar staff dashboards. Never expose secrets, hidden data, or data outside the user's role scope."
        },
        {
          role: "user",
          content: prompt
        }
      ]
    });

    const content = response.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(502).json({ error: "Azure OpenAI returned an empty response." });
    }

    return res.json({
      provider: "Azure OpenAI",
      role: aiContext.roleProfile,
      roleProfile: aiContext.roleProfile,
      insight: String(content).trim(),
      content: String(content).trim(),
      generatedAt: new Date().toISOString()
    });
  } catch (error) {
    return res.status(502).json({
      error: "Azure OpenAI request failed.",
      detail: String(error.message || error)
    });
  }
});

app.get("/api/ai/powerbi-summary", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const aiContext = getAIRequestContext(req.session);
  if (!aiContext) {
    return res.status(403).json({
      error: "Power BI AI summaries are available only for authenticated FoodieBar users with a mapped role or worker profile."
    });
  }

  if (!validateAIRequestedRole(req, res, aiContext)) {
    return;
  }

  const setup = await getAzureOpenAISetupState();
  if (!setup.configured) {
    return res.status(503).json({
      error: "Azure OpenAI is not configured on this server.",
      setup
    });
  }

  try {
    const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
    const dashboard = buildDashboardView(req.session, staffList);
    const payload = {
      shift: req.employee?.shift || "Current dashboard",
      teamSize: Number(dashboard?.summary?.totalEmployees || 0),
      kpis: (dashboard?.kpis || []).reduce((acc, item) => {
        acc[String(item.label || "metric")] = item.value;
        return acc;
      }, {})
    };

    const openAI = await getAzureOpenAIClient();
    const prompt = `${buildRoleAIPrompt(req.session, aiContext.roleProfile, payload)}\nReturn one short paragraph suitable for a Power BI text card.`;
    const response = await openAI.client.chat.completions.create({
      model: openAI.deployment,
      temperature: 0.2,
      max_tokens: 140,
      messages: [
        {
          role: "system",
          content: "You generate short, Power BI-friendly FoodieBar dashboard summaries. Never expose secrets or hidden data."
        },
        {
          role: "user",
          content: prompt
        }
      ]
    });

    const content = response.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(502).json({ error: "Azure OpenAI returned an empty response." });
    }

    return res.json(toPowerBISummary(content, aiContext.roleProfile));
  } catch (error) {
    return res.status(502).json({
      error: "Azure OpenAI request failed.",
      detail: String(error.message || error)
    });
  }
});

app.post("/api/ai/powerbi-summary", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const aiContext = getAIRequestContext(req.session);
  if (!aiContext) {
    return res.status(403).json({
      error: "Power BI AI summaries are available only for authenticated FoodieBar users with a mapped role or worker profile."
    });
  }

  if (!validateAIRequestedRole(req, res, aiContext)) {
    return;
  }

  const setup = await getAzureOpenAISetupState();
  if (!setup.configured) {
    return res.status(503).json({
      error: "Azure OpenAI is not configured on this server.",
      setup
    });
  }

  try {
    const openAI = await getAzureOpenAIClient();
    const prompt = buildRoleAIPrompt(req.session, aiContext.roleProfile, req.body || {});
    const response = await openAI.client.chat.completions.create({
      model: openAI.deployment,
      temperature: 0.2,
      max_tokens: 220,
      messages: [
        {
          role: "system",
          content: "You generate short, Power BI-friendly operational narratives for FoodieBar dashboards. Never expose secrets, hidden data, or data outside the user's role scope."
        },
        {
          role: "user",
          content: prompt
        }
      ]
    });

    const content = response.choices?.[0]?.message?.content;
    if (!content) {
      return res.status(502).json({ error: "Azure OpenAI returned an empty response." });
    }

    return res.json({
      provider: "Azure OpenAI",
      ...toPowerBISummary(String(content).trim(), aiContext.roleProfile)
    });
  } catch (error) {
    return res.status(502).json({
      error: "Azure OpenAI Power BI summary request failed.",
      detail: String(error.message || error)
    });
  }
});

// ─── Real-time Data Streaming ──────────────────────────────────────────────

app.get("/api/realtime/snapshot", requireSession, (req, res) => {
  res.set("Cache-Control", "no-store");
  
  // Only supervisors and management can access real-time data
  const role = getRoleSegment(req.session);
  if (!["manager-ops", "assistant-monitoring", "live-operations"].includes(role)) {
    return res.status(403).json({ error: "Unauthorized. Real-time data requires supervisor or manager role." });
  }

  try {
    const snapshot = realtimeDataGenerator.getLatestSnapshot();
    return res.json({
      session: req.session,
      realtime: snapshot.data,
      timestamp: snapshot.timestamp
    });
  } catch (err) {
    return res.status(500).json({ error: "Unable to fetch real-time data: " + err.message });
  }
});

app.get("/api/realtime/stream", requireSession, (req, res) => {
  // Only supervisors and management can access real-time streams
  const role = getRoleSegment(req.session);
  if (!["manager-ops", "assistant-monitoring", "live-operations"].includes(role)) {
    return res.status(403).json({ error: "Unauthorized. Real-time streaming requires supervisor or manager role." });
  }

  // Set up Server-Sent Events (SSE) for real-time updates
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive"
  });

  const sessionId = req.session ? req.session.username : "anon-" + Date.now();
  
  // Send initial connection message
  res.write("data: " + JSON.stringify({
    type: "connected",
    message: "Real-time data stream connected",
    timestamp: new Date().toISOString()
  }) + "\n\n");

  // Subscribe to real-time updates
  const unsubscribe = realtimeDataGenerator.subscribe(sessionId, (snapshot) => {
    try {
      res.write("data: " + JSON.stringify({
        type: "update",
        data: snapshot.data,
        timestamp: snapshot.timestamp
      }) + "\n\n");
    } catch (err) {
      console.error("Error writing to SSE stream:", err.message);
    }
  });

  // Clean up on disconnect
  req.on("close", () => {
    unsubscribe();
    console.log(`[RealtimeStream] Client ${sessionId} disconnected`);
  });
});

app.post("/api/marketing/actions", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "marketing") {
    return res.status(403).json({ error: "Marketing access required." });
  }

  const actionKey = String(req.body?.actionKey || "").trim().toLowerCase();
  const campaignName = String(req.body?.campaignName || "").trim();
  const allowedActions = new Set(["launch-campaign", "view-campaign-report", "export-sales-report", "refresh-data"]);
  if (!allowedActions.has(actionKey)) {
    return res.status(400).json({ error: "Invalid marketing action." });
  }

  const actionMessages = {
    "launch-campaign": campaignName
      ? `Campaign ${campaignName} launch workflow started.`
      : "Campaign launch workflow started.",
    "view-campaign-report": "Campaign report prepared.",
    "export-sales-report": "Sales report export prepared.",
    "refresh-data": "Marketing data refreshed."
  };

  return res.json({
    success: true,
    actionKey,
    message: actionMessages[actionKey] || "Action completed."
  });
});

app.get("/api/marketing/report/sales", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "marketing") {
    return res.status(403).json({ error: "Marketing access required." });
  }

  const format = String(req.query.format || "csv").trim().toLowerCase();
  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const dashboard = buildDashboardView(req.session, staffList);
  const rawRows = dashboard?.marketingDashboard?.salesPerformance?.rawSales || [];
  const rows = applyMarketingFilters(rawRows, req.query);

  if (format === "json") {
    return res.json({
      count: rows.length,
      generatedAt: new Date().toISOString(),
      rows
    });
  }

  const csv = toCsv(rows, [
    "OrderID",
    "OrderDate",
    "Shift",
    "Campaign",
    "Category",
    "Product",
    "Quantity",
    "Amount",
    "Channel",
    "CustomerType",
    "CustomerSegment",
    "CustomerID"
  ]);

  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="marketing-sales-report-${stamp}.csv"`);
  return res.send(csv);
});

app.get("/api/marketing/report/campaign", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "marketing") {
    return res.status(403).json({ error: "Marketing access required." });
  }

  const format = String(req.query.format || "csv").trim().toLowerCase();
  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const dashboard = buildDashboardView(req.session, staffList);
  const rawRows = dashboard?.marketingDashboard?.salesPerformance?.rawSales || [];
  const rows = applyMarketingFilters(rawRows, req.query);
  const campaignRevenue = rows.reduce((acc, row) => {
    acc[row.Campaign] = (acc[row.Campaign] || 0) + Number(row.Amount || 0);
    return acc;
  }, {});

  const baseTable = dashboard?.marketingDashboard?.campaignAnalysis?.campaignTable || [];
  const table = baseTable.map((row) => {
    const cost = Number(row.Cost || 0);
    const revenue = campaignRevenue[row.Campaign] || 0;
    const roi = cost > 0 ? Number(((revenue - cost) / cost).toFixed(2)) : 0;
    return {
      Campaign: row.Campaign,
      Cost: cost,
      Revenue: revenue,
      ROI: roi
    };
  });

  if (format === "json") {
    return res.json({
      count: table.length,
      generatedAt: new Date().toISOString(),
      rows: table
    });
  }

  const csv = toCsv(table, ["Campaign", "Cost", "Revenue", "ROI"]);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="marketing-campaign-report-${stamp}.csv"`);
  return res.send(csv);
});

app.post("/api/inventory/actions", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "inventory") {
    return res.status(403).json({ error: "Stock controller access required." });
  }

  const actionKey = String(req.body?.actionKey || "").trim().toLowerCase();
  const itemName = String(req.body?.itemName || "").trim();
  const supplier = String(req.body?.supplier || "").trim();
  const reason = String(req.body?.reason || "").trim();
  const quantityAdjustment = Number(req.body?.quantityAdjustment || 0);
  const restockQuantity = Number(req.body?.restockQuantity || 0);
  const wasteAmount = Number(req.body?.wasteAmount || 0);
  const allowedActions = new Set(["adjust-stock", "generate-audit", "log-waste", "mark-restocked", "refresh-data"]);
  if (!allowedActions.has(actionKey)) {
    return res.status(400).json({ error: "Invalid inventory action." });
  }

  let message = "Action completed.";

  if (actionKey === "adjust-stock") {
    const item = itemName || "Selected item";
    const qty = quantityAdjustment || 0;
    const reasonNote = reason || "manual correction";
    message = `Stock adjusted: ${item} ${qty >= 0 ? "+" : ""}${qty} (${reasonNote}).`;
  }

  if (actionKey === "generate-audit") {
    message = "Inventory audit generated and queued for export.";
  }

  if (actionKey === "mark-restocked") {
    const item = itemName || "Selected item";
    const qty = restockQuantity || 0;
    const supplierName = supplier || "default supplier";
    message = `Restock recorded: ${item} +${qty} units from ${supplierName}.`;
  }

  if (actionKey === "log-waste") {
    const item = itemName || "Selected item";
    const amount = wasteAmount || 0;
    const wasteReason = reason || "waste logged";
    message = `Waste logged: ${item} (R${amount.toLocaleString()}) - ${wasteReason}.`;
  }

  if (actionKey === "refresh-data") {
    message = "Inventory data refreshed from source.";
  }

  return res.json({
    success: true,
    actionKey,
    message
  });
});

app.get("/api/inventory/report/audit", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "inventory") {
    return res.status(403).json({ error: "Stock controller access required." });
  }

  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const dashboard = buildDashboardView(req.session, staffList);
  const auditLog = dashboard?.inventoryDashboard?.auditLog || [];
  
  const csv = toCsv(auditLog, ["Timestamp", "Action", "Details"]);
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="inventory-audit-report-${stamp}.csv"`);
  return res.send(csv);
});

app.get("/api/cleaner/state", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isCleanerSession(req.session)) {
    return res.status(403).json({ error: "Cleaner access required." });
  }

  return res.json({
    state: cloneCleanerState()
  });
});

app.post("/api/cleaner/actions", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!isCleanerSession(req.session)) {
    return res.status(403).json({ error: "Cleaner access required." });
  }

  const actionKey = String(req.body?.actionKey || "").trim().toLowerCase();
  const area = String(req.body?.area || "").trim();
  const incidentDetail = String(req.body?.incidentDetail || "").trim();
  const performedBy = String(req.session?.username || req.session?.name || "Cleaner").trim();
  const allowedActions = new Set(["start-round", "mark-sanitized", "report-incident", "refresh-board"]);

  if (!allowedActions.has(actionKey)) {
    return res.status(400).json({ error: "Invalid cleaner action." });
  }

  let message = "Action completed.";

  if (actionKey === "start-round") {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const entryTask = area ? `Sanitize ${area}` : "New cleaning round";
    CLEANER_STATE.schedule.push({
      time: `${hh}:${mm}`,
      task: entryTask,
      state: "pending"
    });
    message = area
      ? `Cleaning round started for ${area}.`
      : "New cleaning round started.";
  }

  if (actionKey === "mark-sanitized") {
    const targetArea = area || "Selected area";
    const pendingIndex = CLEANER_STATE.schedule.findIndex((item) => item.state !== "done");
    if (pendingIndex >= 0) {
      CLEANER_STATE.schedule[pendingIndex].state = "done";
      CLEANER_STATE.schedule[pendingIndex].task = `${targetArea} sanitized`;
    } else {
      CLEANER_STATE.schedule.push({
        time: new Date().toISOString().slice(11, 16),
        task: `${targetArea} sanitized`,
        state: "done"
      });
    }

    if (CLEANER_STATE.missedAlerts.length > 0) {
      CLEANER_STATE.missedAlerts.shift();
    }
    message = `${targetArea} marked sanitized.`;
  }

  if (actionKey === "report-incident") {
    const detail = incidentDetail || "General hygiene issue reported";
    const maxCode = CLEANER_STATE.incidents.reduce((max, incident) => {
      const codeValue = Number(String(incident.code || "").replace(/[^0-9]/g, ""));
      return Number.isNaN(codeValue) ? max : Math.max(max, codeValue);
    }, 420);
    const nextCode = `INC-${maxCode + 1}`;

    CLEANER_STATE.incidents.unshift({
      code: nextCode,
      detail,
      status: "Reported"
    });
    CLEANER_STATE.missedAlerts.unshift(`New incident ${nextCode}: ${detail}`);
    message = `Incident reported: ${nextCode}.`;
  }

  if (actionKey === "refresh-board") {
    message = "Cleaner board refreshed.";
  }

  addCleanerActionLog({
    actionKey,
    area,
    incidentDetail,
    performedBy,
    performedAt: new Date().toISOString()
  });

  return res.json({
    success: true,
    actionKey,
    message,
    state: cloneCleanerState()
  });
});

app.post("/api/it/actions", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (getRoleSegment(req.session) !== "it-support") {
    return res.status(403).json({ error: "IT Support access required." });
  }

  const actionKey = String(req.body?.actionKey || "").trim().toLowerCase();
  const targetUser = String(req.body?.targetUser || "").trim();
  const performedAt = new Date().toISOString();
  const performedBy = String(req.session?.username || req.session?.name || "IT Admin").trim();
  const allowedActions = new Set(["reset-access", "lock-account", "generate-report", "refresh-data"]);

  if (!allowedActions.has(actionKey)) {
    return res.status(400).json({ error: "Invalid IT action." });
  }

  const actionLabels = {
    "reset-access": "Reset User Access",
    "lock-account": "Lock User Account",
    "generate-report": "Generate IT Report",
    "refresh-data": "Refresh System Data"
  };

  const targetToken = normalizeItUserToken(targetUser);
  const result = {};
  let message = "Action completed.";

  if ((actionKey === "reset-access" || actionKey === "lock-account") && !targetToken) {
    return res.status(400).json({ error: "A target user is required for this action." });
  }

  if (actionKey === "reset-access") {
    IT_ACCESS_RESETS.set(targetToken, {
      user: targetUser,
      at: performedAt,
      by: performedBy
    });
    IT_LOCKED_USERS.delete(targetToken);
    message = `Access reset queued for ${targetUser}.`;
    result.targetUser = targetUser;
  }

  if (actionKey === "lock-account") {
    IT_LOCKED_USERS.set(targetToken, {
      user: targetUser,
      at: performedAt,
      by: performedBy
    });
    message = `Account lock activated for ${targetUser}.`;
    result.targetUser = targetUser;
  }

  if (actionKey === "generate-report") {
    const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
    const view = buildDashboardView(req.session, staffList);
    const report = {
      generatedAt: performedAt,
      generatedBy: performedBy,
      uptimePct: view?.itDashboard?.kpis?.systemUptimePct || 0,
      activeUsers: view?.itDashboard?.kpis?.totalActiveUsers || 0,
      failedLogins: view?.itDashboard?.kpis?.failedLoginAttempts || 0,
      securityAlerts: view?.itDashboard?.kpis?.securityAlerts || 0,
      suspiciousUsers: (view?.itDashboard?.security?.suspiciousUsers || []).map((item) => item.user)
    };
    message = "IT report generated from live dashboard metrics.";
    result.report = report;
  }

  if (actionKey === "refresh-data") {
    const staffList = await loadStaffDirectoryForAuth();
    result.activeUsers = staffList.filter((item) => item.active !== false).length;
    message = "System data refreshed from the staff directory source.";
  }

  const auditEntry = {
    actionKey,
    label: actionLabels[actionKey] || actionKey,
    targetUser: targetUser || "",
    performedBy,
    performedAt
  };
  recordItAction(auditEntry);

  return res.json({
    success: true,
    message,
    action: auditEntry,
    result,
    recentActions: IT_ACTION_AUDIT.slice(0, 8)
  });
});

app.get("/api/payslip/view-data", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const empId = String(req.query.empId || "").trim();
  const authCode = String(req.query.authCode || "").trim();
  if (!empId) {
    return res.status(400).json({ error: "empId is required." });
  }

  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const targetEmployee = staffList.find((item) => String(item.empId || "") === empId);

  if (!targetEmployee) {
    return res.status(404).json({ error: "Payslip employee not found." });
  }

  if (!canDownloadPayslipForEmployee(req.session, req.employee, targetEmployee)) {
    return res.status(403).json({ error: "You are not allowed to view this payslip." });
  }

  if (!isValidPayslipAuthCode(targetEmployee, req.session, authCode)) {
    return res.status(403).json({ error: "A valid payslip auth code is required to view this payslip." });
  }

  const details = buildPayslipDetails(targetEmployee);
  return res.json({ payslip: serializePayslipView(details) });
});

app.get("/api/payslip/download", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const empId = String(req.query.empId || "").trim();
  const authCode = String(req.query.authCode || "").trim();
  const format = String(req.query.format || "xlsx").trim().toLowerCase();

  if (!empId) {
    return res.status(400).json({ error: "empId is required." });
  }

  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const targetEmployee = staffList.find((item) => String(item.empId || "") === empId);

  if (!targetEmployee) {
    return res.status(404).json({ error: "Payslip employee not found." });
  }

  if (!canDownloadPayslipForEmployee(req.session, req.employee, targetEmployee)) {
    return res.status(403).json({ error: "You are not allowed to download this payslip." });
  }

  if (!isValidPayslipAuthCode(targetEmployee, req.session, authCode)) {
    return res.status(403).json({ error: "A valid payslip auth code is required to download this payslip." });
  }

  const details = buildPayslipDetails(targetEmployee);
  const safeMonth = details.monthLabel.toLowerCase().replace(/\s+/g, "-");
  const baseName = `${targetEmployee.empId}-${safeMonth}-payslip`;

  if (format === "txt") {
    const text = buildPayslipText(details);
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${baseName}.txt"`);
    return res.send(text);
  }

  const workbook = await buildPayslipWorkbook(details);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${baseName}.xlsx"`);
  await workbook.xlsx.write(res);
  return res.end();
});

app.get("/api/payslip/auth-code", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const empId = String(req.query.empId || "").trim();
  if (!empId) {
    return res.status(400).json({ error: "empId is required." });
  }

  const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
  const targetEmployee = staffList.find((item) => String(item.empId || "") === empId);
  if (!targetEmployee) {
    return res.status(404).json({ error: "Payslip employee not found." });
  }

  if (!canDownloadPayslipForEmployee(req.session, req.employee, targetEmployee)) {
    return res.status(403).json({ error: "You are not allowed to access this payslip." });
  }

  return res.json({
    authCode: buildPayslipAuthCode(targetEmployee, req.session),
    expiresInMinutes: PAYSLIP_AUTH_WINDOW_MINUTES
  });
});

app.get("/api/profile", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const staffList = Array.isArray(req.staffList) ? req.staffList : await loadStaffDirectoryForAuth();
    const employee = req.employee || pickCurrentEmployee(staffList, req.session);

    if (!employee) {
      return res.status(404).json({
        error: "Profile not found in staff directory.",
        code: "profile_not_found"
      });
    }

    return res.json({
      source: KEY_VAULT_NAME ? "keyvault" : "local-dev",
      profile: {
        empId: employee.empId,
        name: `${employee.firstName} ${employee.lastName}`.trim(),
        email: employee.email,
        role: employee.role,
        department: employee.department,
        shift: employee.shift,
        employmentType: employee.employmentType || "Full-Time",
        startDate: employee.startDate || "",
        managerName: employee.managerName || "",
        active: employee.active !== false,
        deactivatedAt: employee.deactivatedAt || "",
        deactivatedBy: employee.deactivatedBy || ""
      }
    });
  } catch (_error) {
    return res.status(503).json({
      error: "Profile data unavailable from Azure staff directory.",
      code: "profile_data_unavailable"
    });
  }
});

app.post("/api/employees/add", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!canManageEmployees(req.session)) {
    return res.status(403).json({ error: "Owner or HR Admin access required to add employees." });
  }

  const body = req.body || {};
  const required = ["empId", "firstName", "lastName", "email", "role", "department", "salaryZar", "shift", "employmentType", "startDate"];
  const missing = required.filter((k) => !String(body[k] || "").trim());
  if (missing.length) {
    return res.status(400).json({ error: `Missing required fields: ${missing.join(", ")}.` });
  }

  const newEmployee = {
    empId: String(body.empId).trim(),
    firstName: String(body.firstName).trim(),
    lastName: String(body.lastName).trim(),
    email: String(body.email).trim().toLowerCase(),
    role: String(body.role).trim(),
    department: String(body.department).trim(),
    salaryZar: Number(String(body.salaryZar).replace(/[^0-9.]/g, "")),
    shift: String(body.shift).trim(),
    employmentType: String(body.employmentType).trim(),
    startDate: String(body.startDate).trim(),
    managerName: String(body.managerName || "").trim()
  };
  const normalizedEmployee = applyDefaultStaffMetadata(newEmployee);

  if (!normalizedEmployee.email.includes("@")) {
    return res.status(400).json({ error: "Email must be a valid address." });
  }
  if (!normalizedEmployee.salaryZar || normalizedEmployee.salaryZar <= 0) {
    return res.status(400).json({ error: "Salary must be a positive number." });
  }

  if (LOCAL_DEV_AUTH_ENABLED && !KEY_VAULT_NAME) {
    const duplicate = DEV_STAFF_LIST.find(
      (item) => String(item.empId || "").toLowerCase() === normalizedEmployee.empId.toLowerCase() ||
                String(item.email || "").toLowerCase() === normalizedEmployee.email
    );
    if (duplicate) {
      return res.status(409).json({ error: "An employee with that EmpID or email already exists." });
    }

    DEV_STAFF_LIST.push(normalizedEmployee);
    persistRuntimeState();

    return res.json({
      success: true,
      message: "Employee added successfully in local development runtime state.",
      employee: normalizedEmployee
    });
  }

  try {
    const client = getKvClient();

    const existing = await client.getSecret(STAFF_SECRET_NAME);
    const payload = normalizeStaffPayload(existing.value);
    const currentList = payload.staffList || [];

    const duplicate = currentList.find(
      (item) => String(item.empId || "").toLowerCase() === normalizedEmployee.empId.toLowerCase() ||
                String(item.email || "").toLowerCase() === normalizedEmployee.email
    );
    if (duplicate) {
      return res.status(409).json({ error: "An employee with that EmpID or email already exists." });
    }

    currentList.push(normalizedEmployee);
    await client.setSecret(STAFF_SECRET_NAME, JSON.stringify({ staffList: currentList }));
    _kvCache.delete(STAFF_SECRET_NAME);

    return res.json({ success: true, message: "Employee added successfully.", employee: normalizedEmployee });
  } catch (err) {
    return res.status(503).json({ error: "Failed to update staff directory in Key Vault.", detail: err.message });
  }
});

app.put("/api/employees/:empId", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!canManageEmployees(req.session)) {
    return res.status(403).json({ error: "Owner or HR Admin access required to update employees." });
  }

  const targetEmpId = String(req.params.empId || "").trim();
  if (!targetEmpId) {
    return res.status(400).json({ error: "Employee ID is required." });
  }

  const body = req.body || {};

  try {
    const client = getKvClient();
    const existing = await client.getSecret(STAFF_SECRET_NAME);
    const payload = normalizeStaffPayload(existing.value);
    const currentList = payload.staffList || [];
    const recordIndex = currentList.findIndex((item) => String(item.empId || "") === targetEmpId);

    if (recordIndex < 0) {
      return res.status(404).json({ error: "Employee not found." });
    }

    const merged = applyDefaultStaffMetadata({
      ...currentList[recordIndex],
      firstName: String(body.firstName || currentList[recordIndex].firstName || "").trim(),
      lastName: String(body.lastName || currentList[recordIndex].lastName || "").trim(),
      email: String(body.email || currentList[recordIndex].email || "").trim().toLowerCase(),
      role: String(body.role || currentList[recordIndex].role || "").trim(),
      department: String(body.department || currentList[recordIndex].department || "").trim(),
      salaryZar: body.salaryZar == null || body.salaryZar === ""
        ? Number(currentList[recordIndex].salaryZar || 0)
        : Number(String(body.salaryZar).replace(/[^0-9.]/g, "")),
      shift: String(body.shift || currentList[recordIndex].shift || "").trim(),
      employmentType: String(body.employmentType || currentList[recordIndex].employmentType || "").trim(),
      startDate: String(body.startDate || currentList[recordIndex].startDate || "").trim(),
      managerName: String(body.managerName || currentList[recordIndex].managerName || "").trim(),
      empId: targetEmpId
    });

    if (!merged.email.includes("@")) {
      return res.status(400).json({ error: "Email must be a valid address." });
    }
    if (!merged.salaryZar || merged.salaryZar <= 0) {
      return res.status(400).json({ error: "Salary must be a positive number." });
    }

    const duplicate = currentList.find((item, index) => {
      if (index === recordIndex) return false;
      return String(item.email || "").toLowerCase() === merged.email;
    });
    if (duplicate) {
      return res.status(409).json({ error: "Another employee already uses that email address." });
    }

    currentList[recordIndex] = merged;
    await client.setSecret(STAFF_SECRET_NAME, JSON.stringify({ staffList: currentList }));
    _kvCache.delete(STAFF_SECRET_NAME);

    return res.json({ success: true, message: "Employee updated successfully.", employee: merged });
  } catch (err) {
    return res.status(503).json({ error: "Failed to update employee in Key Vault.", detail: err.message });
  }
});

app.patch("/api/employees/:empId/status", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!canManageEmployees(req.session)) {
    return res.status(403).json({ error: "Owner or HR Admin access required to change employee status." });
  }

  const targetEmpId = String(req.params.empId || "").trim();
  const action = String(req.body?.action || "deactivate").trim().toLowerCase();
  const active = action === "reactivate";
  const changedBy = String(req.session?.username || req.session?.name || "HR Admin").trim();

  if (!targetEmpId) {
    return res.status(400).json({ error: "Employee ID is required." });
  }

  if (!["deactivate", "reactivate"].includes(action)) {
    return res.status(400).json({ error: "Action must be deactivate or reactivate." });
  }

  if (LOCAL_DEV_AUTH_ENABLED && !KEY_VAULT_NAME) {
    return res.json({
      success: true,
      message: active ? "Employee reactivated in local development mode." : "Employee deactivated in local development mode.",
      employee: { empId: targetEmpId, active }
    });
  }

  try {
    const client = getKvClient();
    const existing = await client.getSecret(STAFF_SECRET_NAME);
    const payload = normalizeStaffPayload(existing.value);
    const currentList = payload.staffList || [];
    const recordIndex = currentList.findIndex((item) => String(item.empId || "") === targetEmpId);

    if (recordIndex < 0) {
      return res.status(404).json({ error: "Employee not found." });
    }

    const current = applyDefaultStaffMetadata(currentList[recordIndex]);
    const now = new Date().toISOString();
    const updated = {
      ...current,
      active,
      deactivatedAt: active ? current.deactivatedAt : now,
      deactivatedBy: active ? current.deactivatedBy : changedBy,
      reactivatedAt: active ? now : current.reactivatedAt,
      reactivatedBy: active ? changedBy : current.reactivatedBy
    };

    currentList[recordIndex] = updated;
    await client.setSecret(STAFF_SECRET_NAME, JSON.stringify({ staffList: currentList }));
    _kvCache.delete(STAFF_SECRET_NAME);

    return res.json({
      success: true,
      message: active ? "Employee reactivated successfully." : "Employee deactivated successfully.",
      employee: updated
    });
  } catch (err) {
    return res.status(503).json({ error: "Failed to change employee status in Key Vault.", detail: err.message });
  }
});

app.post("/api/employees/backfill-defaults", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  if (!canManageEmployees(req.session)) {
    return res.status(403).json({ error: "Owner or HR Admin access required to backfill employees." });
  }

  if (LOCAL_DEV_AUTH_ENABLED && !KEY_VAULT_NAME) {
    const updatedCount = DEV_STAFF_LIST.filter((item) => {
      const normalized = applyDefaultStaffMetadata(item);
      return normalized.employmentType !== item.employmentType || normalized.startDate !== item.startDate || normalized.managerName !== item.managerName;
    }).length;
    return res.json({ success: true, updatedCount, message: "Local development sample metadata backfill simulated." });
  }

  try {
    const client = getKvClient();
    const existing = await client.getSecret(STAFF_SECRET_NAME);
    const payload = normalizeStaffPayload(existing.value);
    const currentList = payload.staffList || [];

    let updatedCount = 0;
    const normalizedList = currentList.map((item) => {
      const normalized = applyDefaultStaffMetadata(item);
      if (
        normalized.employmentType !== item.employmentType ||
        normalized.startDate !== item.startDate ||
        normalized.managerName !== item.managerName
      ) {
        updatedCount += 1;
      }
      return normalized;
    });

    if (updatedCount > 0) {
      await client.setSecret(STAFF_SECRET_NAME, JSON.stringify({ staffList: normalizedList }));
      _kvCache.delete(STAFF_SECRET_NAME);
    }

    return res.json({ success: true, updatedCount, message: updatedCount > 0 ? "Legacy employee records normalized." : "Employee records already normalized." });
  } catch (err) {
    return res.status(503).json({ error: "Failed to backfill employee metadata in Key Vault.", detail: err.message });
  }
});

app.get("/api/secure/health", requireSession, async (req, res) => {
  res.set("Cache-Control", "no-store");

  const segment = getRoleSegment(req.session);
  if (!["manager-ops", "it-support"].includes(segment)) {
    return res.status(403).json({ error: "Manager or IT Support access required." });
  }

  const report = {
    status: "ok",
    keyVaultConfigured: Boolean(KEY_VAULT_NAME),
    keyVaultReachable: false,
    loginSecretName: LOGIN_PASSWORD_SECRET_NAME,
    loginCredentialsReachable: false,
    source: "none"
  };

  try {
    await loadStaffPayloadFromKeyVault();
    await loadLoginPasswordMapFromKeyVault();
    report.keyVaultReachable = true;
    report.loginCredentialsReachable = true;
    report.source = "keyvault";
    return res.json(report);
  } catch (_keyVaultError) {
    report.status = "error";
    report.source = "unavailable";
    return res.status(503).json(report);
  }
});

app.get("/api/internal/health", requireInternalHealthKey, async (_req, res) => {
  res.set("Cache-Control", "no-store");
  const report = {
    status: "ok",
    keyVaultConfigured: Boolean(KEY_VAULT_NAME),
    keyVaultReachable: false,
    loginCredentialsReachable: false,
    source: "none"
  };

  try {
    await loadStaffPayloadFromKeyVault();
    await loadLoginPasswordMapFromKeyVault();
    report.keyVaultReachable = true;
    report.loginCredentialsReachable = true;
    report.source = "keyvault";
    return res.json(report);
  } catch {
    report.status = "error";
    report.source = "unavailable";
    return res.status(503).json(report);
  }
});

PROTECTED_PAGE_FILES.forEach((fileName) => {
  app.get(`/${fileName}`, requirePageSession, (_req, res) => {
    res.sendFile(path.join(dashboardRoot, fileName));
  });

  const withoutExt = fileName.replace(/\.html$/i, "");
  if (withoutExt && withoutExt !== fileName) {
    app.get(`/${withoutExt}`, requirePageSession, (_req, res) => {
      res.sendFile(path.join(dashboardRoot, fileName));
    });

    app.get(`/dashboard/${withoutExt}`, requirePageSession, (_req, res) => {
      res.sendFile(path.join(dashboardRoot, fileName));
    });
  }
});

app.use("/dashboard", requirePageSession, express.static(dashboardRoot));

app.use(express.static(dashboardRoot));

app.get("/", requirePageSession, (_req, res) => {
  res.sendFile(path.join(dashboardRoot, "dashboard.html"));
});

app.listen(PORT, () => {
  console.log(`Dashboard server listening on http://localhost:${PORT}`);
});
