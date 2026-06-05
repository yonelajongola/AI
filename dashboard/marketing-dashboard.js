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

  function renderCampaignChart() {
    var ctx = byId('campaignChart');
    if (!ctx || !window.Chart) return;
    var T2 = {gold:'#C98B3E',green:'#2D8C5A',muted:'#7A6858',grid:'rgba(195,135,58,0.08)'};
    new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Instagram','Facebook','Email','Google','Walk-in'],
        datasets: [
          {label:'Impressions',data:[4200,2100,1800,680,460],backgroundColor:T2.gold+'cc',borderRadius:6},
          {label:'Reservations',data:[62,38,24,10,8],backgroundColor:T2.green+'cc',borderRadius:6,yAxisID:'y2'}
        ]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        plugins:{legend:{position:'bottom',labels:{color:T2.muted,usePointStyle:true,boxWidth:8,font:{size:10}}}},
        scales:{
          x:{ticks:{color:T2.muted},grid:{display:false}},
          y:{ticks:{color:T2.muted,callback:function(v){return v>=1000?(v/1000).toFixed(1)+'k':v;}},grid:{color:T2.grid}},
          y2:{position:'right',ticks:{color:T2.muted},grid:{display:false}}
        }
      }
    });
  }

  function renderReviewChart() {
    var ctx = byId('reviewChart');
    if (!ctx || !window.Chart) return;
    var T = {gold:'#C98B3E',green:'#2D8C5A',muted:'#7A6858',grid:'rgba(195,135,58,0.08)'};
    new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Google','TripAdvisor','Facebook','Yelp'],
        datasets: [{
          label: 'Avg Rating',
          data: [4.7, 4.5, 4.3, 4.6],
          backgroundColor: T.gold+'cc',
          borderRadius: 5,
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false, indexAxis: 'y',
        plugins: {legend:{display:false}},
        scales: {
          x: {min:3, max:5, ticks:{color:T.muted}, grid:{color:T.grid}},
          y: {ticks:{color:T.muted}, grid:{display:false}}
        }
      }
    });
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
          fetch('/api/ai/role-insight',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({role:'marketing'})})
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
  async function init() {
    if (window.ForkAuth && typeof _session !== 'undefined' && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }
    updateHeaderMeta();
    startClock();
    initControlBar();
    renderCampaignChart();
    renderReviewChart();

    await hydrateAI();
  }
  init();
}());
