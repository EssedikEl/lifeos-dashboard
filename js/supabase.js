const KEY = 'lifeos_v2';
let state;
let livePrices = {};
const CHART_COLORS = ['#00d084', '#4d9fff', '#a78bfa', '#ffb800', '#ff4d4d', '#ff76c2', '#20c997', '#f859ac'];
const SUPABASE_URL = "https://oguqqjxsejcqgavcokkk.supabase.co";
const SUPABASE_KEY = "sb_publishable_wZ7vl-OIv0jvFb2Qguat_g_13MDdVdV";
const USER_INSTANCE_ID = "main_user";
const supabaseHeaders = {
  "apikey": SUPABASE_KEY,
  "Authorization": `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  "Prefer": "return=minimal"
};

async function load() {
  if (typeof showSpinner === 'function') showSpinner();
  console.log("Fetching app state from Supabase Cloud...");
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state?id=eq.${encodeURIComponent(USER_INSTANCE_ID)}`, {
      method: "GET",
      headers: supabaseHeaders
    });

    if (!response.ok) throw new Error("Network error from Supabase");
    const result = await response.json();

    if (result && result.length > 0) {
      state = result[0].data;
      console.log("✅ State loaded from Cloud database.");
      if (typeof showToast === 'function') showToast("Data synced from cloud", "success");
    } else {
      console.log("No remote state found. Checking for local browser data migration...");
      const localRaw = localStorage.getItem(KEY);
      
      if (localRaw) {
        state = JSON.parse(localRaw);
        console.log("Found local data! Migrating to Supabase Cloud...");
        await save();
        if (typeof showToast === 'function') showToast("Local data migrated to cloud", "success");
      } else {
        console.log("No local data found either. Initializing clean schema...");
        initEmptyState();
        return;
      }
    }
  } catch (e) {
    console.error("❌ Cannot reach Cloud. Falling back to localStorage:", e);
    if (typeof showToast === 'function') showToast("⚠️ Offline mode - using local data", "warning");
    try { 
      state = JSON.parse(localStorage.getItem(KEY)); 
    } catch(err) {
      console.error("localStorage also failed:", err);
    }
  }

  if (!state) initEmptyState();
  if (!state.trades) state.trades = [];
  if (!state.tradeCounter) state.tradeCounter = (state.trades.length || 0) + 1;
  state.trades.forEach(t => { if (t.fees === undefined) t.fees = 0; });
  if (typeof hideSpinner === 'function') hideSpinner();
  
  renderAll();
}

async function save() {
  localStorage.setItem(KEY, JSON.stringify(state));

  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state`, {
      method: "POST",
      headers: {
        ...supabaseHeaders,
        "Prefer": "resolution=merge-duplicates"
      },
      body: JSON.stringify({
        id: USER_INSTANCE_ID,
        data: state,
        updated_at: new Date().toISOString()
      })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    console.log("✅ State synchronized to Supabase Cloud.");
  } catch (e) {
    console.error("❌ Cloud sync failed:", e);
    if (typeof showToast === 'function') {
      showToast("⚠️ Cloud sync failed. Data saved locally only.", "warning");
    }
  }
}

function initEmptyState() {
  state = {
    accounts: [
      {id: 'a1', name: 'Bank 1', balance: 0, color: '--green'},
      {id: 'a2', name: 'Bank 2', balance: 0, color: '--blue'},
      {id: 'a3', name: 'Bank 3', balance: 0, color: '--purple'},
      {id: 'a4', name: 'Cash', balance: 0, color: '--amber'}
    ],
    transactions: [], 
    budgets: {}, 
    subscriptions: [], 
    paidSubs: {}, 
    trades: [], 
    tradeCounter: 1,
    inventories: [],  // Initialisation du tableau de missions
    invCounter: 1     // Initialisation du compteur automatique d'ID
  };
  save();
  renderAll();
}