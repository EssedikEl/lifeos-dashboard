const KEY = 'lifeos_v2';
let state;
let livePrices = {};
const CHART_COLORS = ['#00d084', '#4d9fff', '#a78bfa', '#ffb800', '#ff4d4d', '#ff76c2', '#20c997', '#f859ac'];
const SUPABASE_URL = "https://oguqqjxsejcqgavcokkk.supabase.co";
const SUPABASE_KEY = "sb_publishable_wZ7vl-OIv0jvFb2Qguat_g_13MDdVdV";
const USER_INSTANCE_ID = "main_user";

// Still used directly by portfolio_chart.js for the (not-yet-locked-down)
// portfolio_history table. Left in place on purpose.
const supabaseHeaders = {
  "apikey": SUPABASE_KEY,
  "Authorization": `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  "Prefer": "return=minimal"
};

// load()/save() now go through window.sbClient (created in auth.js), which
// automatically attaches the logged-in user's session JWT. RLS policy
// (auth.uid() = user_id) is what actually enforces access now — no more
// static token needed for this table.

async function load() {
  if (typeof showSpinner === 'function') showSpinner();
  console.log("Fetching app state from Supabase Cloud...");

  let cloudState = null;
  let localState = null;

  // 1. Lire d'abord ce qu'on a en mémoire locale sur l'appareil
  try {
    const localRaw = localStorage.getItem(KEY);
    if (localRaw) localState = JSON.parse(localRaw);
  } catch (e) {
    console.error("Erreur de lecture locale", e);
  }

  // 2. Interroger le Cloud Supabase via le client authentifié
  try {
    if (!window.sbClient) throw new Error("Supabase auth client not ready");

    const { data, error } = await window.sbClient
      .from('app_state')
      .select('*')
      .eq('id', USER_INSTANCE_ID)
      .limit(1);

    if (error) throw error;

    if (data && data.length > 0) {
      cloudState = data[0].data;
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
    const cloudTime = cloudState.lastUpdated || 0;
    const localTime = localState.lastUpdated || 0;

    if (localTime > cloudTime) {
      console.log("⚠️ Les données locales sont PLUS RÉCENTES que le Cloud ! Restauration de la désynchronisation...");
      state = localState;
      save();
      if (typeof showToast === 'function') showToast("Synchronisation des données non-sauvegardées terminée", "success");
    } else {
      console.log("✅ Le Cloud est à jour.");
      state = cloudState;
      localStorage.setItem(KEY, JSON.stringify(state));
    }
  } else if (cloudState) {
    state = cloudState;
    localStorage.setItem(KEY, JSON.stringify(state));
  } else if (localState) {
    state = localState;
    save();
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
  state.lastUpdated = Date.now();

  // On sauvegarde TOUJOURS en local d'abord (Sécurité maximale sur mobile)
  localStorage.setItem(KEY, JSON.stringify(state));

  try {
    if (!window.sbClient) throw new Error("Supabase auth client not ready");
    if (!window.currentUserId) throw new Error("No authenticated user");

    const { error } = await window.sbClient
      .from('app_state')
      .upsert(
        {
          id: USER_INSTANCE_ID,
          user_id: window.currentUserId,
          data: state,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );

    if (error) throw error;

    console.log("✅ State synchronized to Supabase Cloud (authenticated).");
  } catch (e) {
    console.error("❌ Cloud sync failed:", e);
    if (typeof showToast === 'function') {
      showToast("⚠️ Échec réseau. Données sauvegardées sur l'appareil uniquement.", "warning");
    }
  }
}

function initEmptyState() {
  state = {
    lastUpdated: Date.now(),
    accounts: [
      { id: 'a1', name: 'Bank 1', balance: 0, color: '--green' },
      { id: 'a2', name: 'Bank 2', balance: 0, color: '--blue' },
      { id: 'a3', name: 'Bank 3', balance: 0, color: '--purple' },
      { id: 'a4', name: 'Cash', balance: 0, color: '--amber' }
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