(function () {
  var OWNER_AI_FEATURES = [
    "Predictive analytics for revenue, payroll, and margin pressure.",
    "AI smart narratives for executive business summaries.",
    "Executive decision AI for intervention prioritization.",
    "What-if simulation support for staffing and cost scenarios.",
    "Risk detection and profit forecasting signals."
  ];

  var OWNER_REALTIME_FEATURES = [
    "Real-time revenue streaming and trend movement.",
    "Real-time payroll pressure monitoring.",
    "AI anomaly alerts for executive escalation.",
    "Real-time operational overview across departments."
  ];

  var OWNER_AZURE_SERVICES = [
    "Azure OpenAI",
    "Azure SQL",
    "Power BI",
    "Azure Monitor",
    "Azure App Service"
  ];

  var OWNER_SECURITY_FEATURES = [
    "RBAC with full executive access scope.",
    "MFA-protected access paths.",
    "Audit logging for executive actions.",
    "Secure API access with role-based controls."
  ];

  var OWNER_DASHBOARD_FOCUS = [
    "Revenue versus payroll visibility.",
    "Department performance comparison.",
    "Risk versus opportunity matrix.",
    "Forecasting and AI-generated summaries."
  ];

  var OWNER_ALERT_ROUTING = [
    "Revenue anomaly -> Owner",
    "Delivery delays -> Drivers, Owner",
    "Security threat -> IT Support",
    "Kitchen overload -> Supervisor, Kitchen"
  ];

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

  function renderFeatureList(id, items) {
    var el = byId(id);
    if (!el) return;
    el.innerHTML = items.map(function (item) { return "<li>" + esc(item) + "</li>"; }).join("");
  }

  function renderOwnerFeatureMatrix() {
    renderFeatureList("ownerAiFeaturesList", OWNER_AI_FEATURES);
    renderFeatureList("ownerRealtimeFeaturesList", OWNER_REALTIME_FEATURES);
    renderFeatureList("ownerAzureServicesList", OWNER_AZURE_SERVICES);
    renderFeatureList("ownerSecurityFeaturesList", OWNER_SECURITY_FEATURES);
    renderFeatureList("ownerDashboardFocusList", OWNER_DASHBOARD_FOCUS);
    renderFeatureList("ownerAlertRoutingList", OWNER_ALERT_ROUTING);
  }

  function setOwnerAiStatus(label, tone) {
    var el = byId("ownerAiStatus");
    if (!el) return;
    el.textContent = label;
    el.className = "o-ai-status" + (tone ? " " + tone : "");
  }

  function setOwnerAiResponse(message) {
    var el = byId("ownerAiResponse");
    if (!el) return;
    el.textContent = message;
  }

  function buildOwnerAIPayload() {
    var revenue = (byId("kpiRevenue") && byId("kpiRevenue").textContent) || "R 120,000";
    var payroll = (byId("kpiPayroll") && byId("kpiPayroll").textContent) || "R 65,000";
    var margin = (byId("kpiMargin") && byId("kpiMargin").textContent) || "22%";
    var efficiency = (byId("kpiEfficiency") && byId("kpiEfficiency").textContent) || "1.85";

    return {
      shift: (byId("shiftSlicer") && byId("shiftSlicer").value) || "All Shifts",
      teamSize: Number(String((byId("alertStaffCount") && byId("alertStaffCount").textContent) || "0").replace(/[^\d]/g, "")) || 0,
      metrics: {
        revenue: revenue,
        payroll: payroll,
        profitMargin: margin,
        efficiencyScore: efficiency,
        projectedRevenue7d: FORECAST[FORECAST.length - 1],
        baselineProfit: BASE_PROFIT
      }
    };
  }

  function downloadOwnerAISummary(payload) {
    var stamp = new Date().toISOString().slice(0, 10);
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = "foodiebar-owner-ai-summary-" + stamp + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function hydrateOwnerAI() {
    var trigger = byId("ownerAiTrigger");
    var exportBtn = byId("ownerPowerBiExportBtn");

    setOwnerAiStatus("Checking", "warn");
    setOwnerAiResponse("Checking Azure OpenAI availability for owner guidance.");

    try {
      var statusResponse = await fetch("/api/ai/status", { cache: "no-store", credentials: "same-origin" });
      var status = await statusResponse.json();

      if (!status.allowed) {
        setOwnerAiStatus("Restricted", "off");
        setOwnerAiResponse("AI responses are not enabled for this signed-in role.");
        if (trigger) trigger.disabled = true;
        if (exportBtn) exportBtn.disabled = true;
        return;
      }

      if (!status.configured) {
        setOwnerAiStatus("Setup Needed", "warn");
        setOwnerAiResponse("Azure OpenAI is not configured yet. Add endpoint, deployment, and key or Key Vault secrets on the server.");
        if (trigger) trigger.disabled = true;
        if (exportBtn) exportBtn.disabled = true;
        return;
      }

      setOwnerAiStatus("Connected", "live");
      if (trigger) trigger.disabled = false;
      if (exportBtn) exportBtn.disabled = false;

      async function requestInsight() {
        setOwnerAiResponse("Generating an owner response from Azure OpenAI.");
        var response = await fetch("/api/ai/role-insight", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildOwnerAIPayload())
        });
        var result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Unable to generate owner AI response.");
        }
        setOwnerAiResponse(result.content || "No owner insight returned.");
      }

      async function exportSummary() {
        var response = await fetch("/api/ai/powerbi-summary", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildOwnerAIPayload())
        });
        var result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || "Unable to export owner Power BI summary.");
        }
        downloadOwnerAISummary(result);
        setOwnerAiResponse(result.narrative || result.textCard || "Power BI summary exported.");
      }

      if (trigger) {
        trigger.onclick = function () {
          trigger.disabled = true;
          requestInsight().catch(function (error) {
            setOwnerAiResponse(String(error.message || error));
          }).finally(function () {
            trigger.disabled = false;
          });
        };
      }

      var narrativeTrigger = byId("ownerNarrativeTrigger");
      var narrativeOutput  = byId("ownerNarrativeOutput");
      if (narrativeTrigger) {
        narrativeTrigger.disabled = false;
        narrativeTrigger.onclick = function () {
          narrativeTrigger.disabled = true;
          if (narrativeOutput) narrativeOutput.textContent = "Generating executive narrative\u2026";
          fetch("/api/ai/role-insight", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(buildOwnerAIPayload())
          }).then(function (r) { return r.json(); }).then(function (result) {
            if (narrativeOutput) narrativeOutput.textContent = result.content || "No narrative returned.";
          }).catch(function (err) {
            if (narrativeOutput) narrativeOutput.textContent = "Narrative generation failed: " + String(err.message || err);
          }).finally(function () {
            narrativeTrigger.disabled = false;
          });
        };
      }

      if (exportBtn) {
        exportBtn.onclick = function () {
          exportBtn.disabled = true;
          exportSummary().catch(function (error) {
            setOwnerAiResponse(String(error.message || error));
          }).finally(function () {
            exportBtn.disabled = false;
          });
        };
      }

      await requestInsight();
    } catch (error) {
      setOwnerAiStatus("Offline", "off");
      setOwnerAiResponse("Azure OpenAI request failed: " + String(error.message || error));
    }
  }

  // ============================================================
  // DATA
  // ============================================================
  var REV = [
    4200, 4380, 4520, 4710, 4890, 5120, 4980, 5340, 5480, 5620,
    5770, 5690, 5900, 6120, 6250, 6380, 6540, 6710, 6890, 7020,
    7210, 7360, 7540, 7680, 7820, 8010, 8160, 8280, 8390, 8420
  ];

  var FORECAST = [8540, 8690, 8820, 9010, 9280, 9150, 9430];

  var PAY = [
    3900, 3950, 4000, 4020, 4100, 4080, 4150, 4200, 4180, 4220,
    4300, 4280, 4350, 4400, 4380, 4420, 4500, 4480, 4520, 4600,
    4580, 4620, 4700, 4680, 4720, 4800, 4780, 4820, 4900, 4880
  ];

  var MAR = [
    23, 24, 22, 25, 24, 26, 25, 23, 24, 25,
    26, 25, 24, 23, 24, 25, 22, 23, 24, 25,
    24, 23, 22, 23, 24, 25, 24, 23, 22, 22
  ];

  var EFF = [
    1.60,1.62,1.65,1.68,1.70,1.72,1.69,1.74,1.76,1.78,
    1.80,1.79,1.82,1.84,1.85,1.83,1.86,1.88,1.87,1.86,
    1.84,1.83,1.85,1.86,1.88,1.87,1.86,1.85,1.84,1.85
  ];

  var SCATTER = [
    { dept: "Kitchen",   cost: 28, rev: 52, staff: 8 },
    { dept: "Front",     cost: 18, rev: 38, staff: 6 },
    { dept: "Admin",     cost: 12, rev: 15, staff: 3 },
    { dept: "Logistics", cost:  7, rev: 15, staff: 2 }
  ];

  var SHIFT_EFF   = { labels: ["Morning", "Day", "Evening"], values: [2.1, 1.95, 1.6] };
  var STAFF_DIST  = { labels: ["Kitchen", "Front of House", "Logistics", "Admin"], values: [8, 6, 2, 4] };

  var BASE_REVENUE = 120000;
  var BASE_PAYROLL  = 65000;
  var BASE_PROFIT   = BASE_REVENUE - BASE_PAYROLL; // 55000
  var BASE_EFF      = 1.85;

  // ============================================================
  // THEME
  // ============================================================
  var T = {
    green:  "#3DBF82",
    red:    "#D95F5F",
    yellow: "#D4913A",
    blue:   "#C9A96E",
    purple: "#D4913A",
    muted:  "#8A8278",
    grid:   "rgba(201,169,110,0.09)",
    text:   "#F2EDE4"
  };

  var sparks = [];
  var mains  = [];
  var staffC = [];

  function destroy(arr) {
    arr.forEach(function (c) { if (c) c.destroy(); });
    arr.length = 0;
  }

  function setDefaults() {
    if (!window.Chart) return;
    Chart.defaults.color = T.muted;
    Chart.defaults.font.family = "Sora, system-ui, sans-serif";
    try { Chart.defaults.plugins.legend.labels.boxWidth = 10; } catch (_) {}
  }

  // ============================================================
  // SPARKLINES
  // ============================================================
  function sparkline(id, data, color) {
    var ctx = document.getElementById(id);
    if (!ctx) return null;
    return new Chart(ctx, {
      type: "line",
      data: {
        labels: data.slice(-14).map(function (_, i) { return i; }),
        datasets: [{ data: data.slice(-14), borderColor: color, backgroundColor: color + "22", fill: true, tension: 0.4, borderWidth: 1.5, pointRadius: 0, borderRadius: 6 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { display: false } }
      }
    });
  }

  function renderSparklines() {
    destroy(sparks);
    sparks.push(sparkline("sparkRevenue",    REV, T.green));
    sparks.push(sparkline("sparkPayroll",    PAY, T.red));
    sparks.push(sparkline("sparkMargin",     MAR, T.yellow));
    sparks.push(sparkline("sparkEfficiency", EFF, T.blue));
  }

  // ============================================================
  // SALES TREND + FORECAST
  // ============================================================
  function renderSalesTrend() {
    var ctx = document.getElementById("salesTrendChart");
    if (!ctx) return;
    var labels   = Array.from({ length: 30 }, function (_, i) { return "D" + (i + 1); }).concat(["F+1","F+2","F+3","F+4","F+5","F+6","F+7"]);
    var actual   = REV.concat(Array(7).fill(null));
    var forecast = Array(29).fill(null).concat([REV[29]]).concat(FORECAST);
    mains.push(new Chart(ctx, {
      type: "line",
      data: {
        labels: labels,
        datasets: [
          { label: "Revenue",  data: actual,   borderColor: T.green,  backgroundColor: "rgba(61,191,130,0.10)",  fill: true, tension: 0.35, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, borderRadius: 6 },
          { label: "Forecast", data: forecast, borderColor: T.blue,   backgroundColor: "rgba(201,169,110,0.07)", fill: true, tension: 0.35, borderWidth: 2, borderDash: [5,4], pointRadius: 0, pointHoverRadius: 4, borderRadius: 6 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", labels: { color: T.muted, usePointStyle: true } },
          tooltip: { callbacks: { label: function (c) { return c.parsed.y === null ? null : c.dataset.label + ": R" + c.parsed.y.toLocaleString(); } } }
        },
        scales: {
          x: { ticks: { color: T.muted, maxTicksLimit: 12 }, grid: { color: T.grid } },
          y: { ticks: { color: T.muted, callback: function (v) { return "R" + (v/1000).toFixed(0) + "k"; } }, grid: { color: T.grid } }
        }
      }
    }));
  }

  // ============================================================
  // SCATTER (BUBBLE) — COST VS PERFORMANCE
  // ============================================================
  function renderScatter() {
    var ctx = document.getElementById("scatterChart");
    if (!ctx) return;
    var cols = [T.red, T.green, T.blue, T.yellow];
    var datasets = SCATTER.map(function (d, i) {
      return {
        label: d.dept,
        data: [{ x: d.cost, y: d.rev, r: d.staff * 3.5 }],
        backgroundColor: cols[i] + "66",
        borderColor: cols[i],
        borderWidth: 2,
        borderRadius: 6
      };
    });
    mains.push(new Chart(ctx, {
      type: "bubble",
      data: { datasets: datasets },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { position: "bottom", labels: { color: T.muted, usePointStyle: true } },
          tooltip: { callbacks: { label: function (c) { return c.dataset.label + " | Cost: R" + c.parsed.x + "k | Rev: R" + c.parsed.y + "k"; } } }
        },
        scales: {
          x: { title: { display: true, text: "Payroll Cost (R000s)", color: T.muted }, ticks: { color: T.muted, callback: function (v) { return "R" + v + "k"; } }, grid: { color: T.grid } },
          y: { title: { display: true, text: "Revenue (R000s)",       color: T.muted }, ticks: { color: T.muted, callback: function (v) { return "R" + v + "k"; } }, grid: { color: T.grid } }
        }
      }
    }));
  }

  // ============================================================
  // SHIFT EFFICIENCY BAR
  // ============================================================
  function renderShiftEff() {
    var ctx = document.getElementById("shiftEffChart");
    if (!ctx) return;
    staffC.push(new Chart(ctx, {
      type: "bar",
      data: {
        labels: SHIFT_EFF.labels,
        datasets: [{ data: SHIFT_EFF.values, backgroundColor: [T.green, T.blue, T.yellow], borderRadius: 8 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false }, tooltip: { mode: "index", intersect: false } },
        scales: {
          x: { ticks: { color: T.muted }, grid: { display: false } },
          y: { min: 0, max: 2.5, ticks: { color: T.muted }, grid: { color: T.grid } }
        }
      }
    }));
  }

  // ============================================================
  // STAFF DISTRIBUTION DONUT
  // ============================================================
  function renderStaffDist() {
    var ctx = document.getElementById("staffDistChart");
    if (!ctx) return;
    staffC.push(new Chart(ctx, {
      type: "doughnut",
      data: {
        labels: STAFF_DIST.labels,
        datasets: [{ data: STAFF_DIST.values, backgroundColor: [T.red, T.blue, T.yellow, T.purple], borderWidth: 0, hoverOffset: 4, borderRadius: 6 }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, cutout: "65%",
        plugins: { legend: { position: "bottom", labels: { color: T.muted, usePointStyle: true, boxWidth: 8 } } }
      }
    }));
  }

  // ============================================================
  // WHAT-IF SIMULATION
  // ============================================================
  function initWhatIf() {
    var sStaff = document.getElementById("staffSlider");
    var sCost  = document.getElementById("costSlider");
    var lStaff = document.getElementById("staffSliderVal");
    var lCost  = document.getElementById("costSliderVal");
    var pProfit = document.getElementById("projProfit");
    var pEff    = document.getElementById("projEff");
    if (!sStaff || !sCost) return;

    function update() {
      var sp = parseInt(sStaff.value, 10);
      var cp = parseInt(sCost.value, 10);
      lStaff.textContent = (sp >= 0 ? "+" : "") + sp + "%";
      lCost.textContent  = "-" + cp + "%";
      var adjPay  = BASE_PAYROLL * (1 + sp / 100) * (1 - cp / 100);
      var newProfit = BASE_REVENUE - adjPay;
      var newEff    = BASE_EFF * (BASE_PROFIT > 0 ? newProfit / BASE_PROFIT : 1);
      newEff = Math.max(0.5, Math.min(4.0, newEff));
      pProfit.textContent = "R " + Math.round(newProfit).toLocaleString();
      pProfit.style.color = newProfit > BASE_PROFIT ? "var(--green)" : "var(--red)";
      pEff.textContent    = newEff.toFixed(2);
      pEff.style.color    = newEff > BASE_EFF    ? "var(--green)" : "var(--red)";
    }

    sStaff.addEventListener("input", update);
    sCost.addEventListener("input", update);
    update();
  }

  // ============================================================
  // SLICER: update KPI labels on date range change
  // ============================================================
  function initSlicers() {
    var dateMap = {
      "7":  { rev: "R 58,400",  pay: "R 30,100", mar: "23%", eff: "1.88" },
      "14": { rev: "R 112,300", pay: "R 58,600", mar: "24%", eff: "1.86" },
      "30": { rev: "R 120,000", pay: "R 65,000", mar: "22%", eff: "1.85" },
      "90": { rev: "R 341,200", pay: "R 181,400", mar: "21%", eff: "1.82" }
    };
    var d = document.getElementById("dateSlicer");
    if (!d) return;
    d.addEventListener("change", function () {
      var v = dateMap[d.value] || dateMap["30"];
      var r = document.getElementById("kpiRevenue");    if (r) r.textContent = v.rev;
      var p = document.getElementById("kpiPayroll");    if (p) p.textContent = v.pay;
      var m = document.getElementById("kpiMargin");     if (m) m.textContent = v.mar;
      var e = document.getElementById("kpiEfficiency"); if (e) e.textContent = v.eff;
    });
  }

  // ============================================================
  // CONTROL BAR
  // ============================================================
  function initControlBar() {
    var ts = document.getElementById("lastRefreshed");

    function stamp() {
      if (ts) ts.textContent = "Last refreshed: " + new Date().toLocaleTimeString();
    }

    function doRefresh() {
      if (ts) ts.textContent = "Refreshing…";
      setTimeout(stamp, 900);
    }

    var rh = document.getElementById("refreshHeaderBtn");
    var rd = document.getElementById("refreshDataBtn");
    var ex = document.getElementById("exportBtn");
    var st = document.getElementById("strategyBtn");

    if (rh) rh.addEventListener("click", doRefresh);
    if (rd) rd.addEventListener("click", doRefresh);
    if (ex) ex.addEventListener("click", function () { alert("Export: generates a PDF/Excel snapshot of current KPIs, charts, and staff data."); });
    if (st) st.addEventListener("click", function () { alert("Adjust Strategy: use the What-If Simulation sliders to model staffing and cost scenarios."); });

    stamp();
  }

  // ============================================================
  // STAFF DATA (Key Vault)
  // ============================================================
  async function loadStaff() {
    try {
      var res = await fetch("/api/secure/staff", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) throw new Error(res.status);
      var data = await res.json();
      var count = Array.isArray(data.staffList) ? data.staffList.length : 0;
      var el = document.getElementById("alertStaffCount");
      if (el) el.textContent = count + " staff";
    } catch (_) {
      var el = document.getElementById("alertStaffCount");
      if (el) el.textContent = "unavailable";
    }
  }

  // ============================================================
  // INIT
  // ============================================================
  async function init() {
    if (window.ForkAuth && typeof _session !== "undefined" && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }
    renderOwnerFeatureMatrix();
    setDefaults();
    renderSparklines();
    renderSalesTrend();
    renderScatter();
    renderShiftEff();
    renderStaffDist();
    initWhatIf();
    initSlicers();
    initControlBar();
    await loadStaff();
    await hydrateOwnerAI();
  }

  init();
}());
