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
  var ROLE_DEPARTMENT_DEFAULTS = {
    'Assistant Manager': 'Management',
    Manager: 'Management',
    Supervisor: 'Operations',
    Waiter: 'Front of House',
    Cashier: 'Front of House',
    Cook: 'Kitchen',
    'Grill Operator': 'Kitchen',
    'Fryer Operator': 'Kitchen',
    Cleaner: 'Support',
    Driver: 'Logistics',
    'Stock Controller': 'Inventory',
    'HR/Admin': 'Admin',
    Marketing: 'Admin',
    'IT Support': 'IT'
  };

  async function loadStaff() {
    var tbody = byId('staffBody');
    try {
      var r = await fetch('/api/dashboard/view',{cache:'no-store',credentials:'same-origin'});
      if (!r.ok) throw new Error(r.status);
      var d = await r.json();
      var list = d && d.dashboard && Array.isArray(d.dashboard.employeeRows) ? d.dashboard.employeeRows : [];
      var shifts  = ['Day','Evening','Night','Day','Evening'];
      if (!tbody) return;
      if (!list.length) { tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">No staff.</td></tr>'; return; }
      tbody.innerHTML = list.map(function(s,i){
        return '<tr><td>'+esc(s.Name||'-')+'</td><td style="color:var(--muted);">'+esc(s.Role||'-')+'</td><td style="color:var(--muted);">'+esc(s.Shift||shifts[i%shifts.length])+'</td><td style="font-family:var(--mono);">'+esc(s['Salary (ZAR)']||'Restricted')+'</td></tr>';
      }).join('');
      var hc = byId('kpiHeadcount'); if (hc) hc.textContent = list.length;
    } catch(_) {
      if (tbody) tbody.innerHTML='<tr><td colspan="4" style="color:var(--muted);text-align:center;">Unavailable.</td></tr>';
    }
  }

  function setStaffFormStatus(message, tone) {
    var el = byId('staffFormStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'form-status' + (tone ? ' ' + tone : '');
  }

  function closeStaffModal() {
    var modal = byId('staffModal');
    if (!modal) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden','true');
  }

  function openStaffModal() {
    var modal = byId('staffModal');
    var form = byId('staffForm');
    if (!modal || !form) return;
    form.reset();
    if (form.elements.employmentType) form.elements.employmentType.value = 'Full-Time';
    if (form.elements.startDate) form.elements.startDate.value = new Date().toISOString().slice(0,10);
    setStaffFormStatus('', '');
    modal.hidden = false;
    modal.setAttribute('aria-hidden','false');
    window.setTimeout(function () {
      if (form.elements.empId) form.elements.empId.focus();
    }, 0);
  }

  function buildStaffPayload(form) {
    return {
      empId: String(form.elements.empId.value || '').trim(),
      firstName: String(form.elements.firstName.value || '').trim(),
      lastName: String(form.elements.lastName.value || '').trim(),
      email: String(form.elements.email.value || '').trim().toLowerCase(),
      role: String(form.elements.role.value || '').trim(),
      department: String(form.elements.department.value || '').trim(),
      salaryZar: String(form.elements.salaryZar.value || '').trim(),
      shift: String(form.elements.shift.value || '').trim(),
      employmentType: String(form.elements.employmentType.value || '').trim(),
      startDate: String(form.elements.startDate.value || '').trim(),
      managerName: String(form.elements.managerName.value || '').trim()
    };
  }

  async function submitStaffForm(event) {
    event.preventDefault();
    var form = byId('staffForm');
    var button = byId('saveStaffBtn');
    if (!form) return;
    if (!form.reportValidity()) return;

    if (button) button.disabled = true;
    setStaffFormStatus('Saving staff record...', '');
    try {
      var response = await fetch('/api/employees/add', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify(buildStaffPayload(form))
      });
      var payload = await response.json().catch(function () { return {}; });
      if (!response.ok) throw new Error(payload.error || payload.detail || 'Unable to add staff.');

      setStaffFormStatus(payload.message || 'Employee added successfully.', 'ok');
      await loadStaff();
      window.setTimeout(closeStaffModal, 650);
    } catch (error) {
      setStaffFormStatus(String(error.message || error), 'err');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function initStaffModal() {
    var addBtn = byId('addStaffBtn');
    var closeBtn = byId('closeStaffModalBtn');
    var cancelBtn = byId('cancelStaffBtn');
    var modal = byId('staffModal');
    var form = byId('staffForm');
    var role = byId('staffRole');
    var department = byId('staffDepartment');

    if (addBtn) addBtn.addEventListener('click', openStaffModal);
    if (closeBtn) closeBtn.addEventListener('click', closeStaffModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeStaffModal);
    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) closeStaffModal();
      });
    }
    if (form) form.addEventListener('submit', submitStaffForm);
    if (role && department) {
      role.addEventListener('change', function () {
        var nextDepartment = ROLE_DEPARTMENT_DEFAULTS[role.value];
        if (nextDepartment) department.value = nextDepartment;
      });
    }
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && modal && !modal.hidden) closeStaffModal();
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
    function doRefresh() {
      if (ts) ts.textContent='Refreshing...';
      loadStaff().finally(stamp);
    }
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
    initStaffModal();
    renderDeptChart();
    await loadStaff();

    await hydrateAI();
  }
  init();
}());
