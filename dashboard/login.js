(function () {
  'use strict';

  var form       = document.getElementById('passwordLoginForm');
  var btnSubmit  = document.getElementById('passwordSignInButton');
  var inputEmail = document.getElementById('loginEmail');
  var inputPw    = document.getElementById('loginPassword');
  var toggleBtn  = document.getElementById('passwordToggle');
  var errorBox   = document.getElementById('loginError');

  /* ── Auto-redirect if already signed in ─────────────────── */
  if (window.__BOOTSTRAP_SESSION__ && window.__BOOTSTRAP_SESSION__.role) {
    window.location.replace('dashboard.html');
    return;
  }

  /* ── ?next= safe redirect ────────────────────────────────── */
  var nextPath = (function () {
    var next = new URLSearchParams(window.location.search).get('next');
    return next && /^\/[^/]/.test(next) ? next : '/dashboard.html';
  })();

  /* ── URL error codes ─────────────────────────────────────── */
  var errorMessages = {
    role_assignment_required : 'Your account is not mapped to an application role yet.',
    email_not_registered     : 'Your email is not in the Foodie Bar employee directory. Contact HR to register.',
    email_claim_required     : 'Sign-in did not include an email claim. Use your staff email account.',
    staff_directory_unavailable: 'Staff directory is temporarily unavailable. Try again shortly.',
  };

  var code = new URLSearchParams(window.location.search).get('error');
  if (code) showError(errorMessages[code] || 'Sign-in did not complete. Please try again.');

  /* ── Error helpers ───────────────────────────────────────── */
  function showError(msg) {
    errorBox.textContent = msg || 'Sign-in failed. Please check your credentials.';
    errorBox.classList.add('visible');
  }

  function clearError() {
    errorBox.classList.remove('visible');
  }

  /* ── Password visibility toggle ──────────────────────────── */
  if (toggleBtn && inputPw) {
    toggleBtn.addEventListener('click', function () {
      var next = inputPw.type === 'password' ? 'text' : 'password';
      inputPw.type = next;
      toggleBtn.textContent = next === 'password' ? 'Show' : 'Hide';
      toggleBtn.setAttribute('aria-label', next === 'password' ? 'Show password' : 'Hide password');
    });
  }

  /* ── Submit ──────────────────────────────────────────────── */
  async function handleSubmit(e) {
    e.preventDefault();
    clearError();

    var email    = String(inputEmail ? inputEmail.value : '').trim().toLowerCase();
    var password = String(inputPw    ? inputPw.value    : '').trim();

    if (!email || !password) {
      showError('Email and password are required.');
      return;
    }

    if (btnSubmit) {
      btnSubmit.disabled    = true;
      btnSubmit.textContent = 'Signing In…';
    }

    try {
      var res  = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email, password, next: nextPath })
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok) throw new Error(data.error || 'Login failed.');
      window.location.replace(data.redirectTo || 'dashboard.html');
    } catch (err) {
      showError(String(err.message || err));
    } finally {
      if (btnSubmit) {
        btnSubmit.disabled    = false;
        btnSubmit.textContent = 'Sign In';
      }
    }
  }

  if (form) form.addEventListener('submit', handleSubmit);

}());
