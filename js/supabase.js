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
  console.log("Fetching app state from Supabase Cloud...");
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state?id=eq.${USER_INSTANCE_ID}`, {
      method: "GET",
      headers: supabaseHeaders
    });

    if (!response.ok) throw new Error("Erreur réseau Supabase");
    const result = await response.json();

    // CAS 1 : Les données existent déjà sur le Cloud
    if (result && result.length > 0) {
      state = result[0].data;
      console.log("State loaded successfully from Cloud database.");
    } 
    // CAS 2 : Le Cloud est vide, on migre les données locales du navigateur !
    else {
      console.log("No remote state found. Checking for local browser data migration...");
      const localRaw = localStorage.getItem(KEY);
      
      if (localRaw) {
        state = JSON.parse(localRaw);
        console.log("Found local data! Migrating trades and accounts to Supabase Cloud...");
        // On force immédiatement une sauvegarde pour envoyer vos données locales sur Supabase
        await save(); 
      } else {
        console.log("No local data found either. Initializing clean schema...");
        initEmptyState();
        return;
      }
    }
  } catch (e) {
    console.error("Impossible de joindre le Cloud. Repli sur le localStorage local :", e);
    try { state = JSON.parse(localStorage.getItem(KEY)); } catch(err){}
  }

  // Vérifications indispensables de sécurité pour l'état
  if (!state) initEmptyState();
  if (!state.trades) state.trades = [];
  if (!state.tradeCounter) state.tradeCounter = (state.trades.length || 0) + 1;
  state.trades.forEach(t => { if (t.fees === undefined) t.fees = 0; });
  
  renderAll();
}

async function save() {
  // Sauvegarde locale instantanée (sécurité en cas de coupure réseau)
  localStorage.setItem(KEY, JSON.stringify(state));

  try {
    // Requête POST avec un paramètre d'en-tête d'inflexion (Resolution Resolution via ON CONFLICT)
    await fetch(`${SUPABASE_URL}/rest/v1/app_state`, {
      method: "POST",
      headers: {
        ...supabaseHeaders,
        "Prefer": "resolution=merge-duplicates" // Équivalent d'un UPSERT (Insert or Update sur contrainte PK)
      },
      body: JSON.stringify({
        id: USER_INSTANCE_ID,
        data: state,
        updated_at: new Date().toISOString()
      })
    });
    console.log("State synchronized securely to Supabase Cloud PostgreSQL.");
  } catch (e) {
    console.error("Erreur de synchronisation Cloud en tâche de fond :", e);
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