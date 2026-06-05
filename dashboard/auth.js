/**
 * auth.js — shared auth guard for Foodie Bar dashboards.
 * Loaded as a plain <script> before each page script.
 * Exposes window.ForkAuth.
 */
(function () {
  var ROLE_HOME = {
    owner: "dashboard.html",
    manager: "dashboard.html",
    "assistant-manager": "dashboard.html",
    worker: "dashboard.html"
  };

  function getSession() {
    return window.__BOOTSTRAP_SESSION__ || null;
  }

  function getAuthError() {
    return window.__BOOTSTRAP_AUTH_ERROR__ || null;
  }

  function redirectToLogin() {
    var here = window.location.pathname + window.location.search;
    window.location.replace("login.html?next=" + encodeURIComponent(here));
  }

  function getHomeForRole(role) {
    return ROLE_HOME[role] || "dashboard.html";
  }

  function redirectToRoleHome(session) {
    window.location.replace(getHomeForRole(session.role));
  }

  function capitalize(str) {
    if (!str) {
      return "Unknown";
    }

    return str.split("-").map(function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(" ");
  }

  function normalize(str) {
    return String(str || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function allowedAliases(value) {
    var key = normalize(value);
    var aliases = {
      hr: ["hr-admin"],
      inventory: ["stock-controller"],
      "assistant-manager": ["assistant-manager"]
    };
    return [key].concat(aliases[key] || []);
  }

  function sessionAllows(session, allowedRoles) {
    if (!allowedRoles) {
      return true;
    }

    var role = normalize(session.role);
    var profile = normalize(session.workerProfile);
    return allowedRoles.some(function (allowed) {
      return allowedAliases(allowed).some(function (alias) {
        return alias === role || alias === profile;
      });
    });
  }

  /**
   * Call on protected pages.
   * allowedRoles: array of role/profile strings, or null for any authenticated user.
   * Returns session or null (and redirects if unauthorised).
   */
  function requireAuth(allowedRoles) {
    var session = getSession();
    var authError = getAuthError();
    if (!session) {
      if (authError && authError.code) {
        var here = window.location.pathname + window.location.search;
        window.location.replace("login.html?error=" + encodeURIComponent(authError.code) + "&next=" + encodeURIComponent(here));
        return null;
      }
      redirectToLogin();
      return null;
    }
    if (!sessionAllows(session, allowedRoles)) {
      redirectToRoleHome(session);
      return null;
    }
    return session;
  }

  function logout() {
    window.location.assign(window.__AUTH_LOGOUT_URL__ || "/api/auth/logout?next=/login.html");
  }

  /**
   * Prepend a sign-out bar inside .layout (or body) after DOMContentLoaded.
   */
  function renderLogoutBar(session) {
    var bar = document.createElement("div");
    bar.id = "logout-bar";
    bar.style.cssText = [
      "display:flex",
      "justify-content:flex-end",
      "align-items:center",
      "gap:12px",
      "padding:8px 0 2px",
      "font-size:0.82rem",
      "color:var(--muted,#a09890)",
      "font-family:Sora,sans-serif",
    ].join(";");

    var label = document.createElement("span");
    var roleLabel = session.workerProfile ? session.workerProfile : capitalize(session.role);
    label.textContent = "Signed in as " + session.name + " (" + roleLabel + ")";

    var btn = document.createElement("button");
    btn.textContent = "Sign Out";
    btn.style.cssText = [
      "border:1px solid rgba(255,255,255,0.15)",
      "background:rgba(201,169,110,0.09)",
      "border-radius:8px",
      "padding:6px 13px",
      "cursor:pointer",
      "font-family:inherit",
      "font-size:0.8rem",
      "color:var(--ink,#f0ece6)",
      "transition:background 0.2s",
    ].join(";");
    btn.onmouseenter = function () { btn.style.background = "rgba(255,255,255,0.12)"; };
    btn.onmouseleave = function () { btn.style.background = "rgba(201,169,110,0.09)"; };
    btn.onclick = logout;

    bar.appendChild(label);
    bar.appendChild(btn);

    var layout = document.querySelector(".layout");
    if (layout) {
      layout.prepend(bar);
    } else {
      document.body.prepend(bar);
    }
  }

  window.ForkAuth = {
    requireAuth: requireAuth,
    logout: logout,
    getSession: getSession,
    getAuthError: getAuthError,
    renderLogoutBar: renderLogoutBar,
    getHomeForRole: getHomeForRole,
    redirectToRoleHome: redirectToRoleHome
  };
})();
