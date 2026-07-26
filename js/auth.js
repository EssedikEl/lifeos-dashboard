// js/auth.js
// Requires the supabase-js CDN script loaded BEFORE this file:
//   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
//
// This file creates the Supabase client (used by both auth AND by
// supabase.js's load()/save()), shows/hides the login screen, and calls
// bootstrapApplication() only after a real login is confirmed.

const AUTH_SUPABASE_URL = "https://oguqqjxsejcqgavcokkk.supabase.co";
const AUTH_SUPABASE_ANON_KEY = "sb_publishable_wZ7vl-OIv0jvFb2Qguat_g_13MDdVdV";

// Global client — supabase.js reads window.sbClient and window.currentUserId
window.sbClient = window.supabase.createClient(AUTH_SUPABASE_URL, AUTH_SUPABASE_ANON_KEY);
window.currentUserId = null;

function showLoginScreen(errorMsg) {
  const overlay = document.getElementById('login-overlay');
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  if (overlay) overlay.style.display = 'flex';
  if (app) app.style.display = 'none';
  if (nav) nav.style.display = 'none';

  const errEl = document.getElementById('login-error');
  if (errEl) errEl.textContent = errorMsg || '';
}

function showApp() {
  const overlay = document.getElementById('login-overlay');
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  if (overlay) overlay.style.display = 'none';
  if (app) app.style.display = '';
  if (nav) nav.style.display = '';
}

async function handleLoginSubmit() {
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;

  if (!email || !password) {
    showLoginScreen('Please enter both email and password.');
    return;
  }

  const btn = document.getElementById('login-submit-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Signing in...'; }

  const { data, error } = await window.sbClient.auth.signInWithPassword({ email, password });

  if (btn) { btn.disabled = false; btn.textContent = 'Sign In'; }

  if (error) {
    showLoginScreen('❌ ' + error.message);
    return;
  }

  window.currentUserId = data.user.id;
  showApp();

  if (typeof bootstrapApplication === 'function') {
    bootstrapApplication();
  }
}

async function signOutLifeOS() {
  await window.sbClient.auth.signOut();
  window.currentUserId = null;
  location.reload();
}

// On page load: check for an existing session (so you don't have to log in
// every single time) before deciding whether to show the login screen.
(async function initAuth() {
  const { data: { session } } = await window.sbClient.auth.getSession();

  if (session && session.user) {
    window.currentUserId = session.user.id;
    showApp();
    if (typeof bootstrapApplication === 'function') {
      bootstrapApplication();
    }
  } else {
    showLoginScreen();
  }

  // Optional: if the session expires or you sign out in another tab,
  // bounce back to the login screen instead of leaving a broken app open.
  window.sbClient.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      showLoginScreen();
    }
  });
})();
