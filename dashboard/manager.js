(function () {
  'use strict';

  function byId(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

  var T = {
    gold:'#C9A96E', green:'#2A9052', red:'#C05050', amber:'#D4883A',
    muted:'#7A6E62', grid:'rgba(201,169,110,0.08)', ink:'#F5EDD8'
  };

  var _charts = [];
  function destroyAll() { _charts.forEach(function(c){if(c)c.destroy();}); _charts.length=0; }

  var TABLE_TURNS  = [3.8,4.0,3.9,4.1,4.2,4.3,4.1,4.2,4.4,4.3,4.1,4.2,4.3,4.2];
  var SPEED_MIN    = [44,42,43,41,40,39,40,38,39,38,39,38,37,38];
  var SHIFT_REV    = [12400,13200,11800,13800,14000,13600,14280];
  var LABOUR_COST  = [4200,4400,4100,4600,4700,4500,4800];
  var COMPLAINTS   = [1,2,1,0,1,2,2];
  var UPSELL       = [18,19,18,20,21,20,22];

  function spark(id, data, color) {
    var ctx = byId(id);
    if (!ctx) return;
    _charts.push(new Chart(ctx, {
      type: 'line',
      data: {
        labels: data.map(function(_,i){return i;}),
        datasets: [{ data: data, borderColor: color, backgroundColor: color+'22', fill: true, tension: 0.4, borderWidth: 1.5, pointRadius: 0 }]
      },
      options: {
        responsive:true, maintainAspectRatio:false, animation:false,
        plugins:{ legend:{display:false}, tooltip:{enabled:false} },
        scales:{ x:{display:false}, y:{display:false} }
      }
    }));
  }

  function renderSparklines() {
    spark('sparkTables',    TABLE_TURNS, T.gold);
    spark('sparkSpeed',     SPEED_MIN,   T.green);
    spark('sparkRev',       SHIFT_REV,   T.green);
    spark('sparkLabour',    LABOUR_COST, T.red);
    spark('sparkComplaints',COMPLAINTS,  T.amber);
    spark('sparkUpsell',    UPSELL,      T.gold);
  }

  function renderRevenueHour() {
    var ctx = byId('revenueHourChart');
    if (!ctx) return;
    var labels = ['06','07','08','09','10','11','12','13','14','15','16','17','18','19','20','21','22'];
    var data   = [220,280,420,580,760,880,1100,920,640,720,840,1080,1340,1620,1800,1680,940];
    _charts.push(new Chart(ctx, {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [{
          label: 'Revenue (R)',
          data: data,
          backgroundColor: data.map(function(v) {
            return v >= 1600 ? T.green+'cc' : v >= 1000 ? T.gold+'cc' : T.muted+'66';
          }),
          borderRadius: 4
        }]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{display:false}, tooltip:{ callbacks:{ label: function(c){ return 'R'+c.parsed.y; } } } },
        scales:{
          x:{ ticks:{color:T.muted}, grid:{display:false} },
          y:{ ticks:{color:T.muted, callback:function(v){return 'R'+v;}}, grid:{color:T.grid} }
        }
      }
    }));
  }

  function renderTableTurn() {
    var ctx = byId('tableTurnChart');
    if (!ctx) return;
    _charts.push(new Chart(ctx, {
      type: 'line',
      data: {
        labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
        datasets: [
          { label: 'Turns', data: TABLE_TURNS.slice(-7), borderColor: T.gold, backgroundColor: T.gold+'22', fill: true, tension: 0.35, borderWidth: 2, pointRadius: 3 },
          { label: 'Target', data: Array(7).fill(4.0), borderColor: T.muted, borderDash:[4,3], borderWidth: 1, pointRadius: 0 }
        ]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{ position:'bottom', labels:{ color:T.muted, usePointStyle:true, boxWidth:8, font:{size:10} } } },
        scales:{
          x:{ ticks:{color:T.muted}, grid:{color:T.grid} },
          y:{ min:3, ticks:{color:T.muted}, grid:{color:T.grid} }
        }
      }
    }));
  }

  function renderSpeed() {
    var ctx = byId('speedChart');
    if (!ctx) return;
    _charts.push(new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Day','Evening','Night'],
        datasets: [{ data: [40,38,45], backgroundColor: [T.green, T.gold, T.amber], borderRadius: 8 }]
      },
      options: {
        responsive:true, maintainAspectRatio:false,
        plugins:{ legend:{display:false}, tooltip:{ callbacks:{ label: function(c){ return c.parsed.y+' min'; } } } },
        scales:{
          x:{ ticks:{color:T.muted}, grid:{display:false} },
          y:{ min:30, ticks:{color:T.muted, callback:function(v){return v+'m';}}, grid:{color:T.grid} }
        }
      }
    }));
  }

  function renderUpsell() {
    var ctx = byId('upsellChart');
    if (!ctx) return;
    _charts.push(new Chart(ctx, {
      type: 'bar',
      data: {
        labels: ['Thabo','Naledi','Sipho','Lindiwe','Bongani'],
        datasets: [{ data: [32,28,24,19,14], backgroundColor: [T.green, T.gold, T.gold+'aa', T.amber, T.muted], borderRadius: 6 }]
      },
      options: {
        responsive:true, maintainAspectRatio:false, indexAxis:'y',
        plugins:{ legend:{display:false}, tooltip:{ callbacks:{ label:function(c){return c.parsed.x+'%';} } } },
        scales:{
          x:{ min:0, max:40, ticks:{color:T.muted, callback:function(v){return v+'%';}}, grid:{color:T.grid} },
          y:{ ticks:{color:T.muted}, grid:{display:false} }
        }
      }
    }));
  }

  function startClock() {
    var el = byId('mgrClock');
    function tick() { if(el) el.textContent = new Date().toLocaleTimeString('en-ZA',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}); }
    tick(); setInterval(tick, 1000);
  }

  function updateHeaderMeta() {
    var el = byId('mgrHeaderMeta');
    if (!el) return;
    var s = window.__BOOTSTRAP_SESSION__ || {};
    var h = new Date().getHours();
    var shift = h>=6&&h<14?'Day':h>=14&&h<22?'Evening':'Night';
    el.textContent = (s.email||'') + ' · ' + shift + ' Shift · ' + new Date().toLocaleDateString('en-ZA',{weekday:'long',day:'numeric',month:'short'});
  }

  function setAiStatus(label, tone) {
    var el = byId('mgrAiStatus');
    if (!el) return;
    el.innerHTML = '<span class="m-ai-dot"></span>' + esc(label);
    el.className = 'm-ai-status' + (tone ? ' '+tone : '');
  }
  function setAiResponse(msg) { var el=byId('mgrAiResponse'); if(el) el.textContent=msg; }

  function buildPayload() {
    return {
      shift: (byId('shiftSlicer')&&byId('shiftSlicer').value)||'evening',
      metrics: {
        tablesTurned: 4.2, serviceSpeedMin: 38,
        shiftRevenue: 14280, labourCost: 4800,
        complaints: 2, upsellRate: 22
      }
    };
  }

  async function hydrateAI() {
    var btn = byId('mgrAiTrigger');
    var exp = byId('mgrHandoffExportBtn');
    setAiStatus('Checking','warn');
    try {
      var sr = await fetch('/api/ai/status',{cache:'no-store',credentials:'same-origin'});
      var s  = await sr.json();
      if (!s.allowed) { setAiStatus('Restricted','off'); setAiResponse('AI not enabled for this role.'); [btn,exp].forEach(function(b){if(b)b.disabled=true;}); return; }
      if (!s.configured) { setAiStatus('Setup Needed','warn'); setAiResponse('Azure OpenAI not configured.'); [btn,exp].forEach(function(b){if(b)b.disabled=true;}); return; }
      setAiStatus('Connected','live');
      if (btn) {
        btn.onclick = function () {
          btn.disabled=true;
          setAiResponse('Generating shift insight…');
          fetch('/api/ai/role-insight',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(buildPayload())})
            .then(function(r){return r.json();})
            .then(function(d){ setAiResponse(d.content||'No insight returned.'); })
            .catch(function(e){ setAiResponse(String(e.message||e)); })
            .finally(function(){ btn.disabled=false; });
        };
      }
      if (exp) {
        exp.onclick = function () {
          var stamp = new Date().toISOString().slice(0,10);
          var blob  = new Blob([JSON.stringify(buildPayload(),null,2)],{type:'application/json'});
          var url   = URL.createObjectURL(blob);
          var a     = document.createElement('a');
          a.href=url; a.download='mgr-handoff-'+stamp+'.json';
          document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        };
      }
      setAiResponse('Shift active. Click "Generate Shift Insight" for an AI-powered floor briefing.');
    } catch(err) {
      setAiStatus('Offline','off');
      setAiResponse('Azure OpenAI unavailable: '+String(err.message||err));
    }
  }

  function initTaskInput() {
    var inp = byId('taskInput');
    var list = byId('taskList');
    if (!inp||!list) return;
    inp.addEventListener('keydown', function(e) {
      if (e.key !== 'Enter') return;
      var txt = inp.value.trim();
      if (!txt) return;
      var item = document.createElement('div');
      item.className = 'm-task-item';
      item.innerHTML = '<div class="m-task-dot" style="background:var(--gold);"></div><div><div class="m-task-text">'+esc(txt)+'</div><div class="m-task-meta">Added just now</div></div>';
      list.appendChild(item);
      inp.value = '';
    });
  }

  async function loadStaff() {
    var tbody = byId('staffTableBody');
    var sub   = byId('mgrStaffSub');
    var meta  = byId('mgrActiveShiftMeta');
    try {
      var r = await fetch('/api/dashboard/view',{cache:'no-store',credentials:'same-origin'});
      if (!r.ok) throw new Error(r.status);
      var d = await r.json();
      var list = d && d.dashboard && Array.isArray(d.dashboard.employeeRows) ? d.dashboard.employeeRows : [];
      var floorRoles = ['waiter','supervisor','manager','assistant manager'];
      var floor = list.filter(function(s){ return floorRoles.includes((s.Role||'').toLowerCase()); });
      if (sub) sub.textContent = floor.length + ' floor staff loaded';
      if (meta) meta.textContent = '14:00 – 22:00 · ' + floor.length + ' staff on shift';
      if (tbody) {
        if (!floor.length) { tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">No floor staff found.</td></tr>'; return; }
        var statuses = ['On Floor','On Floor','On Break','On Floor','Off Duty'];
        tbody.innerHTML = floor.slice(0,8).map(function(s,i){
          var st = statuses[i%statuses.length];
          var cls = st==='On Floor'?'chip-on':st==='On Break'?'chip-brk':'chip-off';
          return '<tr><td>'+esc(s.Name||'—')+'</td><td style="color:var(--muted);">'+esc(s.Role||'—')+'</td><td style="color:var(--muted);">'+esc(s.Shift||'Evening')+'</td><td><span class="m-status-chip '+cls+'">'+esc(st)+'</span></td></tr>';
        }).join('');
      }
    } catch(_) {
      if (tbody) tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">Staff data unavailable.</td></tr>';
      if (sub) sub.textContent = 'Could not load staff';
    }
  }

  function initControlBar() {
    var ts = byId('mgrLastRefreshed');
    function stamp() { if(ts) ts.textContent='Last refreshed: '+new Date().toLocaleTimeString(); }
    function doRefresh() { if(ts) ts.textContent='Refreshing…'; setTimeout(stamp,600); }
    ['mgrRefreshHeaderBtn','mgrRefreshBtn','mgrRefreshDataBtn'].forEach(function(id){
      var b=byId(id); if(b) b.addEventListener('click',doRefresh);
    });
    var ex = byId('mgrExportBtn');
    if (ex) ex.addEventListener('click',function(){
      alert('Export: generates a shift P&L summary PDF/Excel.');
    });
    ['mgrHandoffBtn','mgrHandoffBtn2'].forEach(function(id){
      var b=byId(id); if(b) b.addEventListener('click',function(){ alert('Shift Handoff: submits end-of-shift notes to the next manager.'); });
    });
    var aa = byId('mgrApproveAllBtn');
    if (aa) aa.addEventListener('click',function(){ alert('All floor requests approved.'); byId('requestsPanel').textContent='All requests approved.'; });
    stamp();
  }

  function setChartDefaults() {
    if (!window.Chart) return;
    Chart.defaults.color = T.muted;
    Chart.defaults.font.family = "'Sora', system-ui, sans-serif";
    Chart.defaults.plugins.legend.labels.boxWidth = 10;
  }

  async function init() {
    if (window.ForkAuth && typeof _session!=='undefined' && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }
    updateHeaderMeta();
    startClock();
    destroyAll();
    setChartDefaults();
    renderSparklines();
    renderRevenueHour();
    renderTableTurn();
    renderSpeed();
    renderUpsell();
    initTaskInput();
    initControlBar();
    await loadStaff();
    await hydrateAI();
  }

  init();
}());
