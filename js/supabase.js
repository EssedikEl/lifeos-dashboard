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

// ==== NEW: gateway config ====
// This token must match exactly what you set with:
//   supabase secrets set APP_TOKEN=your-token
// Yes, it lives in client JS just like SUPABASE_KEY above — see the earlier
// discussion on what this does/doesn't protect against. Real fix later = Auth.
const APP_TOKEN = "123sigma123ayzter2014HAJAR74621280si123g123ma12374HA6212JA80R";
const GATEWAY_URL = `${SUPABASE_URL}/functions/v1/app-state-gateway`;
const gatewayHeaders = {
  "x-app-token": APP_TOKEN,
  "Content-Type": "application/json"
};
// ==============================

async function load() {
  if (typeof showSpinner === 'function') showSpinner();
  console.log("Fetching app state from Supabase Cloud...");
  
  let cloudState = null;
  let localState = null;

  // 1. Lire d'abord ce qu'on a en mémoire locale sur l'appareil
  try {
    const localRaw = localStorage.getItem(KEY);
    if (localRaw) localState = JSON.parse(localRaw);
  } catch(e) { 
    console.error("Erreur de lecture locale", e); 
  }

  // 2. Interroger le Cloud Supabase (désormais via le Gateway sécurisé)
  try {
    const response = await fetch(GATEWAY_URL, {
      method: "GET",
      headers: gatewayHeaders
    });

    if (!response.ok) throw new Error(`Gateway error: HTTP ${response.status}`);
    const result = await response.json();

    if (result && result.length > 0) {
      cloudState = result[0].data;
    }
  } catch (e) {
    console.error("❌ Cannot reach Cloud. Falling back to localStorage:", e);
    if (localState) {
      state = localState;
      if (typeof showToast === 'function') showToast("⚠️ Mode hors-ligne - Données locales utilisées", "warning");
    }
  }

  // 3. ARBITRAGE : Qui a la version la plus récente ? (Téléphone vs Cloud)
  if (cloudState && localState) {
    // On compare les timestamps (s'ils n'existent pas, on met 0)
    const cloudTime = cloudState.lastUpdated || 0;
    const localTime = localState.lastUpdated || 0;

    if (localTime > cloudTime) {
      console.log("⚠️ Les données locales sont PLUS RÉCENTES que le Cloud ! Restauration de la désynchronisation...");
      state = localState;
      // On force la sauvegarde vers le cloud en arrière-plan pour réparer la base de données
      save(); 
      if (typeof showToast === 'function') showToast("Synchronisation des données non-sauvegardées terminée", "success");
    } else {
      console.log("✅ Le Cloud est à jour.");
      state = cloudState;
      // On s'assure que le local est aligné avec le cloud
      localStorage.setItem(KEY, JSON.stringify(state));
    }
  } else if (cloudState) {
    state = cloudState;
    localStorage.setItem(KEY, JSON.stringify(state));
  } else if (localState) {
    state = localState;
    save(); // Si le cloud est vide, on pousse le local vers le cloud
  }

  // 4. Initialisation des schémas de sécurité
  if (!state) initEmptyState();
  if (!state.trades) state.trades = [];
  if (!state.tradeCounter) state.tradeCounter = (state.trades.length || 0) + 1;
  state.trades.forEach(t => { if (t.fees === undefined) t.fees = 0; });
  if (!state.inventories) state.inventories = [];
  if (!state.invCounter) state.invCounter = 1;

  if (typeof hideSpinner === 'function') hideSpinner();
  
  renderAll();
}

async function save() {
  // NOUVEAUTÉ : On marque l'heure exacte de la modification en millisecondes DANS l'état
  state.lastUpdated = Date.now();

  // On sauvegarde TOUJOURS en local d'abord (Sécurité maximale sur mobile)
  localStorage.setItem(KEY, JSON.stringify(state));

  try {
    const response = await fetch(GATEWAY_URL, {
      method: "POST",
      headers: gatewayHeaders,
      body: JSON.stringify({ data: state })
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    console.log("✅ State synchronized to Supabase Cloud (via gateway).");
  } catch (e) {
    console.error("❌ Cloud sync failed:", e);
    if (typeof showToast === 'function') {
      showToast("⚠️ Échec réseau. Données sauvegardées sur l'appareil uniquement.", "warning");
    }
  }
}

function initEmptyState() {
  state = {
    lastUpdated: Date.now(), // Initialisation du marqueur de temps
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
    inventories: [],  
    invCounter: 1     
  };
  save();
  renderAll();
}