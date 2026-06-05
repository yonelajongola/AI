(function () {
  "use strict";

  // ── Chart.js restaurant defaults ─────────────────────────────────────────
  (function applyChartDefaults() {
    if (!window.Chart) return;
    var C = window.Chart;
    C.defaults.color                        = '#8A8278';
    C.defaults.font.family                  = "'Sora', system-ui, sans-serif";
    C.defaults.font.size                    = 12;
    C.defaults.borderColor                  = 'rgba(201,169,110,0.12)';
    C.defaults.backgroundColor              = 'rgba(201,169,110,0.08)';
    try { C.defaults.plugins.legend.labels.boxWidth = 10; } catch (_) {}
    try { C.defaults.plugins.legend.labels.padding  = 14; } catch (_) {}
    try { C.defaults.plugins.tooltip.backgroundColor   = 'rgba(20,16,8,0.96)'; } catch (_) {}
    try { C.defaults.plugins.tooltip.borderColor       = 'rgba(201,169,110,0.28)'; } catch (_) {}
    try { C.defaults.plugins.tooltip.borderWidth       = 1; } catch (_) {}
    try { C.defaults.plugins.tooltip.titleColor        = '#E8C97A'; } catch (_) {}
    try { C.defaults.plugins.tooltip.bodyColor         = '#F2EDE4'; } catch (_) {}
    try { C.defaults.plugins.tooltip.padding           = 10; } catch (_) {}
    try { C.defaults.plugins.tooltip.cornerRadius      = 8; } catch (_) {}
  }());


  // ─── Utilities ────────────────────────────────────────────────────────────

  function byId(id) { return document.getElementById(id); }

  function seedFrom(str) {
    var s = String(str || "");
    var h = 0;
    for (var i = 0; i < s.length; i++) { h = (Math.imul(31, h) + s.charCodeAt(i)) | 0; }
    return Math.abs(h);
  }

  function seedRange(seed, min, max) { return min + (seed % (max - min + 1)); }

  function esc(str) { return String(str || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }

  function normalizeRows(payload) {
    var rows = (payload.dashboard || {}).employeeRows || [];
    return rows.map(function (r) {
      return {
        empId:      String(r.EmpID      || r.empId      || ""),
        name:       String(r.Name       || r.name       || ""),
        role:       String(r.Role       || r.role       || ""),
        department: String(r.Department || r.department || ""),
        shift:      String(r.Shift      || r.shift      || ""),
        email:      String(r.Email      || r.email      || ""),
        status:     String(r.Status     || r.status     || "Active"),
        isActive:   r.IsActive !== false && r.active !== false
      };
    });
  }

  // ─── Shared: KPI rendering ────────────────────────────────────────────────

  function renderKpis(kpis) {
    var grid = byId("kpiGrid");
    if (!grid) return;
    grid.innerHTML = kpis.map(function (k) {
      return [
        '<article class="kpi-card">',
        "<p>" + esc(k.label) + "</p>",
        "<h2>" + esc(k.value) + "</h2>",
        '<span class="pill ' + (k.tone || "neutral") + '">' + esc(k.meta || "") + "</span>",
        "</article>"
      ].join("");
    }).join("");
  }

  // ─── Shared: schedule row ─────────────────────────────────────────────────

  function schedDL(pairs) {
    return '<dl class="wp-schedule-dl">' +
      pairs.map(function (p) {
        return "<dt>" + esc(p[0]) + "</dt><dd>" + esc(String(p[1] || "\u2014")) + "</dd>";
      }).join("") + "</dl>";
  }

  // ─── Shared: simple table builder ─────────────────────────────────────────

  function buildTable(headers, rowsData) {
    var thead = "<thead><tr>" + headers.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead>";
    var tbody = "<tbody>" + (rowsData.length
      ? rowsData.map(function (r) {
          return "<tr>" + r.map(function (cell) { return "<td>" + cell + "</td>"; }).join("") + "</tr>";
        }).join("")
      : "<tr><td colspan='" + headers.length + "' style='text-align:center;opacity:.5;'>No data</td></tr>"
    ) + "</tbody>";
    return '<div class="staff-table-wrap"><table class="staff-table">' + thead + tbody + "</table></div>";
  }

  function pill(text, tone) {
    return '<span class="pill ' + (tone || "neutral") + '">' + esc(text) + "</span>";
  }

  // ─── Shared: Chart.js axis defaults ──────────────────────────────────────

  function axisDefaults() {
    return {
      y: { beginAtZero: true, ticks: { color: "rgba(201,169,110,0.7)" }, grid: { color: "rgba(201,169,110,0.08)" } },
      x: { ticks: { color: "rgba(201,169,110,0.7)" }, grid: { display: false } }
    };
  }

  // ─── Shared: Payslip (same pattern as waiter-dashboard.js) ───────────────

  function payslipChip(label, value) {
    return '<div class="payslip-highlight-item"><span>' + esc(label) + "</span><strong>" + esc(value || "\u2014") + "</strong></div>";
  }

  function payslipFigure(label, value, tone) {
    return '<div class="waiter-payslip-figure ' + (tone || "") + '">' +
      '<span class="waiter-payslip-figure-label">' + esc(label) + "</span>" +
      '<strong class="waiter-payslip-figure-value">' + esc(value || "\u2014") + "</strong></div>";
  }

  async function renderPayslip(employee, addLog) {
    var panel = byId("payslipPanel");
    var container = byId("payslipSummaryContent");
    if (!panel || !container) return;
    panel.hidden = false;

    if (!employee || !employee.empId) {
      container.innerHTML = '<p class="meta" style="color:rgba(217,95,95,0.8)">Employee record not matched. Payslip unavailable.</p>';
      return;
    }
    var empId = employee.empId;
    try {
      var codeRes = await fetch("/api/payslip/auth-code?empId=" + encodeURIComponent(empId), { cache: "no-store", credentials: "same-origin" });
      if (!codeRes.ok) {
        var codeErr = await codeRes.json().catch(function () { return {}; });
        container.innerHTML = '<p class="meta" style="color:rgba(217,95,95,0.8)">' + esc(codeErr.error || "Auth code unavailable.") + "</p>";
        return;
      }
      var authCode = (await codeRes.json()).authCode;

      var slipRes = await fetch(
        "/api/payslip/view-data?empId=" + encodeURIComponent(empId) + "&authCode=" + encodeURIComponent(authCode),
        { cache: "no-store", credentials: "same-origin" }
      );
      if (!slipRes.ok) {
        var slipErr = await slipRes.json().catch(function () { return {}; });
        container.innerHTML = '<p class="meta" style="color:rgba(217,95,95,0.8)">' + esc(slipErr.error || "Payslip unavailable.") + "</p>";
        return;
      }
      var p = (await slipRes.json()).payslip;

      container.innerHTML = [
        '<div class="waiter-payslip-summary">',
          '<div class="payslip-highlight-band waiter-payslip-band">',
            payslipChip("Period",   p.monthLabel),
            payslipChip("Employee", p.employee.name),
            payslipChip("EmpID",    p.employee.empId),
            payslipChip("Dept",     p.employee.department),
            payslipChip("Shift",    p.employee.shift),
          "</div>",
          '<div class="waiter-payslip-figures">',
            payslipFigure("Gross Salary", p.earnings.grossSalary, ""),
            payslipFigure("Deductions",   p.deductions.totalDeductions, "bad"),
            payslipFigure("Net Pay",      p.netPay, "good"),
          "</div>",
          '<div class="waiter-payslip-actions">',
            '<a class="btn btn-primary" href="payslip-view.html?empId=' + encodeURIComponent(empId) + '">Open Full Payslip</a>',
            '<button class="btn btn-ghost" id="copyPayslipAuthBtn" type="button">Copy Auth Code</button>',
          "</div>",
        "</div>"
      ].join("");

      var copyBtn = byId("copyPayslipAuthBtn");
      if (copyBtn) {
        copyBtn.addEventListener("click", function () {
          navigator.clipboard.writeText(authCode).then(function () {
            copyBtn.textContent = "Copied!";
            setTimeout(function () { copyBtn.textContent = "Copy Auth Code"; }, 2000);
          }).catch(function () { copyBtn.textContent = "Copy failed"; });
          addLog("Copied payslip auth code for " + p.monthLabel + ".");
        });
      }
      addLog("Loaded payslip summary for " + p.monthLabel + ".");
    } catch (err) {
      container.innerHTML = '<p class="meta" style="color:rgba(217,95,95,0.8)">Payslip error: ' + esc(String(err.message || err)) + "</p>";
    }
  }

  // ─── Shared: action log ───────────────────────────────────────────────────

  function logKey() {
    var u = typeof _session !== "undefined" && _session ? (_session.username || _session.name || "worker") : "worker";
    return "foodiebar_worker_profile_action_log_" + u;
  }
  function readLog() { try { return JSON.parse(window.localStorage.getItem(logKey()) || "[]"); } catch (e) { return []; } }
  function writeLog(entries) { window.localStorage.setItem(logKey(), JSON.stringify(entries.slice(-50))); }
  function renderLog(entries) {
    var el = byId("workerProfileActionLog");
    if (!el) return;
    el.innerHTML = entries.length
      ? entries.slice().reverse().map(function (e) { return "<li><strong>" + esc(e.time) + "</strong> &mdash; " + esc(e.action) + "</li>"; }).join("")
      : "<li>No actions recorded yet.</li>";
  }
  function addLog(action) {
    var entries = readLog();
    entries.push({ time: new Date().toLocaleTimeString(), action: action });
    writeLog(entries);
    renderLog(entries);
  }

  function setRoleAIStatus(text, tone) {
    var el = byId("roleAiStatus");
    if (!el) return;
    el.textContent = text;
    el.className = "role-ai-statuspill" + (tone ? " " + tone : "");
  }

  function setRoleAIResponse(text, tone) {
    var el = byId("roleAiResponse");
    if (!el) return;
    el.textContent = text;
    el.className = "role-ai-response" + (tone ? " " + tone : "");
  }

  function getRoleAITeamSize(profile) {
    if (profile === "Cashier") return FOH_TEAM.length;
    if (profile === "Cook" || profile === "Grill Operator" || profile === "Fryer Operator") return KITCHEN_TEAM.length;
    if (profile === "Driver") return LOGISTICS_TEAM.length;
    return 0;
  }

  function buildRoleAIMetrics(kpis) {
    return (kpis || []).reduce(function (acc, item) {
      var key = String(item.label || "metric").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
      acc[key] = item.value;
      return acc;
    }, {});
  }

  function getRoleAIGuide(profile) {
    var common = [
      "Summarize the strongest performance signal on this dashboard.",
      "Flag the next risk before it affects service.",
      "Recommend one action that fits this role's authority.",
      "Keep guidance limited to the signed-in user's role scope."
    ];
    var roleSpecific = {
      Cashier: [
        "Watch queue pressure, payment accuracy, and handoff delays.",
        "Suggest checkout recovery actions when volume rises."
      ],
      Cleaner: [
        "Watch missed rounds, hygiene risk, and incident follow-up.",
        "Prioritize the next area that protects guest safety."
      ],
      Cook: [
        "Watch prep readiness, ticket pressure, and station balance.",
        "Suggest the next kitchen action to reduce delays."
      ],
      Driver: [
        "Watch delivery timing, route pressure, and handoff risk.",
        "Suggest the next recovery action for delayed orders."
      ],
      "Fryer Operator": [
        "Watch fryer queue pressure, batch timing, and waste risk.",
        "Suggest the next station action to protect speed and quality."
      ],
      "Grill Operator": [
        "Watch grill workload, protein prep, and bottlenecks.",
        "Suggest the next station action before tickets stack up."
      ],
      "HR/Admin": [
        "Watch staffing records, payroll governance, and compliance risk.",
        "Suggest the next people-ops action for follow-up."
      ],
      "IT Support": [
        "Watch uptime, login alerts, access issues, and incidents.",
        "Suggest the next support action to protect operations."
      ],
      Marketing: [
        "Watch campaign momentum, sales lift, and customer response.",
        "Suggest the next offer or channel action."
      ],
      "Stock Controller": [
        "Watch stock risk, reorder timing, waste, and margin pressure.",
        "Suggest the next inventory action to prevent disruption."
      ],
      Supervisor: [
        "Watch coverage gaps, workload pressure, and escalations.",
        "Suggest the next shift-control action."
      ],
      Waiter: [
        "Watch table flow, guest experience, and service recovery moments.",
        "Suggest the next action to protect the guest experience."
      ]
    };

    return (roleSpecific[profile] || []).concat(common).slice(0, 5);
  }

  async function hydrateRoleAI(sessionProfile, employee, kpis, addLog) {
    var button = byId("roleAiGenerateBtn");
    var guide = byId("roleAiGuide");
    var caption = byId("roleAiCaption");
    if (!button || !guide) return;

    try {
      var responses = await Promise.all([
        fetch("/api/ai/status", { cache: "no-store", credentials: "same-origin" }),
        fetch("/api/ai/health", { cache: "no-store", credentials: "same-origin" })
      ]);
      var statusPayload = await responses[0].json();
      var healthPayload = await responses[1].json();
      var allowed = Boolean(statusPayload.allowed);
      var connected = Boolean(healthPayload.connected);
      var guideItems = getRoleAIGuide(statusPayload.roleProfile || sessionProfile);

      guide.innerHTML = guideItems.map(function (item) { return "<li>" + esc(item) + "</li>"; }).join("");

      if (!allowed) {
        setRoleAIStatus("Restricted", "off");
        setRoleAIResponse("This AI workspace is not enabled for the signed-in role.", "error");
        if (caption) caption.textContent = "Role-based AI is controlled by backend RBAC.";
        button.disabled = true;
        return;
      }

      if (!connected) {
        setRoleAIStatus("Not Configured", "warn");
        setRoleAIResponse("AI assistant is not configured on the server. Contact an administrator to enable role insights.", "pending");
        if (caption) caption.textContent = "AI assistant setup is required before role insights can be generated.";
        button.disabled = true;
        return;
      }

      setRoleAIStatus("Connected", "live");
      setRoleAIResponse("AI assistant is connected. Generate a role insight from your current dashboard metrics.", "");
      if (caption) caption.textContent = "Your role prompt is built from current shift, team size, and dashboard KPIs.";
      button.disabled = false;

      button.onclick = async function () {
        button.disabled = true;
        button.textContent = "Generating...";
        setRoleAIResponse("Generating role-aware AI insight...", "pending");

        try {
          var response = await fetch("/api/ai/role-insight", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              role: sessionProfile,
              shift: employee && employee.shift ? employee.shift : "Unknown",
              teamSize: getRoleAITeamSize(sessionProfile),
              kpis: buildRoleAIMetrics(kpis)
            })
          });
          var payload = await response.json().catch(function () { return {}; });
          if (!response.ok) throw new Error(payload.error || payload.detail || "AI request failed.");

          setRoleAIResponse(String(payload.insight || payload.content || "No AI response returned."), "");
          addLog("Generated AI insight for " + sessionProfile + ".");
        } catch (error) {
          setRoleAIResponse(String(error.message || error), "error");
        } finally {
          button.disabled = false;
          button.textContent = "Generate AI Response";
        }
      };
    } catch (error) {
      setRoleAIStatus("Unavailable", "off");
      setRoleAIResponse("AI status could not be loaded: " + String(error.message || error), "error");
      guide.innerHTML = "<li>AI status is unavailable. Check server connectivity or contact an administrator.</li>";
      button.disabled = true;
    }
  }

  // ─── Seeded team data ─────────────────────────────────────────────────────

  var FOH_TEAM = [
    { name: "Mia Sena",     role: "Waiter",   shift: "Day"     },
    { name: "Lena Dube",    role: "Cashier",  shift: "Day"     },
    { name: "Pabi Nkosi",   role: "Waiter",   shift: "Evening" },
    { name: "Thabo Khumalo",role: "Cashier",  shift: "Evening" }
  ];
  var KITCHEN_TEAM = [
    { name: "Sami Noor",    role: "Cook",           shift: "Evening" },
    { name: "Bora Kendi",   role: "Grill Operator", shift: "Evening" },
    { name: "Niko Tale",    role: "Fryer Operator", shift: "Night"   },
    { name: "Lebu Dlamini", role: "Cook",           shift: "Day"     }
  ];
  var LOGISTICS_TEAM = [
    { name: "Tomi Abe",   role: "Driver", shift: "Night" },
    { name: "Rami Nelo",  role: "Driver", shift: "Day"   },
    { name: "Kemi Peters",role: "Driver", shift: "Evening" }
  ];
  var STATUS_POOL = ["Active", "Active", "Active", "On Break", "Late"];

  function teamRows(members, myEmail, seed) {
    return members.map(function (m, i) {
      var isMe   = myEmail && m.email && m.email.toLowerCase() === myEmail.toLowerCase();
      var status = STATUS_POOL[seedFrom(m.name + i + seed) % 5];
      var tone   = status === "Active" ? "up" : (status === "Late" ? "down" : "neutral");
      return [
        esc(m.name) + (isMe ? " <em>(you)</em>" : ""),
        esc(m.role),
        esc(m.shift),
        pill(status, tone)
      ];
    });
  }

  // ─── SA delivery data ─────────────────────────────────────────────────────

  var DELIVERY_POOL = [
    { customer: "A. Mokoena", area: "Sandton CBD",        route: "A" },
    { customer: "N. Dlamini", area: "Rosebank",            route: "A" },
    { customer: "T. Khumalo", area: "Melville",            route: "B" },
    { customer: "P. Nkosi",   area: "Soweto, Diepkloof",   route: "B" },
    { customer: "S. Moyo",    area: "Northcliff",          route: "C" },
    { customer: "L. Mthembu", area: "Randburg",            route: "C" },
    { customer: "B. Peters",  area: "Midrand",             route: "A" },
    { customer: "K. Sithole", area: "Alexandra Township",  route: "B" }
  ];

  var DELIVERY_STATUSES = ["Active", "Completed", "Active", "Pending", "Completed", "Active", "Pending", "Completed"];

  function seededDeliveries(seed, count) {
    var results = [];
    for (var i = 0; i < count; i++) {
      var idx    = (seed + i * 7) % DELIVERY_POOL.length;
      var entry  = DELIVERY_POOL[idx];
      var status = DELIVERY_STATUSES[(seed + i) % DELIVERY_STATUSES.length];
      var eta    = status === "Completed" ? "Done" : (15 + seedRange(seedFrom(seed + i), 0, 20)) + "m";
      results.push({ customer: entry.customer, area: entry.area, route: entry.route, status: status, eta: eta });
    }
    return results;
  }

  // ─── Hourly demand chart (shared by Grill & Fryer) ───────────────────────

  function hourlyDemandData(seed, label) {
    var now   = new Date();
    var start = Math.max(6, now.getHours() - 7);
    var labels = [], data = [];
    for (var h = 0; h < 8; h++) {
      var hour = start + h;
      labels.push(hour + ":00");
      var base   = seedRange(seedFrom(seed + h), 4, 9);
      var isPeak = (hour >= 11 && hour <= 13) || (hour >= 17 && hour <= 19);
      data.push(isPeak ? base + seedRange(seedFrom(seed + h + 99), 3, 7) : base);
    }
    return { labels: labels, datasets: [{ label: label, data: data, borderColor: "#C9A96E", backgroundColor: "rgba(201,169,110,0.12)", borderWidth: 2.5, pointBackgroundColor: "#C9A96E", pointRadius: 4, tension: 0.4, fill: true }] };
  }

  function lineChartOpts() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { mode: "index", intersect: false } },
      scales: axisDefaults()
    };
  }

  // ─══════════════════════════════════════════════════════════════════════════
  //  PROFILE DEFINITIONS
  // ═══════════════════════════════════════════════════════════════════════════

  var PROFS = {

    // ── CASHIER ──────────────────────────────────────────────────────────────
    "Cashier": {
      eyebrow:    "Personal Work Dashboard",
      title:      "CASHIER WORK DASHBOARD",
      subtitle:   "Track your shift, transactions and payslip.",
      badge:      "Cashier \u2014 Front of House",
      hasPayslip: true,

      makeKpis: function (emp, seed) {
        var txn  = 30 + seedRange(seed, 0, 20);
        var mins = 1  + seedRange(seedFrom(seed + 1), 0, 2);
        var secs = String(seedRange(seedFrom(seed + 2), 5, 55)).padStart(2, "0");
        var float = "R" + seedRange(seedFrom(seed + 3), 5, 80);
        var floatTone = seed % 4 === 0 ? "down" : "neutral";
        return [
          { label: "My Shift",         value: emp ? emp.shift : "Day", meta: "Current schedule", tone: "neutral" },
          { label: "Transactions",      value: String(txn), meta: txn >= 40 ? "Above target" : "On track", tone: txn >= 40 ? "up" : "neutral" },
          { label: "Avg Checkout",      value: mins + "m " + secs + "s", meta: "Under 3m target", tone: "up" },
          { label: "Float Variance",    value: float, meta: seed % 4 === 0 ? "Reconcile before close" : "Balanced", tone: floatTone }
        ];
      },

      buildContent: function (emp, seed) {
        var today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
        var shiftCounts = { Day: 5 + seedRange(seed, 0, 3), Evening: 4 + seedRange(seedFrom(seed+1), 0, 4), Night: 2 + seedRange(seedFrom(seed+2), 0, 2) };
        var activeTeam  = FOH_TEAM.filter(function (m) { return m.shift === (emp ? emp.shift : "Day"); });
        return [
          '<section class="panel">',
            '<div class="panel-head"><h3>My Shift Schedule</h3><p>Your personal shift record</p></div>',
            schedDL([["Name", emp ? emp.name : ""], ["Role", "Cashier"], ["Department", emp ? emp.department : "Front of House"], ["Shift", emp ? emp.shift : "Day"], ["Today", today]]),
          "</section>",
          '<section class="grid-two">',
            '<article class="panel">',
              '<div class="panel-head"><h3>Team Size per Shift</h3><p>Front of House headcount by shift</p></div>',
              '<canvas id="chart1" height="140"></canvas>',
              '<p class="meta wp-chart-note" data-shifts=\'' + JSON.stringify(shiftCounts) + '\'></p>',
            "</article>",
            '<article class="panel">',
              '<div class="panel-head"><h3>Active Shift Team</h3><p>Your colleagues right now</p></div>',
              buildTable(["Name", "Role", "Shift", "Status"], teamRows(activeTeam.length ? activeTeam : FOH_TEAM.slice(0, 2), (emp && emp.email) || "", seed)),
            "</article>",
          "</section>"
        ].join("");
      },

      renderCharts: function (seed) {
        var note  = document.querySelector(".wp-chart-note");
        var raw   = note && note.dataset.shifts ? JSON.parse(note.dataset.shifts) : { Day: 5, Evening: 4, Night: 2 };
        var ctx   = byId("chart1"); if (!ctx) return;
        var keys  = Object.keys(raw);
        new Chart(ctx, {
          type: "bar",
          data: { labels: keys, datasets: [{ label: "Staff", data: keys.map(function (k) { return raw[k]; }), backgroundColor: ["#C9A96Edd", "#3DBF82dd", "#D4913Add"], borderRadius: 4, borderWidth: 0 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { mode: "index", intersect: false } }, scales: axisDefaults() }
        });
      }
    },

    // ── COOK ─────────────────────────────────────────────────────────────────
    "Cook": {
      eyebrow:    "Production Dashboard",
      title:      "COOK PRODUCTION DASHBOARD",
      subtitle:   "Kitchen workflow, staffing and your payslip.",
      badge:      "Cook \u2014 Kitchen",
      hasPayslip: true,

      makeKpis: function (emp, seed) {
        var tickets = 12 + seedRange(seed, 0, 8);
        var station = "Station " + (1 + seedRange(seedFrom(seed+1), 0, 2));
        return [
          { label: "Active Tickets",    value: String(tickets), meta: tickets > 16 ? "High load" : "Managing well", tone: tickets > 16 ? "down" : "up" },
          { label: "My Station",         value: station, meta: "Kitchen assignment", tone: "neutral" },
          { label: "Kitchen Staff",      value: String(KITCHEN_TEAM.length), meta: "On roster", tone: "neutral" },
          { label: "My Shift",           value: emp ? emp.shift : "Evening", meta: "Current schedule", tone: "neutral" }
        ];
      },

      buildContent: function (emp, seed) {
        var shiftCounts = {};
        KITCHEN_TEAM.forEach(function (m) { shiftCounts[m.shift] = (shiftCounts[m.shift] || 0) + 1; });
        var roleCount   = { Cook: 2, "Grill Operator": 1, "Fryer Operator": 1 };
        return [
          '<section class="grid-two">',
            '<article class="panel">',
              '<div class="panel-head"><h3>Kitchen Staff per Shift</h3><p>Headcount by shift period</p></div>',
              '<canvas id="chart1" height="140"></canvas>',
              '<span hidden id="chart1data" data-val=\'' + JSON.stringify(shiftCounts) + '\'></span>',
            "</article>",
            '<article class="panel">',
              '<div class="panel-head"><h3>Workload Distribution</h3><p>Roles in the kitchen team</p></div>',
              '<canvas id="chart2" height="140"></canvas>',
            "</article>",
          "</section>",
          '<section class="panel">',
            '<div class="panel-head"><h3>Kitchen Shift Schedule</h3><p>Full kitchen team on roster</p></div>',
            buildTable(["Name", "Role", "Shift", "Status"], teamRows(KITCHEN_TEAM, (emp && emp.email) || "", seed)),
          "</section>"
        ].join("");
      },

      renderCharts: function (seed) {
        var raw   = JSON.parse((byId("chart1data") || {}).dataset && byId("chart1data").dataset.val || "{}");
        var ctx1  = byId("chart1"); var ctx2 = byId("chart2");
        if (ctx1) {
          var keys = Object.keys(raw).length ? Object.keys(raw) : ["Day", "Evening", "Night"];
          new Chart(ctx1, {
            type: "bar",
            data: { labels: keys, datasets: [{ label: "Staff", data: keys.map(function (k) { return raw[k] || 0; }), backgroundColor: ["#C9A96Edd", "#3DBF82dd", "#D4913Add"], borderRadius: 4, borderWidth: 0 }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { mode: "index", intersect: false } }, scales: axisDefaults() }
          });
        }
        if (ctx2) {
          new Chart(ctx2, {
            type: "doughnut",
            data: { labels: ["Cook", "Grill Operator", "Fryer Operator"], datasets: [{ data: [2, 1, 1], backgroundColor: ["#C9A96E", "#7FC8A9", "#D4913A"], borderWidth: 0 }] },
            borderRadius: 6,
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom", labels: { color: "rgba(201,169,110,0.9)", font: { size: 11 } } } } }
          });
        }
      }
    },

    // ── GRILL OPERATOR ────────────────────────────────────────────────────────
    "Grill Operator": {
      eyebrow:    "Specialized Production Dashboard",
      title:      "GRILL OPERATOR DASHBOARD",
      subtitle:   "Grill workload, peak hours and your payslip.",
      badge:      "Grill Operator \u2014 Kitchen",
      hasPayslip: true,

      makeKpis: function (emp, seed) {
        var items = 40 + seedRange(seed, 0, 30);
        var load  = 50 + seedRange(seedFrom(seed+1), 0, 30);
        var staff = 2  + seedFrom(seed+2) % 2;
        return [
          { label: "Grill Items Today",  value: String(items), meta: "Total output", tone: items >= 60 ? "down" : "up" },
          { label: "Peak Load",           value: load + "%", meta: load >= 70 ? "High demand" : "Manageable", tone: load >= 70 ? "down" : "neutral" },
          { label: "Station Staff",       value: String(staff), meta: "Currently assigned", tone: staff < 2 ? "down" : "up" },
          { label: "My Shift",            value: emp ? emp.shift : "Evening", meta: "Current schedule", tone: "neutral" }
        ];
      },

      buildContent: function (emp, seed) {
        var hour       = new Date().getHours();
        var isPeak     = (hour >= 11 && hour <= 13) || (hour >= 17 && hour <= 19);
        var peakLabel  = isPeak ? "Peak Hours Active" : "Off-Peak Period";
        var peakTone   = isPeak ? "down" : "up";
        var kitchenOn  = KITCHEN_TEAM.filter(function (m) { return m.shift === (emp ? emp.shift : "Evening") || m.shift === "Day"; });
        return [
          '<section class="grid-two">',
            '<article class="panel">',
              '<div class="panel-head"><h3>Grill Workload Tracking</h3><p>Items processed per hour today</p></div>',
              '<canvas id="chart1" height="140"></canvas>',
            "</article>",
            '<article class="panel">',
              '<div class="panel-head"><h3>Peak Hour Indicator</h3><p>Current demand period status</p></div>',
              '<div class="wp-peak-panel">',
                '<div class="wp-peak-badge ' + (isPeak ? "peak" : "offpeak") + '">' + peakLabel + "</div>",
                '<p class="wp-peak-desc">' + (isPeak ? "Lunch (11\u201313:00) or Dinner (17\u201319:00) rush active. Expect high ticket volume." : "Current hour (' + hour + ':00) is outside peak windows. Maintain readiness for surge.") + '</p>',
                '<ul class="wp-peak-list">',
                  '<li><span class="pill ' + (isPeak ? "down" : "neutral") + '">11:00\u201313:00</span> Lunch peak</li>',
                  '<li><span class="pill ' + ((hour >= 17 && hour <= 19) ? "down" : "neutral") + '">17:00\u201319:00</span> Dinner peak</li>',
                "</ul>",
              "</div>",
            "</article>",
          "</section>",
          '<section class="panel">',
            '<div class="panel-head"><h3>Kitchen Staff Allocation</h3><p>Current shift team</p></div>',
            buildTable(["Name", "Role", "Shift", "Status"], teamRows(kitchenOn.length ? kitchenOn : KITCHEN_TEAM, (emp && emp.email) || "", seed)),
          "</section>"
        ].join("");
      },

      renderCharts: function (seed) {
        var ctx = byId("chart1"); if (!ctx) return;
        new Chart(ctx, { type: "line", data: hourlyDemandData(seed, "Grill Items"), options: lineChartOpts() });
      }
    },

    // ── FRYER OPERATOR ────────────────────────────────────────────────────────
    "Fryer Operator": {
      eyebrow:    "Specialized Production Dashboard",
      title:      "FRYER OPERATOR DASHBOARD",
      subtitle:   "Fryer demand, order flow and your payslip.",
      badge:      "Fryer Operator \u2014 Kitchen",
      hasPayslip: true,

      makeKpis: function (emp, seed) {
        var orders = 35 + seedRange(seed, 0, 25);
        var demandLevels = ["Low", "Medium", "Medium", "High"];
        var demand = demandLevels[seedFrom(seed+1) % 4];
        var solo   = seedFrom(seed+2) % 5 === 0;
        return [
          { label: "Fryer Orders Today", value: String(orders), meta: "Total processed", tone: orders >= 50 ? "down" : "up" },
          { label: "Demand Level",        value: demand, meta: "Current period", tone: demand === "High" ? "down" : (demand === "Low" ? "up" : "neutral") },
          { label: "Station Coverage",    value: solo ? "Solo" : "Covered", meta: solo ? "Requires support" : "Fully staffed", tone: solo ? "down" : "up" },
          { label: "My Shift",            value: emp ? emp.shift : "Night", meta: "Current schedule", tone: "neutral" }
        ];
      },

      buildContent: function (emp, seed) {
        var periods = [
          { label: "Morning (06\u201311:00)", demand: seedRange(seedFrom(seed),    0, 3) },
          { label: "Lunch (11\u201313:00)",   demand: seedRange(seedFrom(seed+10), 2, 4) },
          { label: "Afternoon (13\u201317:00)", demand: seedRange(seedFrom(seed+20), 1, 3) },
          { label: "Dinner (17\u201319:00)",  demand: seedRange(seedFrom(seed+30), 3, 4) },
          { label: "Evening (19\u201322:00)", demand: seedRange(seedFrom(seed+40), 0, 2) }
        ];
        var demandNames = ["Low", "Medium", "High", "Very High", "Peak"];
        var demandTones = ["up",  "neutral", "neutral", "down", "down"];
        var ktRows = KITCHEN_TEAM.map(function (m, i) {
          var status = ["Active", "Active", "Active", "On Break"][seedFrom(m.name + seed) % 4];
          return [esc(m.name), esc(m.role), esc(m.shift), pill(status, status === "Active" ? "up" : "neutral")];
        });
        return [
          '<section class="grid-two">',
            '<article class="panel">',
              '<div class="panel-head"><h3>Fryer Workload</h3><p>Orders per hour today</p></div>',
              '<canvas id="chart1" height="140"></canvas>',
            "</article>",
            '<article class="panel">',
              '<div class="panel-head"><h3>Order Demand</h3><p>Activity level by time period</p></div>',
              '<ul class="wp-demand-list">',
              periods.map(function (p) {
                var d = Math.min(p.demand, 4);
                return "<li><span>" + esc(p.label) + "</span>" + pill(demandNames[d], demandTones[d]) + "</li>";
              }).join(""),
              "</ul>",
            "</article>",
          "</section>",
          '<section class="panel">',
            '<div class="panel-head"><h3>Shift Coverage</h3><p>Kitchen team on roster</p></div>',
            buildTable(["Name", "Role", "Shift", "Status"], ktRows),
          "</section>"
        ].join("");
      },

      renderCharts: function (seed) {
        var ctx = byId("chart1"); if (!ctx) return;
        new Chart(ctx, { type: "line", data: hourlyDemandData(seed, "Fryer Orders"), options: lineChartOpts() });
      }
    },

    // ── DRIVER ───────────────────────────────────────────────────────────────
    "Driver": {
      eyebrow:    "Logistics Dashboard",
      title:      "DELIVERY DRIVER DASHBOARD",
      subtitle:   "Track deliveries, routes and your shift schedule.",
      badge:      "Driver \u2014 Logistics",
      hasPayslip: false,

      makeKpis: function (emp, seed) {
        var assigned  = 5  + seedRange(seed, 0, 8);
        var completed = 2  + seedRange(seedFrom(seed+1), 0, 4);
        var otRate    = 80 + seedRange(seedFrom(seed+2), 0, 18);
        return [
          { label: "Assigned Deliveries", value: String(assigned),   meta: "Today",         tone: "neutral" },
          { label: "Completed",            value: String(completed),  meta: completed >= assigned / 2 ? "On track" : "Behind", tone: completed >= assigned / 2 ? "up" : "down" },
          { label: "On-Time Rate",         value: otRate + "%",       meta: otRate >= 90 ? "Excellent" : "Review routing", tone: otRate >= 90 ? "up" : "neutral" },
          { label: "My Shift",             value: emp ? emp.shift : "Night", meta: "Current schedule", tone: "neutral" }
        ];
      },

      buildContent: function (emp, seed) {
        var count     = 5 + seedRange(seed, 0, 3);
        var deliveries = seededDeliveries(seed, count);
        var completed = deliveries.filter(function (d) { return d.status === "Completed"; }).length;
        var active    = deliveries.filter(function (d) { return d.status === "Active"; }).length;
        var pending   = deliveries.filter(function (d) { return d.status === "Pending"; }).length;
        var dRows     = deliveries.map(function (d) {
          var statusTone = d.status === "Completed" ? "up" : (d.status === "Active" ? "neutral" : "down");
          return [esc(d.customer), esc(d.area), esc("Route " + d.route), pill(d.status, statusTone), esc(d.eta)];
        });
        var today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
        return [
          '<section class="panel">',
            '<div class="panel-head"><h3>Deliveries Assigned</h3><p>Today\u2019s delivery manifest</p></div>',
            buildTable(["Customer", "Area", "Route", "Status", "ETA"], dRows),
          "</section>",
          '<section class="grid-two">',
            '<article class="panel">',
              '<div class="panel-head"><h3>Delivery Status</h3><p>Breakdown by state</p></div>',
              '<canvas id="chart1" height="140"></canvas>',
              '<span hidden id="deliveryStats" data-completed="' + completed + '" data-active="' + active + '" data-pending="' + pending + '"></span>',
            "</article>",
            '<article class="panel">',
              '<div class="panel-head"><h3>My Shift Schedule</h3><p>Your personal shift record</p></div>',
              schedDL([["Name", emp ? emp.name : ""], ["Role", "Driver"], ["Department", emp ? emp.department : "Logistics"], ["Shift", emp ? emp.shift : "Night"], ["Today", today]]),
            "</article>",
          "</section>"
        ].join("");
      },

      renderCharts: function () {
        var ctx = byId("chart1"); if (!ctx) return;
        var stats = byId("deliveryStats");
        var c = stats ? Number(stats.dataset.completed) : 2;
        var a = stats ? Number(stats.dataset.active)    : 2;
        var p = stats ? Number(stats.dataset.pending)   : 1;
        new Chart(ctx, {
          type: "doughnut",
          data: { labels: ["Completed", "Active", "Pending"], datasets: [{ data: [c, a, p], backgroundColor: ["#7FC8A9", "#D4913A", "#C9A96E"], borderWidth: 0 }] },
          borderRadius: 6,
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom", labels: { color: "rgba(201,169,110,0.9)", font: { size: 11 } } } } }
        });
      }
    }

  }; // end PROFS

  // ─══════════════════════════════════════════════════════════════════════════
  //  INIT
  // ═══════════════════════════════════════════════════════════════════════════

  var HANDLED_PROFILES = ["Cashier", "Cook", "Grill Operator", "Fryer Operator", "Driver"];

  async function initWorkerProfileDashboard() {
    if (window.ForkAuth && typeof _session !== "undefined" && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }

    var sessionProfile = typeof _session !== "undefined" && _session ? String(_session.workerProfile || "").trim() : "";

    // Guard: redirect unhandled profiles
    if (!sessionProfile || HANDLED_PROFILES.indexOf(sessionProfile) === -1) {
      window.location.replace("worker.html");
      return;
    }

    var conf  = PROFS[sessionProfile];
    var email = (typeof _session !== "undefined" && _session && (_session.username || _session.name)) || "";

    // Set header
    if (byId("viewEyebrow")) byId("viewEyebrow").textContent = conf.eyebrow;
    if (byId("viewTitle"))   byId("viewTitle").textContent   = conf.title;
    if (byId("viewSubtitle")) byId("viewSubtitle").textContent = conf.subtitle;
    if (byId("mainEmailText")) byId("mainEmailText").textContent = "Session: " + email;
    if (byId("roleBadge"))   byId("roleBadge").textContent   = conf.badge;

    var employee = null;
    var seed = seedFrom(email);

    try {
      var res = await fetch("/api/dashboard/view", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      var payload = await res.json();
      var rows    = normalizeRows(payload);
      employee    = rows[0] || null;
    } catch (err) {
      if (byId("viewSubtitle")) byId("viewSubtitle").textContent = "Unable to load profile data.";
    }

    // KPIs
    var kpis = conf.makeKpis(employee, seed);
    renderKpis(kpis);

    // Profile-specific sections
    var sectionsEl = byId("profileSections");
    if (sectionsEl) {
      sectionsEl.innerHTML = conf.buildContent(employee, seed);
      conf.renderCharts(seed);
    }

    hydrateRoleAI(sessionProfile, employee, kpis, addLog);

    // Payslip
    if (conf.hasPayslip) {
      renderPayslip(employee, addLog);
    }

    // Log
    renderLog(readLog());
    addLog(sessionProfile + " dashboard loaded.");
  }

  initWorkerProfileDashboard();
})();
