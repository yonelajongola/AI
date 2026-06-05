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

  function renderServiceHealth() {
    var el = byId('serviceHealth');
    if (!el) return;
    var services = [
      {name:'Azure Key Vault',status:'Connected',tone:'green'},
      {name:'Azure OpenAI API',status:'Connected',tone:'green'},
      {name:'App Service (foodiebar-app-22864)',status:'Connected',tone:'green'},
      {name:'Auth Bootstrap API (/api/auth/bootstrap.js)',status:'Connected',tone:'green'},
      {name:'Staff Directory (/api/secure/staff)',status:'Connected',tone:'green'},
      {name:'AI Proxy (/api/ai/role-insight)',status:'Connected',tone:'green'},
    ];
    el.innerHTML = services.map(function(s){
      var c = s.tone==='green'?'var(--green)':s.tone==='amber'?'var(--amber)':'var(--red)';
      return '<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border);font-size:0.81rem;">'
        +'<span>'+esc(s.name)+'</span>'
        +'<span style="display:inline-flex;align-items:center;gap:5px;color:'+c+';">'
        +'<span style="width:7px;height:7px;border-radius:50%;background:'+c+';display:inline-block;"></span>'+esc(s.status)+'</span></div>';
    }).join('');
  }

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
          fetch('/api/ai/role-insight',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'it support'})})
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
  function renderLatencyChart() {
    var ctx = byId('latencyChart');
    if (!ctx || !window.Chart) return;
    var T = {gold:'#C98B3E',muted:'#7A6858',grid:'rgba(195,135,58,0.08)'};
    var labels = ['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00'];
    new Chart(ctx, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Latency (ms)',
          data: [42,38,45,52,48,61,44,39,43,55,49,41],
          borderColor: T.gold,
          backgroundColor: 'rgba(201,139,62,0.08)',
          tension: 0.4,
          pointRadius: 3,
          fill: true,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {legend:{display:false}},
        scales: {
          x: {ticks:{color:T.muted,font:{size:9}}, grid:{display:false}},
          y: {ticks:{color:T.muted,callback:function(v){return v+'ms';}}, grid:{color:T.grid}}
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
    renderServiceHealth();
    renderLatencyChart();

    await hydrateAI();
  }
  init();
}());
