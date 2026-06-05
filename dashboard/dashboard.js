(function () {
  function byId(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderOptions(selectId, values, placeholder) {
    var select = byId(selectId);
    if (!select) return;

    select.innerHTML = "";
    var base = document.createElement("option");
    base.value = "";
    base.textContent = placeholder;
    select.appendChild(base);

    values.forEach(function (value) {
      var option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    });
  }

  function formatKpi(kpi) {
    return [
      '<article class="kpi-card">',
      "<p>" + esc(kpi.label) + "</p>",
      "<h2>" + esc(kpi.value) + "</h2>",
      '<span class="pill ' + esc(kpi.tone || "neutral") + '">' + esc(kpi.meta || "") + "</span>",
      "</article>"
    ].join("");
  }

  function clearChildren(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function buildHeaderRow(columns) {
    var tr = document.createElement("tr");
    columns.forEach(function (column) {
      var th = document.createElement("th");
      th.textContent = String(column == null ? "" : column);
      tr.appendChild(th);
    });
    return tr;
  }

  function buildBodyRows(columns, rows) {
    return rows.map(function (row) {
      var tr = document.createElement("tr");
      columns.forEach(function (column) {
        var td = document.createElement("td");
        td.textContent = String(row[column] == null ? "" : row[column]);
        tr.appendChild(td);
      });
      return tr;
    });
  }

  function renderTable(headId, bodyId, rows) {
    var head = byId(headId);
    var body = byId(bodyId);
    if (!head || !body) return;

    clearChildren(head);
    clearChildren(body);

    if (!rows || rows.length === 0) {
      var emptyRow = document.createElement("tr");
      var emptyCell = document.createElement("td");
      emptyCell.colSpan = 8;
      emptyCell.textContent = "No data available for this view.";
      emptyRow.appendChild(emptyCell);
      body.appendChild(emptyRow);
      return;
    }

    var columns = Object.keys(rows[0]);
    head.appendChild(buildHeaderRow(columns));
    buildBodyRows(columns, rows).forEach(function (tr) {
      body.appendChild(tr);
    });
  }

  function renderPayslipTable(rows) {
    var head = byId("payslipsHead");
    var body = byId("payslipsBody");
    if (!head || !body) return;

    if (!rows || rows.length === 0) {
      renderTable("payslipsHead", "payslipsBody", rows);
      return;
    }

    var columns = Object.keys(rows[0]);
    head.innerHTML = "<tr>" + columns.map(function (column) {
      return "<th>" + esc(column) + "</th>";
    }).join("") + "<th>View</th></tr>";

    body.innerHTML = rows.map(function (row) {
      var empId = encodeURIComponent(String(row.EmpID || ""));
      var viewUrl = "payslip-view.html?empId=" + empId;
      var cells = columns.map(function (column) {
        return "<td>" + esc(row[column]) + "</td>";
      }).join("");

      return [
        "<tr>",
        cells,
        '<td>',
        '<a class="btn btn-ghost" style="padding:6px 10px; font-size:0.7rem;" href="' + viewUrl + '">View Payslip</a>',
        '</td>',
        "</tr>"
      ].join("");
    }).join("");
  }

  function normalizeValue(value) {
    return String(value || "").toLowerCase();
  }

  function applyFilters(rows) {
    var dept = normalizeValue(byId("departmentFilter") && byId("departmentFilter").value);
    var role = normalizeValue(byId("roleFilter") && byId("roleFilter").value);
    var shift = normalizeValue(byId("shiftFilter") && byId("shiftFilter").value);

    return rows.filter(function (row) {
      var departmentOk = !dept || normalizeValue(row.Department) === dept;
      var roleOk = !role || normalizeValue(row.Role) === role;
      var shiftOk = !shift || normalizeValue(row.Shift) === shift;
      return departmentOk && roleOk && shiftOk;
    });
  }

  function renderCharts(charts) {
    var chartGrid = byId("chartGrid");
    if (!chartGrid) return;

    chartGrid.innerHTML = (charts || []).map(function (chart) {
      var max = chart.items.reduce(function (acc, item) {
        return Math.max(acc, item.value || 0);
      }, 0) || 1;

      var bars = chart.items.map(function (item) {
        var width = Math.max(6, Math.round((item.value / max) * 100));
        return [
          "<li>",
          '<div class="bar-meta"><span>' + esc(item.label) + "</span><strong>" + esc(item.value) + "</strong></div>",
          '<div class="bar-track"><div class="bar-fill" style="width:' + width + '%"></div></div>',
          "</li>"
        ].join("");
      }).join("");

      return [
        '<article class="panel" style="padding:14px 16px;">',
        "<h4 style=\"margin:0 0 10px;\">" + esc(chart.title) + "</h4>",
        '<ul class="chart-bars">' + bars + "</ul>",
        "</article>"
      ].join("");
    }).join("");
  }

  function renderProfile(profilePayload) {
    var source = byId("profileSource");
    var profileList = byId("profileList");
    if (!source || !profileList) return;

    if (!profilePayload || !profilePayload.profile) {
      source.textContent = "Profile unavailable";
      profileList.innerHTML = [
        "<li>",
        "<div><strong>Profile not found</strong><div class=\"meta\">No matching email in staff directory</div></div>",
        "</li>"
      ].join("");
      return;
    }

    source.textContent = profilePayload.source === "keyvault" ? "Azure Key Vault directory" : "Local development directory";
    var p = profilePayload.profile;
    profileList.innerHTML = [
      "<li><div><strong>Name</strong><div class=\"meta\">" + esc(p.name) + "</div></div><div class=\"status ready\">" + esc(p.empId) + "</div></li>",
      "<li><div><strong>Email</strong><div class=\"meta\">" + esc(p.email) + "</div></div><div class=\"status pending\">Primary</div></li>",
      "<li><div><strong>Role</strong><div class=\"meta\">" + esc(p.role) + "</div></div><div class=\"status ready\">Assigned</div></li>",
      "<li><div><strong>Department</strong><div class=\"meta\">" + esc(p.department) + "</div></div><div class=\"status preparing\">" + esc(p.shift) + " Shift</div></li>"
    ].join("");
  }

  function renderDashboardPayload(payload) {
    var dashboard = payload.dashboard || {};
    var session = payload.session || {};
    var profile = dashboard.systemProfile || {};

    if (session.role === "owner") {
      window.location.replace("owner.html");
      return;
    }

    if (session.role === "manager") {
      window.location.replace("manager.html");
      return;
    }

    if (session.role === "assistant-manager") {
      window.location.replace("assistant-manager.html");
      return;
    }

    if (dashboard.segment === "admin-hr") {
      window.location.replace("hr-dashboard.html");
      return;
    }

    if (dashboard.segment === "it-support") {
      window.location.replace("it-dashboard.html");
      return;
    }

    if (dashboard.segment === "marketing") {
      window.location.replace("marketing-dashboard.html");
      return;
    }

    if (dashboard.segment === "inventory") {
      window.location.replace("inventory-dashboard.html");
      return;
    }

    if (dashboard.segment === "support" && String(session.workerProfile || "").toLowerCase() === "cleaner") {
      window.location.replace("cleaner-dashboard.html");
      return;
    }

    if (session.role === "worker") {
      var workerProfile = String(session.workerProfile || "").trim().toLowerCase().replace(/[\s_-]+/g, " ");
      if (workerProfile === "supervisor") {
        window.location.replace("supervisor-dashboard.html");
        return;
      }
      if (workerProfile === "waiter") {
        window.location.replace("waiter-dashboard.html");
        return;
      }
      var profilePages = ["cashier", "cook", "grill operator", "fryer operator", "driver"];
      if (profilePages.indexOf(workerProfile) !== -1) {
        window.location.replace("worker-profile-dashboard.html");
        return;
      }
      window.location.replace("worker.html");
      return;
    }

    byId("viewEyebrow").textContent = "Role-Based Dashboard";
    byId("viewTitle").innerHTML = "Foodie Bar<br />" + esc(profile.title || dashboard.segment || "Operations") + " View";
    byId("viewSubtitle").textContent = profile.focus || "This workspace is automatically tailored to your role and access scope.";
    byId("roleBadge").textContent = (dashboard.roleLabel || "User") + " Access";
    byId("mainEmailText").textContent = "Main email: " + (session.username || "Not available");

    byId("scopeTitle").textContent = profile.type || "Your data scope is enforced by role.";
    byId("scopeText").textContent = profile.azureAccess || "Sensitive salary and payslip data is restricted according to role policy.";

    var bullets = [
      "Azure scope: " + (profile.azureAccess || "Role-scoped operational data"),
      "Microsoft Graph: " + (profile.graphAccess || "Role-based identity and assignment access")
    ];
    (profile.powerBiPages || []).forEach(function (page) {
      bullets.push("Power BI: " + page);
    });
    byId("scopeBullets").innerHTML = bullets.map(function (text) { return "<li>" + esc(text) + "</li>"; }).join("");

    byId("kpiGrid").innerHTML = (dashboard.kpis || []).map(formatKpi).join("");
    byId("actionList").innerHTML = (dashboard.actions || []).map(function (item) {
      return "<li>" + esc(item) + "</li>";
    }).join("");

    renderCharts(dashboard.charts || []);

    var employeesRows = dashboard.employeeRows || [];
    var payslipRows = dashboard.payslipRows || [];

    var filterPanel = byId("filterPanel");
    if (dashboard.filters && dashboard.filters.enabled) {
      filterPanel.hidden = false;
      renderOptions("departmentFilter", dashboard.filters.departments || [], "All departments");
      renderOptions("roleFilter", dashboard.filters.roles || [], "All roles");
      renderOptions("shiftFilter", dashboard.filters.shifts || [], "All shifts");

      ["departmentFilter", "roleFilter", "shiftFilter"].forEach(function (id) {
        var el = byId(id);
        if (!el) return;
        el.addEventListener("change", function () {
          renderTable("employeesHead", "employeesBody", applyFilters(employeesRows));
          renderPayslipTable(applyFilters(payslipRows));
        });
      });
    }

    var employeesPanel = byId("employeesPanel");
    employeesPanel.hidden = employeesRows.length === 0;
    renderTable("employeesHead", "employeesBody", employeesRows);

    var payslipsPanel = byId("payslipsPanel");
    payslipsPanel.hidden = payslipRows.length === 0;
    renderPayslipTable(payslipRows);

    var notices = (dashboard.notices || []).slice();
    if (payload.warning) {
      notices.unshift(payload.warning);
    }

    var noticePanel = byId("noticePanel");
    noticePanel.hidden = notices.length === 0;
    byId("noticeList").innerHTML = notices.map(function (note) {
      return "<li>" + esc(note) + "</li>";
    }).join("");
  }

  async function initDashboard() {
    if (window.ForkAuth && typeof _session !== "undefined" && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }

    try {
      var response = await fetch("/api/dashboard/view", {
        cache: "no-store",
        credentials: "same-origin"
      });

      if (!response.ok) {
        throw new Error("Request failed with status " + response.status);
      }

      var payload = await response.json();
      renderDashboardPayload(payload);

      try {
        var profileResponse = await fetch("/api/profile", {
          cache: "no-store",
          credentials: "same-origin"
        });
        if (!profileResponse.ok) {
          throw new Error("Profile request failed with status " + profileResponse.status);
        }
        var profilePayload = await profileResponse.json();
        renderProfile(profilePayload);
      } catch (_profileError) {
        renderProfile(null);
      }
    } catch (error) {
      byId("viewSubtitle").textContent = "Unable to load role dashboard data.";
      byId("scopeBullets").innerHTML = "<li>Check API connectivity and Azure Key Vault access.</li>";
      byId("actionList").innerHTML = "<li>Retry in a few seconds.</li>";
      byId("chartGrid").innerHTML = "";
      byId("kpiGrid").innerHTML = '<article class="kpi-card"><p>Status</p><h2>Unavailable</h2><span class="pill down">Data load error</span></article>';
      renderProfile(null);
      byId("noticePanel").hidden = false;
      byId("noticeList").innerHTML = "<li>Dashboard API error: " + esc(String(error.message || error)) + "</li>";
    }
  }

  initDashboard();
})();
