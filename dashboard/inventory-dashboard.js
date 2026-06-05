(function () {
  'use strict';
  function byId(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function startClock() {
    var el = byId('pageClock');
    function tick() { if (el) el.textContent = new Date().toLocaleTimeString('en-ZA',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}); }
    tick(); setInterval(tick, 1000);
  }
  function updateHeaderMeta() {
    var el = byId('hdrMeta');
    if (!el) return;
    var s = window.__BOOTSTRAP_SESSION__ || {};
    var h = new Date().getHours();
    var shift = h>=6&&h<14?'Day':h>=14&&h<22?'Evening':'Night';
    el.textContent = (s.email||'') + ' \xb7 ' + shift + ' Shift \xb7 ' + new Date().toLocaleDateString('en-ZA',{weekday:'long',day:'numeric',month:'short'});
  }
  function setAiStatus(label, tone) {
    var el = byId('aiStatus');
    if (!el) return;
    el.innerHTML = '<span class="ai-dot"></span>' + esc(label);
    el.className = 'ai-st' + (tone ? ' '+tone : '');
  }
  function setAiResponse(msg) { var el = byId('aiResponse'); if (el) el.textContent = msg; }

  async function hydrateAI() {
    var btn = byId('aiTrigger');
    setAiStatus('Checking','warn');
    try {
      var sr = await fetch('/api/ai/status',{cache:'no-store',credentials:'same-origin'});
      var s  = await sr.json();
      if (!s.allowed)    { setAiStatus('Restricted','off'); setAiResponse('AI not enabled for this role.'); if (btn) btn.disabled=true; return; }
      if (!s.configured) { setAiStatus('Setup Needed','warn'); setAiResponse('Azure OpenAI not configured.'); if (btn) btn.disabled=true; return; }
      setAiStatus('Connected','live');
      if (btn) {
        btn.onclick = function () {
          btn.disabled = true;
          setAiResponse('Generating insight\u2026');
          fetch('/api/ai/role-insight',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'inventory'})})
            .then(function(r){return r.json();})
            .then(function(d){ setAiResponse(d.content||'No insight returned.'); })
            .catch(function(e){ setAiResponse(String(e.message||e)); })
            .finally(function(){ btn.disabled=false; });
        };
      }
      setAiResponse('Ready. Click the button for an AI-powered role briefing.');
    } catch(err) {
      setAiStatus('Offline','off');
      setAiResponse('Azure OpenAI unavailable: '+String(err.message||err));
    }
  }
  function initControlBar() {
    var ts = byId('lastRefreshed');
    function stamp() { if (ts) ts.textContent='Last refreshed: '+new Date().toLocaleTimeString(); }
    function doRefresh() { if (ts) ts.textContent='Refreshing\u2026'; setTimeout(stamp,600); }
    ['refreshHdrBtn','refreshBtn','refreshDataBtn'].forEach(function(id){
      var b = byId(id); if (b) b.addEventListener('click', doRefresh);
    });
    stamp();
  }
  function renderStockCatChart() {
    var ctx = byId('stockCatChart');
    if (!ctx || !window.Chart) return;
    var T = {gold:'#C98B3E',green:'#2D8C5A',amber:'#D07530',muted:'#7A6858',grid:'rgba(195,135,58,0.08)'};
    new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Proteins','Vegetables','Dairy','Dry Goods','Beverages','Chemicals'],
        datasets: [{
          label: 'Value (R)',
          data: [8400, 3200, 2100, 5600, 4300, 1800],
          backgroundColor: [T.gold+'cc',T.green+'cc',T.amber+'cc',T.gold+'88',T.green+'88',T.amber+'66'],
          borderRadius: 5,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {legend:{display:false}},
        scales: {
          x: {ticks:{color:T.muted,font:{size:9}}, grid:{display:false}},
          y: {ticks:{color:T.muted,callback:function(v){return 'R '+v.toLocaleString();}}, grid:{color:T.grid}}
        }
      }
    });
  }
  async function init() {
    if (window.ForkAuth && typeof _session !== 'undefined' && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }
    updateHeaderMeta();
    startClock();
    initControlBar();
    renderStockCatChart();

    await hydrateAI();
  }
  init();
}());
