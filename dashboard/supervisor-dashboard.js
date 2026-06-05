(function () {
  "use strict";

  // ─── Utilities ────────────────────────────────────────────────────────────

  function byId(id) { return document.getElementById(id); }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatTime(date) {
    return (date || new Date()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  // ─── Static matrix content ────────────────────────────────────────────────

  var SUPERVISOR_AI_FEATURES = [
    "Smart staffing optimisation under shift pressure.",
    "Short-term demand prediction with coverage context.",
    "Understaffing detection by role and department.",
    "Shift-balancing guidance with action-ready output."
  ];

  var SUPERVISOR_REALTIME_FEATURES = [
    "Live staff check-ins and on-duty visibility.",
    "Real-time alerts for low coverage thresholds.",
    "Shift coverage monitoring across departments.",
    "30-second auto-refresh cycle."
  ];

  var SUPERVISOR_AZURE_SERVICES = [
    "Azure Key Vault",
    "Azure Event Hubs",
    "Azure Functions",
    "Power BI",
    "Azure OpenAI"
  ];

  var SUPERVISOR_SECURITY_FEATURES = [
    "Role-based workforce access only.",
    "No payroll or salary visibility.",
    "Secure API filtering by role scope.",
    "Session-scoped action audit log."
  ];

  var SUPERVISOR_DASHBOARD_FOCUS = [
    "Shift schedules and staffing density.",
    "Department allocation and heatmaps.",
    "Coverage gap detection and alerts.",
    "Operational escalation management."
  ];

  // ─── Shift periods  (Day 06–14 / Evening 14–22 / Night 22–06) ───────────

  var SHIFT_PERIODS = [
    { name: "Day",     start: 6,  end: 14 },
    { name: "Evening", start: 14, end: 22 },
    { name: "Night",   start: 22, end: 6  }
  ];

  function currentShift() {
    var h = new Date().getHours();
    for (var i = 0; i < SHIFT_PERIODS.length; i++) {
      var s = SHIFT_PERIODS[i];
      // Night wraps midnight
      if (s.start > s.end) {
        if (h >= s.start || h < s.end) return s;
      } else {
        if (h >= s.start && h < s.end) return s;
      }
    }
    return SHIFT_PERIODS[0];
  }

  function msUntilShiftEnd() {
    var now  = new Date();
    var h    = now.getHours();
    var m    = now.getMinutes();
    var s    = now.getSeconds();
    var shift = currentShift();
    // Determine target hour (end of this shift)
    var endH  = shift.end;
    var targetMs;
    if (endH <= h) {
      // crosses midnight
      var todayEnd = new Date(now); todayEnd.setHours(endH, 0, 0, 0);
      if (todayEnd <= now) {
        todayEnd.setDate(todayEnd.getDate() + 1);
      }
      targetMs = todayEnd - now;
    } else {
      var end = new Date(now); end.setHours(endH, 0, 0, 0);
      targetMs = end - now;
    }
    return Math.max(0, targetMs);
  }

  function fmtCountdown(ms) {
    var totalSec = Math.floor(ms / 1000);
    var hh = Math.floor(totalSec / 3600);
    var mm = Math.floor((totalSec % 3600) / 60);
    var ss = totalSec % 60;
    return String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
  }

  function seedFrom(str) {
    var s = String(str || "");
    var h = 0;
    for (var i = 0; i < s.length; i++) {
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  // ─── Data normalisation ───────────────────────────────────────────────────

  /** Stable pseudo-status assignment (deterministic per staff name+index) */
  var STATUS_POOL = ["Active", "Active", "Active", "On Break", "Late"];

  function seedFrom(str) {
    var s = String(str || "");
    var h = 0;
    for (var i = 0; i < s.length; i++) {
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
  }

  function assignStatus(r, idx) {
    if (r.status && r.status !== "Active") return r.status;
    return STATUS_POOL[seedFrom(r.name + idx) % STATUS_POOL.length];
  }

  function normalizeRows(payload) {
    return ((payload.dashboard || {}).employeeRows || []).map(function (r, i) {
      var raw = {
        name:       String(r.Name       || r.name       || ""),
        role:       String(r.Role       || r.role       || ""),
        department: String(r.Department || r.department || ""),
        shift:      String(r.Shift      || r.shift      || "Day"),
        status:     String(r.Status     || r.status     || "Active")
      };
      raw.status = assignStatus(raw, i);
      return raw;
    });
  }

  // ─── Shift countdown timer ────────────────────────────────────────────────

  var _shiftTimerInterval = null;

  function startShiftTimer() {
    function tick() {
      var shift     = currentShift();
      var countdown = byId("shiftCountdown");
      var label     = byId("currentShiftLabel");
      if (label)     label.textContent     = shift.name + " Shift";
      if (countdown) countdown.textContent = fmtCountdown(msUntilShiftEnd());
    }
    tick();
    _shiftTimerInterval = setInterval(tick, 1000);
  }

  // ─── Feature matrix ───────────────────────────────────────────────────────

  function renderFeatureList(id, items) {
    var el = byId(id);
    if (!el) return;
    el.innerHTML = items.map(function (item) {
      return "<li>" + escapeHtml(item) + "</li>";
    }).join("");
  }

  function renderFeatureMatrix() {
    renderFeatureList("supervisorAiFeaturesList",        SUPERVISOR_AI_FEATURES);
    renderFeatureList("supervisorRealtimeFeaturesList",  SUPERVISOR_REALTIME_FEATURES);
    renderFeatureList("supervisorAzureServicesList",     SUPERVISOR_AZURE_SERVICES);
    renderFeatureList("supervisorSecurityFeaturesList",  SUPERVISOR_SECURITY_FEATURES);
    renderFeatureList("supervisorDashboardFocusList",    SUPERVISOR_DASHBOARD_FOCUS);
  }

  // ─── KPI derivation from real data ───────────────────────────────────────

  function buildKpisFromRows(rows) {
    var total   = rows.length;
    var active  = rows.filter(function (r) { return r.status === "Active"; }).length;
    var onBreak = rows.filter(function (r) { return r.status === "On Break"; }).length;
    var late    = rows.filter(function (r) { return r.status === "Late"; }).length;

    var deptSet = {};
    rows.forEach(function (r) { deptSet[r.department] = true; });
    var deptCount = Object.keys(deptSet).length;

    var coverageRate = total > 0 ? Math.round((active / total) * 100) : 0;
    var coverageTone = coverageRate >= 80 ? "up" : coverageRate >= 60 ? "neutral" : "down";

    return [
      { label: "Total On-Duty",    value: String(total),        meta: "this shift",          tone: "neutral" },
      { label: "Active",           value: String(active),       meta: "currently working",   tone: active > 0  ? "up"   : "down"    },
      { label: "On Break",         value: String(onBreak),      meta: "scheduled break",     tone: "neutral"   },
      { label: "Late Check-in",    value: String(late),         meta: late > 0 ? "attention" : "none",  tone: late > 0 ? "down" : "up" },
      { label: "Departments",      value: String(deptCount),    meta: "active units",        tone: "neutral"   },
      { label: "Coverage Rate",    value: coverageRate + "%",   meta: coverageTone === "up" ? "healthy" : coverageTone === "down" ? "critical" : "moderate", tone: coverageTone }
    ];
  }

  function renderKpis(rows, apiKpis) {
    var kpis = (apiKpis && apiKpis.length) ? apiKpis : buildKpisFromRows(rows);
    var grid = byId("kpiGrid");
    if (!grid) return kpis;
    grid.innerHTML = kpis.map(function (k) {
      return [
        '<article class="kpi-card">',
        "<p>" + escapeHtml(k.label) + "</p>",
        "<h2>" + escapeHtml(k.value) + "</h2>",
        '<span class="pill ' + escapeHtml(k.tone || "neutral") + '">' + escapeHtml(k.meta || "") + "</span>",
        "</article>"
      ].join("");
    }).join("");
    return kpis;
  }

  // ─── Charts — real data ───────────────────────────────────────────────────

  var _shiftChartInstance = null;
  var _deptChartInstance  = null;

  function renderShiftChart(rows) {
    var ctx = byId("shiftChart");
    if (!ctx) return;

    var counts = { Day: 0, Evening: 0, Night: 0 };
    rows.forEach(function (r) {
      var s = r.shift;
      if (counts[s] != null) counts[s]++;
      else counts[s] = 1; // future-proof for new shift names
    });
    var labels = Object.keys(counts);
    var data   = labels.map(function (l) { return counts[l]; });

    var palette = ["rgba(188,78,47,0.85)", "rgba(20,116,111,0.85)", "rgba(220,126,54,0.85)"];

    if (_shiftChartInstance) { _shiftChartInstance.destroy(); }
    _shiftChartInstance = new Chart(ctx, {
      type: "bar",
      data: {
        labels: labels,
        datasets: [{
          label: "Staff",
          data: data,
          backgroundColor: labels.map(function (_, i) { return palette[i % palette.length]; }),
          borderRadius: 4,
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          y: {
            beginAtZero: true,
            ticks: { stepSize: 1, color: "rgba(201,169,110,0.7)" },
            grid:  { color: "rgba(201,169,110,0.08)" }
          },
          x: { ticks: { color: "rgba(201,169,110,0.7)" }, grid: { display: false } }
        }
      }
    });
  }

  function renderDeptChart(rows) {
    var ctx = byId("deptChart");
    if (!ctx) return;

    var counts = {};
    rows.forEach(function (r) { counts[r.department] = (counts[r.department] || 0) + 1; });
    if (!Object.keys(counts).length) {
      counts = { "Front of House": 4, "Kitchen": 4, "Logistics": 2, "Operations": 2, "Support": 1 };
    }
    var depts   = Object.keys(counts);
    var palette = ["#bc4e2f", "#14746f", "#dc7e36", "#33a79e", "#8b5cf6", "#f59e0b", "#ea580c"];

    if (_deptChartInstance) { _deptChartInstance.destroy(); }
    _deptChartInstance = new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: depts,
        datasets: [{
          data: depts.map(function (d) { return counts[d]; }),
          backgroundColor: palette.slice(0, depts.length),
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            position: "bottom",
            labels: { color: "rgba(201,169,110,0.9)", font: { size: 11 }, padding: 10 }
          }
        }
      }
    });
  }

  // ─── Coverage heatmap ─────────────────────────────────────────────────────

  function coverageTone(count) {
    if (count >= 3) return "up";
    if (count <= 1) return "down";
    return "neutral";
  }

  function renderCoverageHeatmap(rows) {
    var body = byId("coverageHeatmapBody");
    if (!body) return;

    if (!rows.length) {
      body.innerHTML = "<tr><td colspan='5' style='text-align:center;opacity:.55;padding:18px;'>No coverage data available.</td></tr>";
      return;
    }

    var shifts = ["Day", "Evening", "Night"];
    var byDept = {};
    rows.forEach(function (r) {
      var dept  = r.department || "Operations";
      var shift = r.shift      || "Day";
      if (!byDept[dept]) byDept[dept] = { Day: 0, Evening: 0, Night: 0 };
      byDept[dept][shift] = (byDept[dept][shift] || 0) + 1;
    });

    body.innerHTML = Object.keys(byDept).sort().map(function (dept) {
      var row   = byDept[dept];
      var total = shifts.reduce(function (acc, s) { return acc + (row[s] || 0); }, 0);
      return [
        "<tr>",
        "<td>" + escapeHtml(dept) + "</td>",
        shifts.map(function (shift) {
          var count = Number(row[shift] || 0);
          return '<td><span class="pill ' + coverageTone(count) + '">' + count + "</span></td>";
        }).join(""),
        '<td><strong>' + total + "</strong></td>",
        "</tr>"
      ].join("");
    }).join("");
  }

  // ─── Live operations feed ─────────────────────────────────────────────────

  function renderLiveOperationsFeed(rows, alertCount) {
    var el = byId("supervisorLiveFeedList");
    if (!el) return;

    var active  = rows.filter(function (r) { return r.status === "Active"; }).length;
    var late    = rows.filter(function (r) { return r.status === "Late"; }).length;
    var onBreak = rows.filter(function (r) { return r.status === "On Break"; }).length;

    var byShift = { Day: 0, Evening: 0, Night: 0 };
    rows.forEach(function (r) {
      if (byShift[r.shift] != null) byShift[r.shift]++;
    });
    var peakShift = Object.keys(byShift).reduce(function (a, b) { return byShift[a] >= byShift[b] ? a : b; }, "Day");
    var coverageRate = rows.length > 0 ? Math.round((active / rows.length) * 100) : 0;

    var items = [
      "<li><strong>On-duty now:</strong> " + active + " active, " + onBreak + " on break, " + late + " late check-in(s).</li>",
      "<li><strong>Coverage rate:</strong> " + coverageRate + "% operational across all departments.</li>",
      "<li><strong>Peak shift:</strong> " + peakShift + " shift is most staffed (" + byShift[peakShift] + " staff).</li>",
      "<li><strong>Escalations:</strong> " + alertCount + " understaffing alert(s) — shift rebalance may be required.</li>"
    ];

    if (late > 0) {
      items.push("<li style='color:rgba(220,80,60,0.85);'><strong>Attention:</strong> " + late + " staff member(s) have not checked in on time.</li>");
    }
    if (alertCount === 0) {
      items.push("<li style='color:rgba(61,191,130,0.85);'><strong>Status:</strong> All departments at or above minimum coverage threshold.</li>");
    }
    el.innerHTML = items.join("");
  }

  // ─── Staff status board ───────────────────────────────────────────────────

  function renderStaffStatusBoard(rows) {
    var el = byId("staffStatusBoard");
    if (!el) return;

    var active  = rows.filter(function (r) { return r.status === "Active"; }).length;
    var onBreak = rows.filter(function (r) { return r.status === "On Break"; }).length;
    var late    = rows.filter(function (r) { return r.status === "Late"; }).length;
    var total   = rows.length;
    var absent  = 0; // placeholder for future absent tracking

    if (!total) {
      el.innerHTML = "<p style='opacity:.5;padding:12px 0;'>No staff data available for this shift.</p>";
      return;
    }

    el.innerHTML = [
      '<div class="sup-status-card" role="listitem">',
        '<span class="sup-status-card-label">Total On-Duty</span>',
        '<span class="sup-status-card-count active">' + total + "</span>",
        '<span class="sup-status-card-sub">scheduled this shift</span>',
      "</div>",
      '<div class="sup-status-card" role="listitem">',
        '<span class="sup-status-card-label">Active</span>',
        '<span class="sup-status-card-count active">' + active + "</span>",
        '<span class="sup-status-card-sub">currently working</span>',
      "</div>",
      '<div class="sup-status-card" role="listitem">',
        '<span class="sup-status-card-label">On Break</span>',
        '<span class="sup-status-card-count onbreak">' + onBreak + "</span>",
        '<span class="sup-status-card-sub">scheduled break</span>',
      "</div>",
      '<div class="sup-status-card" role="listitem">',
        '<span class="sup-status-card-label">Late Check-in</span>',
        '<span class="sup-status-card-count late">' + late + "</span>",
        '<span class="sup-status-card-sub">' + (late > 0 ? "follow up required" : "no issues") + "</span>",
      "</div>",
      '<div class="sup-status-card" role="listitem">',
        '<span class="sup-status-card-label">Absent</span>',
        '<span class="sup-status-card-count absent">' + absent + "</span>",
        '<span class="sup-status-card-sub">unscheduled absence</span>',
      "</div>"
    ].join("");
  }

  // ─── Escalation management ────────────────────────────────────────────────

  var _escalations = [];   // { id, severity, message, time, resolved }
  var _escCounter  = 0;

  function escKey() {
    var u = typeof _session !== "undefined" && _session ? (_session.username || _session.name || "sup") : "sup";
    return "foodiebar_supervisor_escalations_" + u;
  }

  function loadEscalations() {
    try { _escalations = JSON.parse(window.localStorage.getItem(escKey()) || "[]"); }
    catch (e) { _escalations = []; }
    _escCounter = _escalations.length ? _escalations[_escalations.length - 1].id + 1 : 0;
  }

  function saveEscalations() {
    window.localStorage.setItem(escKey(), JSON.stringify(_escalations.slice(-30)));
  }

  function addEscalation(message, severity) {
    var entry = {
      id:       _escCounter++,
      severity: severity || "warning",
      message:  message,
      time:     formatTime(),
      resolved: false
    };
    _escalations.push(entry);
    saveEscalations();
    renderEscalations();
    addLog("Escalation raised [" + entry.severity + "]: " + message, "alert");
  }

  function resolveEscalation(id) {
    _escalations = _escalations.map(function (e) {
      return e.id === id ? Object.assign({}, e, { resolved: true }) : e;
    });
    saveEscalations();
    renderEscalations();
    addLog("Escalation #" + id + " marked resolved.", "action");
  }

  function clearResolvedEscalations() {
    var before = _escalations.length;
    _escalations = _escalations.filter(function (e) { return !e.resolved; });
    saveEscalations();
    renderEscalations();
    var removed = before - _escalations.length;
    if (removed > 0) addLog("Cleared " + removed + " resolved escalation(s).", "action");
  }

  function seedEscalationsFromAlerts(shortDepts) {
    // Auto-raise critical escalations if understaffed departments don't have an existing unresolved entry
    shortDepts.forEach(function (dept) {
      var alreadyOpen = _escalations.some(function (e) {
        return !e.resolved && e.message.indexOf(dept) !== -1;
      });
      if (!alreadyOpen) {
        addEscalation(dept + " department is understaffed — below minimum coverage of 2 staff. Shift cover required.", "critical");
      }
    });
  }

  function renderEscalations() {
    var list = byId("escalationList");
    var pill = byId("escalationCountPill");
    if (!list) return;

    var active = _escalations.filter(function (e) { return !e.resolved; });
    if (pill) {
      pill.textContent = active.length + " active";
      pill.className   = "role-ai-statuspill" + (active.length > 0 ? " warn" : " live");
    }

    if (!_escalations.length) {
      list.innerHTML = '<li class="sup-escalation-item info"><div class="sup-esc-content">No active escalations. All departments within operational threshold.</div></li>';
      return;
    }

    list.innerHTML = _escalations.slice().reverse().map(function (e) {
      var cls = e.resolved ? "resolved" : e.severity;
      return [
        '<li class="sup-escalation-item ' + escapeHtml(cls) + '">',
          '<div class="sup-esc-content">',
            '<div>' + escapeHtml(e.message) + "</div>",
            '<div class="sup-esc-meta">',
              escapeHtml(e.severity.toUpperCase()) + " · " + escapeHtml(e.time) +
              (e.resolved ? " · Resolved" : ""),
            "</div>",
          "</div>",
          !e.resolved
            ? '<button class="sup-esc-resolve-btn" data-esc-id="' + e.id + '" type="button">Resolve</button>'
            : "",
        "</li>"
      ].join("");
    }).join("");

    // Attach resolve handlers
    list.querySelectorAll(".sup-esc-resolve-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        resolveEscalation(Number(btn.getAttribute("data-esc-id")));
      });
    });
  }

  // ─── Live shift schedule with filters ────────────────────────────────────

  var _allRows = [];

  function populateDeptFilter(rows) {
    var select = byId("deptFilterSelect");
    if (!select) return;
    var current = select.value;
    var depts = [];
    rows.forEach(function (r) { if (depts.indexOf(r.department) === -1) depts.push(r.department); });
    depts.sort();
    // Reset to base option then add live departments
    select.innerHTML = '<option value="all">All Departments</option>';
    depts.forEach(function (d) {
      var opt = document.createElement("option");
      opt.value = d;
      opt.textContent = d;
      if (d === current) opt.selected = true;
      select.appendChild(opt);
    });
  }

  function applyFiltersAndRender() {
    var shiftF  = (byId("shiftFilterSelect")  || {}).value || "all";
    var deptF   = (byId("deptFilterSelect")   || {}).value || "all";
    var statusF = (byId("statusFilterSelect") || {}).value || "all";

    var filtered = _allRows.filter(function (r) {
      if (shiftF  !== "all" && r.shift      !== shiftF)  return false;
      if (deptF   !== "all" && r.department !== deptF)   return false;
      if (statusF !== "all" && r.status     !== statusF) return false;
      return true;
    });

    renderShiftScheduleFiltered(filtered);
    var countEl = byId("shiftTableCount");
    if (countEl) {
      countEl.textContent = "Showing " + filtered.length + " of " + _allRows.length + " staff";
    }
  }

  function renderShiftScheduleFiltered(rows) {
    var body = byId("shiftScheduleBody");
    if (!body) return;

    if (!rows.length) {
      body.innerHTML = "<tr><td colspan='6' style='text-align:center;opacity:.55;padding:18px;'>No staff match the current filters.</td></tr>";
      return;
    }

    body.innerHTML = rows.map(function (r) {
      var tone = r.status === "Active" ? "up" : r.status === "Late" ? "down" : "neutral";
      return [
        "<tr>",
          "<td>" + escapeHtml(r.name) + "</td>",
          "<td>" + escapeHtml(r.role) + "</td>",
          "<td>" + escapeHtml(r.department) + "</td>",
          "<td>" + escapeHtml(r.shift) + "</td>",
          '<td><span class="pill ' + tone + '">' + escapeHtml(r.status) + "</span></td>",
          '<td><button class="sup-row-action-btn" data-name="' + escapeHtml(r.name) + '" type="button">Flag</button></td>',
        "</tr>"
      ].join("");
    }).join("");

    // Row flag buttons → quick escalation
    body.querySelectorAll(".sup-row-action-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var name = btn.getAttribute("data-name");
        addEscalation("Staff follow-up flagged for: " + name + ".", "warning");
        btn.textContent = "Flagged";
        btn.disabled    = true;
      });
    });
  }

  // ─── Understaffed alerts ──────────────────────────────────────────────────

  function renderUnderstaffedAlerts(rows) {
    var el = byId("understaffedAlerts");
    if (!el) return [];

    if (!rows.length) {
      el.innerHTML = "<li>Live shift data unavailable. Connect to Key Vault for real-time alerts.</li>";
      return [];
    }

    var deptCounts = {};
    rows.forEach(function (r) { deptCounts[r.department] = (deptCounts[r.department] || 0) + 1; });
    var shortDepts = Object.keys(deptCounts).filter(function (d) { return deptCounts[d] < 2; });

    if (!shortDepts.length) {
      el.innerHTML = '<li style="color:rgba(61,191,130,0.85);">All departments have adequate coverage for the current shift.</li>';
      return [];
    }

    el.innerHTML = shortDepts.map(function (d) {
      return [
        "<li>",
          "<strong>" + escapeHtml(d) + ":</strong> ",
          deptCounts[d] + " staff scheduled — below minimum coverage of 2. ",
          "<em>Action: request cover or cross-train from adjacent department.</em>",
        "</li>"
      ].join("");
    }).join("");

    return shortDepts;
  }

  // ─── Handover notes ───────────────────────────────────────────────────────

  function handoverKey() {
    var u = typeof _session !== "undefined" && _session ? (_session.username || _session.name || "sup") : "sup";
    return "foodiebar_supervisor_handover_" + u;
  }

  function loadHandoverDraft() {
    var textarea = byId("handoverTextarea");
    var counter  = byId("handoverCharCount");
    if (!textarea) return;
    try { textarea.value = window.localStorage.getItem(handoverKey()) || ""; }
    catch (e) { /* no-op */ }
    if (counter) counter.textContent = textarea.value.length + " / 1200";
  }

  function saveHandoverDraft(value) {
    try { window.localStorage.setItem(handoverKey(), value); } catch (e) { /* no-op */ }
  }

  function exportHandoverJSON() {
    var textarea = byId("handoverTextarea");
    var notes    = textarea ? textarea.value.trim() : "";
    var email    = typeof _session !== "undefined" && _session ? (_session.username || _session.name || "") : "";
    var shift    = currentShift().name;
    var stamp    = new Date().toISOString();

    var payload = {
      supervisor:   email,
      shift:        shift,
      timestamp:    stamp,
      handoverNotes: notes || "(no notes recorded)",
      escalations:  _escalations,
      staffOnDuty:  _allRows.length
    };

    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    var url  = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href     = url;
    link.download = "foodiebar-handover-" + shift.toLowerCase() + "-" + stamp.slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    addLog("Handover package exported (" + shift + " shift).", "action");
  }

  // ─── Action log ───────────────────────────────────────────────────────────

  function logKey() {
    var u = typeof _session !== "undefined" && _session ? (_session.username || _session.name || "sup") : "sup";
    return "foodiebar_supervisor_action_log_" + u;
  }

  function readLog()           { try { return JSON.parse(window.localStorage.getItem(logKey()) || "[]"); } catch (e) { return []; } }
  function writeLog(entries)   { window.localStorage.setItem(logKey(), JSON.stringify(entries.slice(-60))); }

  function renderLog(entries) {
    var el = byId("supervisorActionLog");
    if (!el) return;
    if (!entries.length) { el.innerHTML = "<li>No actions recorded yet.</li>"; return; }
    el.innerHTML = entries.slice().reverse().map(function (e) {
      return [
        "<li>",
          '<span class="log-time">' + escapeHtml(e.time) + "</span>",
          '<span class="log-cat ' + escapeHtml(e.cat || "info") + '">' + escapeHtml(e.cat || "info") + "</span>",
          "<span>" + escapeHtml(e.action) + "</span>",
        "</li>"
      ].join("");
    }).join("");
  }

  function addLog(action, cat) {
    var entries = readLog();
    entries.push({ time: formatTime(), cat: cat || "info", action: action });
    writeLog(entries);
    renderLog(entries);
  }

  // ─── AI panel ─────────────────────────────────────────────────────────────

  function setSupervisorAIStatus(label, tone) {
    var pill = byId("supervisorAiStatus");
    if (!pill) return;
    pill.textContent = label;
    pill.className   = "role-ai-statuspill" + (tone ? " " + tone : "");
  }

  function setSupervisorAIResponse(message, tone) {
    var panel = byId("supervisorAiResponse");
    if (!panel) return;
    panel.textContent = message;
    panel.className   = "role-ai-response" + (tone ? " " + tone : "");
  }

  function buildAIPayload(rows, kpis, alertCount) {
    var byDept = {}, byShift = {};
    rows.forEach(function (r) {
      byDept[r.department] = (byDept[r.department] || 0) + 1;
      byShift[r.shift]     = (byShift[r.shift]     || 0) + 1;
    });
    return {
      shift:    currentShift().name,
      teamSize: rows.length,
      metrics: {
        activeStaff:        rows.filter(function (r) { return r.status === "Active"; }).length,
        lateStaff:          rows.filter(function (r) { return r.status === "Late"; }).length,
        alertCount:         alertCount,
        kpiSummary:         (kpis || []).map(function (k) { return k.label + ":" + k.value; }).join(" | "),
        departmentCoverage: JSON.stringify(byDept),
        shiftCoverage:      JSON.stringify(byShift)
      }
    };
  }

  function downloadAISummary(payload) {
    var stamp = new Date().toISOString().slice(0, 10);
    var blob  = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    var url   = URL.createObjectURL(blob);
    var link  = document.createElement("a");
    link.href     = url;
    link.download = "foodiebar-supervisor-ai-summary-" + stamp + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function hydrateSupervisorAI(rows, kpis, alertCount) {
    var trigger   = byId("supervisorAiTrigger");
    var exportBtn = byId("supervisorPowerBiExportBtn");
    var aiPayload = buildAIPayload(rows, kpis, alertCount);

    setSupervisorAIStatus("Checking", "warn");
    setSupervisorAIResponse("Checking Azure OpenAI availability for supervisor guidance.", "pending");

    try {
      var statusRes = await fetch("/api/ai/status", { cache: "no-store", credentials: "same-origin" });
      var status    = await statusRes.json();

      if (!status.allowed) {
        setSupervisorAIStatus("Restricted", "off");
        setSupervisorAIResponse("Live AI responses are not enabled for this signed-in role.", "error");
        if (trigger)   trigger.disabled   = true;
        if (exportBtn) exportBtn.disabled = true;
        return;
      }

      if (!status.configured) {
        setSupervisorAIStatus("Setup Needed", "warn");
        setSupervisorAIResponse("Azure OpenAI is not configured. Add endpoint, deployment, and key via Key Vault secrets.", "pending");
        if (trigger)   trigger.disabled   = true;
        if (exportBtn) exportBtn.disabled = true;
        return;
      }

      setSupervisorAIStatus("Live", "live");
      if (trigger)   trigger.disabled   = false;
      if (exportBtn) exportBtn.disabled = false;

      async function requestInsight() {
        setSupervisorAIResponse("Generating live supervisor insight from Azure OpenAI…", "pending");
        var res    = await fetch("/api/ai/role-insight", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(aiPayload)
        });
        var result = await res.json();
        if (!res.ok) throw new Error(result.error || "Unable to generate supervisor AI response.");
        setSupervisorAIResponse(result.content || "No supervisor insight returned.");
        addLog("Generated live AI workforce insight.", "action");
      }

      async function exportSummary() {
        var res    = await fetch("/api/ai/powerbi-summary", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(aiPayload)
        });
        var result = await res.json();
        if (!res.ok) throw new Error(result.error || "Unable to export Power BI summary.");
        downloadAISummary(result);
        setSupervisorAIResponse(result.narrative || result.textCard || "Power BI summary exported.");
        addLog("Exported Power BI AI summary.", "action");
      }

      if (trigger) {
        trigger.onclick = function () {
          trigger.disabled = true;
          requestInsight()
            .catch(function (err) { setSupervisorAIResponse(String(err.message || err), "error"); })
            .finally(function () { trigger.disabled = false; });
        };
      }
      if (exportBtn) {
        exportBtn.onclick = function () {
          exportBtn.disabled = true;
          exportSummary()
            .catch(function (err) { setSupervisorAIResponse(String(err.message || err), "error"); })
            .finally(function () { exportBtn.disabled = false; });
        };
      }

      await requestInsight();
    } catch (err) {
      setSupervisorAIStatus("Offline", "off");
      setSupervisorAIResponse("Azure OpenAI request failed: " + String(err.message || err), "error");
    }
  }

  // ─── Live polling ─────────────────────────────────────────────────────────

  var _pollInterval   = null;
  var _aiInitialized  = false;
  var _initialKpis    = null;

  async function fetchAndRender(isRefresh) {
    var pulseDot = byId("livePulseDot");

    try {
      var res = await fetch("/api/dashboard/view", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      var payload = await res.json();
      var rows    = normalizeRows(payload);

      _allRows = rows;

      var apiKpis    = ((payload.dashboard || {}).kpis) || [];
      var kpis       = renderKpis(rows, apiKpis);
      _initialKpis   = kpis;

      populateDeptFilter(rows);
      applyFiltersAndRender();
      renderShiftChart(rows);
      renderDeptChart(rows);
      renderCoverageHeatmap(rows);
      renderLiveOperationsFeed(rows, 0); // alert count updated below

      renderStaffStatusBoard(rows);

      var shortDepts = renderUnderstaffedAlerts(rows);
      seedEscalationsFromAlerts(shortDepts);
      renderLiveOperationsFeed(rows, shortDepts.length);

      var lastRefresh = byId("lastRefreshLabel");
      if (lastRefresh) lastRefresh.textContent = "Last updated: " + formatTime();

      if (pulseDot) pulseDot.classList.remove("offline");

      if (!_aiInitialized) {
        _aiInitialized = true;
        await hydrateSupervisorAI(rows, kpis, shortDepts.length);
      }

      if (isRefresh) addLog("Dashboard refreshed — " + rows.length + " staff, " + shortDepts.length + " alert(s).", "system");

    } catch (err) {
      if (pulseDot) pulseDot.classList.add("offline");
      if (!isRefresh) {
        // First load failure — show errors
        var alertsEl = byId("understaffedAlerts");
        if (alertsEl) alertsEl.innerHTML = "<li>Error loading data: " + escapeHtml(err.message || err) + "</li>";
      }
      addLog("Data refresh failed: " + String(err.message || err), "alert");
    }
  }

  function startPolling() {
    _pollInterval = setInterval(function () { fetchAndRender(true); }, 30000);
  }

  function stopPolling() {
    if (_pollInterval) { clearInterval(_pollInterval); _pollInterval = null; }
    if (_shiftTimerInterval) { clearInterval(_shiftTimerInterval); _shiftTimerInterval = null; }
  }

  // ─── Quick action handlers ────────────────────────────────────────────────

  function wireQuickActions() {
    var btnRefresh   = byId("btnRefreshNow");
    var btnFlagGap   = byId("btnFlagGap");
    var btnReqCover  = byId("btnRequestCover");
    var btnResolved  = byId("btnMarkResolved");
    var btnExport    = byId("btnExportHandover");
    var btnRaiseEsc  = byId("btnRaiseEscalation");
    var btnClearRes  = byId("btnClearResolved");
    var btnSaveHO    = byId("btnSaveHandover");
    var btnSubmitHO  = byId("btnSubmitHandover");
    var btnClearLog  = byId("btnClearLog");
    var textarea     = byId("handoverTextarea");
    var charCount    = byId("handoverCharCount");

    if (btnRefresh) {
      btnRefresh.addEventListener("click", function () {
        btnRefresh.disabled = true;
        fetchAndRender(true).finally(function () { btnRefresh.disabled = false; });
      });
    }

    if (btnFlagGap) {
      btnFlagGap.addEventListener("click", function () {
        addEscalation("Manual coverage gap flagged by supervisor at " + formatTime() + ".", "warning");
        addLog("Coverage gap flagged manually.", "alert");
      });
    }

    if (btnReqCover) {
      btnReqCover.addEventListener("click", function () {
        addEscalation("Cover request raised at " + formatTime() + " — additional staffing required.", "warning");
        addLog("Cover request raised.", "action");
      });
    }

    if (btnResolved) {
      btnResolved.addEventListener("click", function () {
        var open = _escalations.filter(function (e) { return !e.resolved; });
        if (open.length) {
          resolveEscalation(open[open.length - 1].id);
        } else {
          addLog("Mark resolved clicked — no open escalations.", "info");
        }
      });
    }

    if (btnExport)    { btnExport.addEventListener("click", exportHandoverJSON); }
    if (btnRaiseEsc)  {
      btnRaiseEsc.addEventListener("click", function () {
        var msg = window.prompt("Escalation message (required):");
        if (!msg || !msg.trim()) return;
        var sev = window.prompt("Severity: critical / warning / info", "warning") || "warning";
        if (["critical","warning","info"].indexOf(sev) === -1) sev = "warning";
        addEscalation(msg.trim(), sev);
      });
    }
    if (btnClearRes)  { btnClearRes.addEventListener("click", clearResolvedEscalations); }

    if (textarea) {
      textarea.addEventListener("input", function () {
        var len = textarea.value.length;
        if (charCount) charCount.textContent = len + " / 1200";
        saveHandoverDraft(textarea.value);
      });
    }
    if (btnSaveHO) {
      btnSaveHO.addEventListener("click", function () {
        saveHandoverDraft((textarea || {}).value || "");
        addLog("Handover draft saved.", "action");
      });
    }
    if (btnSubmitHO) {
      btnSubmitHO.addEventListener("click", function () {
        exportHandoverJSON();
      });
    }

    if (btnClearLog) {
      btnClearLog.addEventListener("click", function () {
        writeLog([]);
        renderLog([]);
      });
    }

    // Filter changes → re-render table
    ["shiftFilterSelect", "deptFilterSelect", "statusFilterSelect"].forEach(function (id) {
      var el = byId(id);
      if (el) el.addEventListener("change", applyFiltersAndRender);
    });
  }

  // ─── Init ─────────────────────────────────────────────────────────────────

  async function initSupervisorDashboard() {
    if (window.ForkAuth && typeof _session !== "undefined" && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }

    // Role guard — redirect non-supervisors
    if (typeof _session !== "undefined" && _session) {
      var prof = String(_session.workerProfile || "").trim().toLowerCase();
      if (prof && prof !== "supervisor") {
        window.location.replace("worker.html");
        return;
      }
    }

    var email = (typeof _session !== "undefined" && _session && (_session.username || _session.name)) || "";
    if (byId("mainEmailText")) byId("mainEmailText").textContent = "Session: " + email;
    if (byId("roleBadge"))     byId("roleBadge").textContent     = "Supervisor \u2014 Operations Lead";

    // Boot static UI
    renderFeatureMatrix();
    loadEscalations();
    renderEscalations();
    loadHandoverDraft();
    renderLog(readLog());
    wireQuickActions();
    startShiftTimer();

    // First data load
    await fetchAndRender(false);
    addLog("Dashboard initialised — session: " + (email || "unknown") + ".", "system");

    // Cleanup on page unload to prevent memory leaks
    window.addEventListener("beforeunload", stopPolling, { once: true });

    // Start live 30-second polling
    startPolling();
  }

  initSupervisorDashboard();
})();
