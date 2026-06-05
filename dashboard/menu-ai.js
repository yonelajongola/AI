/**
 * menu-ai.js — FoodieBar Shared Food Intelligence Panel
 * Fetches menu, allergen, and AI insight data from the server (MongoDB-backed)
 * and renders a role-aware panel into any element with id="menuAiPanel".
 */
(function () {
  "use strict";

  // ── Styles ────────────────────────────────────────────────────────────────
  const STYLE = `
  #menuAiPanel{font-family:'Sora',system-ui,sans-serif;margin:24px 0;background:#16120C;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,.35);}
  #menuAiPanel .mai-header{display:flex;align-items:center;justify-content:space-between;padding:16px 20px 14px;border-bottom:1px solid rgba(201,169,110,.15);gap:12px;flex-wrap:wrap;}
  #menuAiPanel .mai-title{font-size:15px;font-weight:700;color:#F2EDE4;display:flex;align-items:center;gap:8px;}
  #menuAiPanel .mai-badge{font-size:10px;font-weight:700;padding:2px 10px;border-radius:99px;background:rgba(201,169,110,.15);color:#C9A96E;}
  #menuAiPanel .mai-source{font-size:11px;color:#8A8278;font-family:'JetBrains Mono',monospace;}
  #menuAiPanel .mai-body{padding:18px 20px;}
  #menuAiPanel .mai-insight{display:flex;gap:12px;background:rgba(201,169,110,.07);border:1px solid rgba(201,169,110,.20);border-radius:10px;padding:14px 16px;margin-bottom:18px;}
  #menuAiPanel .mai-insight-icon{font-size:22px;flex-shrink:0;line-height:1.2;}
  #menuAiPanel .mai-insight-text{font-size:13px;line-height:1.7;color:#C8BFB2;}
  #menuAiPanel .mai-insight-text strong{color:#F2EDE4;}
  #menuAiPanel .mai-row{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-bottom:14px;}
  @media(max-width:640px){#menuAiPanel .mai-row{grid-template-columns:1fr;}}
  #menuAiPanel .mai-card{background:#100D07;border-radius:8px;padding:14px;}
  #menuAiPanel .mai-card-title{font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:#8A8278;font-weight:700;margin-bottom:10px;}
  #menuAiPanel .mai-pill{display:inline-block;font-size:11px;font-weight:600;padding:3px 9px;border-radius:99px;margin:3px 3px 0 0;}
  #menuAiPanel .mai-pill-red{background:rgba(217,95,95,.12);color:#D95F5F;}
  #menuAiPanel .mai-pill-yellow{background:rgba(212,145,58,.12);color:#D4913A;}
  #menuAiPanel .mai-pill-green{background:rgba(61,191,130,.12);color:#3DBF82;}
  #menuAiPanel .mai-pill-blue{background:rgba(201,169,110,.12);color:#C9A96E;}
  #menuAiPanel .mai-items{list-style:none;padding:0;margin:0;}
  #menuAiPanel .mai-items li{display:flex;align-items:flex-start;gap:8px;padding:7px 0;border-bottom:1px solid rgba(201,169,110,.10);font-size:13px;color:#8A8278;line-height:1.4;}
  #menuAiPanel .mai-items li:last-child{border-bottom:none;}
  #menuAiPanel .mai-items li .emoji{font-size:16px;flex-shrink:0;width:22px;}
  #menuAiPanel .mai-items li .label{flex:1;color:#C8BFB2;}
  #menuAiPanel .mai-items li .meta{font-size:11px;color:#8A8278;}
  #menuAiPanel .mai-low-stock{background:rgba(217,95,95,.07);border:1px solid rgba(217,95,95,.2);border-radius:8px;padding:10px 14px;margin-top:12px;font-size:13px;color:#D95F5F;display:flex;gap:8px;align-items:flex-start;}
  #menuAiPanel .mai-allergen-check{margin-top:14px;padding-top:14px;border-top:1px solid rgba(201,169,110,.12);}
  #menuAiPanel .mai-check-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;}
  #menuAiPanel .mai-select,#menuAiPanel .mai-input{background:#100D07;border:1px solid rgba(201,169,110,.18);border-radius:8px;color:#F2EDE4;font-size:13px;padding:7px 10px;outline:none;min-width:120px;}
  #menuAiPanel .mai-select:focus,#menuAiPanel .mai-input:focus{border-color:#C9A96E;}
  #menuAiPanel .mai-check-btn{background:#C9A96E;color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:600;padding:7px 16px;cursor:pointer;transition:opacity .15s;}
  #menuAiPanel .mai-check-btn:hover{opacity:.85;}
  #menuAiPanel .mai-check-result{margin-top:10px;font-size:13px;border-radius:8px;padding:10px 14px;line-height:1.5;}
  #menuAiPanel .mai-check-ok{background:rgba(61,191,130,.08);border:1px solid rgba(61,191,130,.2);color:#3DBF82;}
  #menuAiPanel .mai-check-warn{background:rgba(217,95,95,.08);border:1px solid rgba(217,95,95,.2);color:#D95F5F;}
  #menuAiPanel .mai-footer{padding:10px 20px 14px;font-size:11px;color:#8A8278;border-top:1px solid rgba(201,169,110,.10);display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;}
  `;

  function injectStyle() {
    if (document.getElementById("menuAiStyle")) return;
    const s = document.createElement("style");
    s.id = "menuAiStyle";
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ── Rendering ─────────────────────────────────────────────────────────────
  function allergenPillClass(a) {
    if (a.toLowerCase().includes("dairy") || a.toLowerCase().includes("egg")) return "mai-pill-yellow";
    if (a.toLowerCase().includes("gluten"))  return "mai-pill-red";
    if (a.toLowerCase().includes("cross"))   return "mai-pill-red";
    return "mai-pill-blue";
  }

  function renderPanel(data, allItems) {
    const container = document.getElementById("menuAiPanel");
    if (!container) return;
    data.relevantItems = Array.isArray(data.relevantItems) ? data.relevantItems : [];
    data.topSellers = Array.isArray(data.topSellers) ? data.topSellers : [];
    data.allergenSummary = Array.isArray(data.allergenSummary) ? data.allergenSummary : [];
    data.lowStockAlerts = Array.isArray(data.lowStockAlerts) ? data.lowStockAlerts : [];
    allItems = Array.isArray(allItems) ? allItems : [];

    const sourceLabel = data.source === "mongodb"
      ? "🟢 MongoDB"
      : "🟡 In-memory seed (set MONGODB_URI to connect)";

    const lowStockHtml = data.lowStockAlerts.length
      ? `<div class="mai-low-stock"><span>⚠</span><span><strong>Low stock:</strong> ${data.lowStockAlerts.map(esc).join(", ")} — inform kitchen and trigger restock.</span></div>`
      : "";

    const relevantItemsHtml = data.relevantItems.slice(0, 6).map(item => `
      <li>
        <span class="emoji">${esc(item.emoji)}</span>
        <span class="label"><strong>${esc(item.name)}</strong><br>
          ${(Array.isArray(item.allergens) ? item.allergens : []).map(a => `<span class="mai-pill ${allergenPillClass(a)}">${esc(a)}</span>`).join("")}
        </span>
        <span class="meta">${esc(item.dailySales)} orders/day</span>
      </li>`).join("");

    const topSellersHtml = data.topSellers.map(item => `
      <li>
        <span class="emoji">${esc(item.emoji)}</span>
        <span class="label">${esc(item.name)}</span>
        <span class="meta">R${esc(item.price)} · ${esc(item.dailySales)}/day</span>
      </li>`).join("");

    const allergenPillsHtml = data.allergenSummary.map(a =>
      `<span class="mai-pill ${allergenPillClass(a)}">${esc(a)}</span>`
    ).join("");

    const itemOptions = allItems.map(i =>
      `<option value="${esc(i.id)}">${esc(i.emoji)} ${esc(i.name)}</option>`
    ).join("");

    container.innerHTML = `
      <div class="mai-header">
        <div class="mai-title">🤖 <span>Food Intelligence &amp; AI Safety</span> <span class="mai-badge">Active</span></div>
        <div class="mai-source">${esc(sourceLabel)}</div>
      </div>
      <div class="mai-body">
        <div class="mai-insight">
          <div class="mai-insight-icon">🧠</div>
          <div class="mai-insight-text"><strong>AI Recommendation:</strong> ${esc(data.aiInsight)}</div>
        </div>
        <div class="mai-row">
          <div class="mai-card">
            <div class="mai-card-title">📋 Your Relevant Menu Items (${data.relevantItems.length})</div>
            <ul class="mai-items">${relevantItemsHtml || "<li>No specific items for this role.</li>"}</ul>
          </div>
          <div class="mai-card">
            <div class="mai-card-title">🔥 Top Sellers Today</div>
            <ul class="mai-items">${topSellersHtml}</ul>
            <div class="mai-card-title" style="margin-top:14px;">⚠ Active Allergens</div>
            <div style="margin-top:6px;">${allergenPillsHtml}</div>
            ${lowStockHtml}
          </div>
        </div>
        <div class="mai-allergen-check">
          <div class="mai-card-title">🔍 Allergen Conflict Checker</div>
          <div class="mai-check-row">
            <select class="mai-select" id="maiItemSelect">${itemOptions}</select>
            <input class="mai-input" id="maiAllergyInput" type="text" placeholder="e.g. dairy, gluten, egg" style="flex:1;" />
            <button class="mai-check-btn" id="maiCheckBtn">Check</button>
          </div>
          <div id="maiCheckResult"></div>
        </div>
      </div>
      <div class="mai-footer">
        <span>FoodieBar Food Intelligence · ${esc(data.totalMenuItems)} menu items in database</span>
        <span>Powered by MongoDB + AI Rules Engine</span>
      </div>
    `;

    // Allergen check interaction
    document.getElementById("maiCheckBtn").addEventListener("click", async function () {
      const itemId     = document.getElementById("maiItemSelect").value;
      const allergyTag = document.getElementById("maiAllergyInput").value.trim().toLowerCase();
      const resultEl   = document.getElementById("maiCheckResult");
      if (!allergyTag) { resultEl.innerHTML = ""; return; }
      resultEl.textContent = "Checking…";
      try {
        const r = await fetch("/api/ai/allergen-check", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId, allergyTag })
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || r.status);
        resultEl.innerHTML = `<div class="mai-check-result ${d.conflict ? "mai-check-warn" : "mai-check-ok"}">${d.conflict ? "⚠" : "✅"} <strong>${esc(d.aiSuggestion)}</strong></div>`;
      } catch (err) {
        resultEl.innerHTML = `<div class="mai-check-result mai-check-warn">⚠ Check failed: ${esc(err.message)}</div>`;
      }
    });
  }

  // ── Bootstrap ─────────────────────────────────────────────────────────────
  async function init() {
    injectStyle();
    const container = document.getElementById("menuAiPanel");
    if (!container) return;
    container.innerHTML = `<div style="padding:20px;color:#8A8278;font-size:13px;">🔄 Loading food intelligence data…</div>`;

    try {
      const [insightRes, itemsRes] = await Promise.all([
        fetch("/api/ai/food-insights",  { cache: "no-store", credentials: "same-origin" }),
        fetch("/api/menu/items",        { cache: "no-store", credentials: "same-origin" })
      ]);
      if (!insightRes.ok || !itemsRes.ok) throw new Error("API error");
      const insightData = await insightRes.json();
      const itemsData   = await itemsRes.json();
      renderPanel(insightData, itemsData.items || []);
    } catch (err) {
      const container2 = document.getElementById("menuAiPanel");
      if (container2) container2.innerHTML = `<div style="padding:20px;color:#D95F5F;font-size:13px;">⚠ Food intelligence unavailable: ${esc(err.message)}</div>`;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
}());
