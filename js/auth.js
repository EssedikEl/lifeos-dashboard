// js/auth.js

const AUTH_SUPABASE_URL = "https://oguqqjxsejcqgavcokkk.supabase.co";
const AUTH_SUPABASE_ANON_KEY = "sb_publishable_wZ7vl-OIv0jvFb2Qguat_g_13MDdVdV";

window.sbClient = window.supabase.createClient(AUTH_SUPABASE_URL, AUTH_SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

window.currentUserId = null;
let isAppInitialized = false;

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

// 1. Explicitly exposed to global scope for HTML onclick attributes
window.handleLoginSubmit = async function() {
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-password');
  
  const email = emailInput ? emailInput.value.trim() : '';
  const password = passwordInput ? passwordInput.value : '';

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
  }
};

window.signOutLifeOS = async function() {
  await window.sbClient.auth.signOut();
  window.currentUserId = null;
  isAppInitialized = false;
  location.reload();
};

async function executeBootstrap() {
  if (isAppInitialized) return;

  if (typeof bootstrapApplication === 'function') {
    isAppInitialized = true;
    try {
      console.log("🚀 Executing bootstrapApplication...");
      await bootstrapApplication();
    } catch (err) {
      console.error("❌ Exception inside bootstrapApplication:", err);
      isAppInitialized = false;
    }
  } else {
    setTimeout(executeBootstrap, 100);
  }
}

// 2. Reactive auth state listener
window.sbClient.auth.onAuthStateChange((event, session) => {
  console.log(`🔐 Auth event: ${event}`);

  if (session && session.user) {
    window.currentUserId = session.user.id;
    showApp();
    executeBootstrap();
  } else if (event === 'SIGNED_OUT' || (!session && event === 'INITIAL_SESSION')) {
    window.currentUserId = null;
    isAppInitialized = false;
    showLoginScreen();
  }
});

// 3. Fallback load listener
document.addEventListener('DOMContentLoaded', async () => {
  const { data: { session } } = await window.sbClient.auth.getSession();
  if (session && session.user && !isAppInitialized) {
    window.currentUserId = session.user.id;
    showApp();
    executeBootstrap();
  }
});