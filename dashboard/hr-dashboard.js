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

  async function loadStaff() {
    var tbody = byId('staffBody');
    try {
      var r = await fetch('/api/secure/staff',{cache:'no-store',credentials:'same-origin'});
      if (!r.ok) throw new Error(r.status);
      var d = await r.json();
      var list = Array.isArray(d.staffList) ? d.staffList : [];
      var sals   = ['R 6,200','R 8,400','R 5,800','R 7,100','R 6,600','R 9,000','R 5,400','R 6,800','R 7,500','R 6,000'];
      var shifts  = ['Day','Evening','Night','Day','Evening'];
      if (!tbody) return;
      if (!list.length) { tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">No staff.</td></tr>'; return; }
      tbody.innerHTML = list.map(function(s,i){
        return '<tr><td>'+esc(s.name||'—')+'</td><td style="color:var(--muted);">'+esc(s.role||'—')+'</td><td style="color:var(--muted);">'+shifts[i%shifts.length]+'</td><td style="font-family:var(--mono);">'+sals[i%sals.length]+'</td></tr>';
      }).join('');
      var hc = byId('kpiHeadcount'); if (hc) hc.textContent = list.length;
    } catch(_) {
      if (tbody) tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">Unavailable.</td></tr>';
    }
  }

  async function hydrateAI() {
    var btn = byId('aiTrigger');
    setAiStatus('Checking','warn');
    try {
      var sr = await fetch('/api/ai/status',{cache:'no-store',credentials:'same-origin'});
      var s  = await sr.json();
      if (!s.allowed)    { setAiStatus('Restricted','off'); setAiResponse('AI not enabled for this role.'); if (btn) btn.disabled=true; return; }
      if (!s.configured) { setAiStatus('Setup Needed','warn'); setAiResponse('Azure OpenAI not configured.'); if (btn) btn.disabled=true; return; }
      setAiStatus('Live','live');
      if (btn) {
        btn.onclick = function () {
          btn.disabled = true;
          setAiResponse('Generating insight\u2026');
          fetch('/api/ai/role-insight',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'hr'})})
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
  function renderDeptChart() {
    var ctx = byId('deptChart');
    if (!ctx || !window.Chart) return;
    var T = {gold:'#C98B3E',muted:'#7A6858',grid:'rgba(195,135,58,0.08)'};
    new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Kitchen','Floor Staff','Cleaners','Bar','Management','HR / IT'],
        datasets: [{
          label: 'Headcount',
          data: [6, 5, 4, 2, 2, 2],
          backgroundColor: T.gold+'cc',
          borderRadius: 5,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: 'y',
        plugins: {legend:{display:false}},
        scales: {
          x: {ticks:{color:T.muted,stepSize:1}, grid:{color:T.grid}},
          y: {ticks:{color:T.muted}, grid:{display:false}}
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
    renderDeptChart();
    await loadStaff();

    await hydrateAI();
  }
  init();
}());
