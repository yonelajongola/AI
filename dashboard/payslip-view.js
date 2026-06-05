(function () {
  function byId(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeTone(value) {
    return /^[a-z0-9_-]+$/i.test(String(value || "")) ? String(value || "") : "";
  }

  function row(label, value, tone) {
    return [
      '<div class="payslip-row">',
      '<span class="payslip-label">' + esc(label) + '</span>',
      '<span class="payslip-value ' + safeTone(tone) + '">' + esc(value) + '</span>',
      '</div>'
    ].join('');
  }

  function renderPairs(targetId, pairs) {
    var target = byId(targetId);
    if (!target) return;
    target.innerHTML = pairs.map(function (pair) {
      return row(pair.label, pair.value, pair.tone);
    }).join('');
  }

  function showError(message) {
    var card = byId('payslipCard');
    if (!card) return;
    card.innerHTML = '<section class="payslip-section"><h3>Unable To Load Payslip</h3><p class="summary-text">' + esc(message) + '</p></section>';
  }

  function showAuthError(message) {
    var errorBox = byId('payslipAuthError');
    if (!errorBox) return;
    errorBox.textContent = message || 'A valid payslip auth code is required.';
    errorBox.classList.add('visible');
  }

  function hideAuthError() {
    var errorBox = byId('payslipAuthError');
    if (!errorBox) return;
    errorBox.classList.remove('visible');
  }

  async function loadPayslip(authCode) {
    var params = new URLSearchParams(window.location.search);
    var empId = params.get('empId');
    if (!empId) {
      showError('Missing empId in URL. Open payslip from dashboard table.');
      return;
    }

    var response = await fetch('/api/payslip/view-data?empId=' + encodeURIComponent(empId) + '&authCode=' + encodeURIComponent(authCode || ''), {
      cache: 'no-store',
      credentials: 'same-origin'
    });

    if (!response.ok) {
      var message = 'Request failed with status ' + response.status;
      try {
        var errorPayload = await response.json();
        if (errorPayload && errorPayload.error) {
          message = errorPayload.error;
        }
      } catch (_error) {
      }
      throw new Error(message);
    }

    var payload = await response.json();
    var p = payload.payslip;

    byId('payslipMonth').textContent = 'Employee Payslip - ' + p.monthLabel;
    byId('payslipPeriodBadge').textContent = p.monthLabel;
    byId('payslipEmployeeName').textContent = p.employee.name;
    byId('payslipEmployeeId').textContent = p.employee.empId;
    byId('payslipDepartment').textContent = p.employee.department;

    renderPairs('employeeDetails', [
      { label: 'Employee ID', value: p.employee.empId },
      { label: 'Name', value: p.employee.name },
      { label: 'Email', value: p.employee.email },
      { label: 'Role', value: p.employee.role },
      { label: 'Department', value: p.employee.department },
      { label: 'Shift', value: p.employee.shift }
    ]);

    renderPairs('earningsDetails', [
      { label: 'Basic Salary', value: p.earnings.basicSalary },
      { label: 'Overtime Hours', value: p.earnings.overtimeHours },
      { label: 'Overtime Rate', value: p.earnings.overtimeRate },
      { label: 'Overtime Pay', value: p.earnings.overtimePay },
      { label: 'Bonus', value: p.earnings.bonus },
      { label: 'Gross Salary', value: p.earnings.grossSalary }
    ]);

    renderPairs('deductionsDetails', [
      { label: 'PAYE (10%)', value: p.deductions.paye, tone: 'bad' },
      { label: 'UIF (1%)', value: p.deductions.uif, tone: 'bad' },
      { label: 'Total Deductions', value: p.deductions.totalDeductions, tone: 'bad' }
    ]);

    byId('netPayValue').textContent = p.netPay;

    renderPairs('paymentDetails', [
      { label: 'Payment Method', value: p.payment.method },
      { label: 'Payment Date', value: p.payment.date }
    ]);

    byId('payslipNotes').textContent = p.notes;
    byId('payslipContent').hidden = false;
    byId('printPayslipBtn').disabled = false;
  }

  async function fetchPayslipAuthCode(empId) {
    var response = await fetch('/api/payslip/auth-code?empId=' + encodeURIComponent(empId), {
      cache: 'no-store',
      credentials: 'same-origin'
    });

    if (!response.ok) {
      var message = 'Unable to get payslip auth code.';
      try {
        var payload = await response.json();
        if (payload && payload.error) {
          message = payload.error;
        }
      } catch (_error) {
      }
      throw new Error(message);
    }

    var body = await response.json();
    return String(body.authCode || '').trim();
  }

  function setupPrint() {
    var btn = byId('printPayslipBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (btn.disabled) {
        return;
      }
      window.print();
    });
  }

  function setupAuthForm() {
    var form = byId('payslipAuthForm');
    var input = byId('payslipAuthCodeInput');
    if (!form || !input) return;

    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      hideAuthError();

      var authCode = String(input.value || '').trim();
      if (!authCode) {
        showAuthError('Enter the employee ID auth code to continue.');
        return;
      }

      try {
        await loadPayslip(authCode);
        byId('payslipAuthPanel').hidden = true;
      } catch (error) {
        byId('payslipContent').hidden = true;
        byId('printPayslipBtn').disabled = true;
        showAuthError(String(error.message || error));
      }
    });
  }

  async function init() {
    if (window.ForkAuth && typeof _session !== 'undefined' && _session) {
      window.ForkAuth.renderLogoutBar(_session);
    }
    setupPrint();
    setupAuthForm();

    var params = new URLSearchParams(window.location.search);
    var empId = params.get('empId');
    if (!empId) {
      showError('Missing empId in URL. Open payslip from dashboard table.');
      return;
    }

    try {
      var authCode = params.get('authCode') || await fetchPayslipAuthCode(empId);
      if (byId('payslipAuthCodeInput')) {
        byId('payslipAuthCodeInput').value = authCode;
      }
      await loadPayslip(authCode);
      byId('payslipAuthPanel').hidden = true;
    } catch (error) {
      byId('payslipContent').hidden = true;
      byId('printPayslipBtn').disabled = true;
      showAuthError(String(error.message || error));
    }
  }

  init();
})();
