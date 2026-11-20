// js/supabase.js

const KEY = 'lifeos_v2';
let state;
let livePrices = {};
const CHART_COLORS = ['#6ea8ff', '#4fd1c5', '#e5b45a', '#8f9bb8', '#e57f94', '#8ed1fc', '#9bc59d', '#cbb892'];
const SUPABASE_URL = "https://oguqqjxsejcqgavcokkk.supabase.co";
const SUPABASE_KEY = "sb_publishable_wZ7vl-OIv0jvFb2Qguat_g_13MDdVdV";
const USER_INSTANCE_ID = "main_user";

const supabaseHeaders = {
  "apikey": SUPABASE_KEY,
  "Authorization": `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  "Prefer": "return=minimal"
};

async function load(isManual = false) {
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

    // Fetch the JSON state (accounts, budgets, etc.)
    const { data, error } = await window.sbClient
      .from('app_state')
      .select('*')
      .eq('id', USER_INSTANCE_ID)
      .limit(1);

    if (error) throw error;
    if (data && data.length > 0) {
      cloudState = data[0].data;
    }

    // Fetch transactions directly from the relational table
    const { data: txData, error: txError } = await window.sbClient
      .from('transactions')
      .select('*')
      .order('date', { ascending: false });
    
    if (txError) throw txError;

    if (!cloudState) cloudState = {}; 
    
    // Map the DB fields back to the app's exact naming convention
    cloudState.transactions = (txData || []).map(t => ({
      id: t.id,
      type: t.type,
      date: t.date,
      desc: t.description,
      cat: t.category,
      amount: parseFloat(t.amount),
      acct: t.account_id,
      balanceAfter: parseFloat(t.balance_after)
    }));

    // Fetch trades directly from the relational table
    const { data: tradesData, error: tradesError } = await window.sbClient
      .from('trades')
      .select('*')
      .order('id', { ascending: true });
    
    if (tradesError) throw tradesError;

    // Map DB fields back to the app's exact naming convention
    cloudState.trades = (tradesData || []).map(t => ({
      id: t.id,
      side: t.side,
      date: t.date,
      pair: t.pair,
      amount: parseFloat(t.amount),
      price: parseFloat(t.price),
      total: parseFloat(t.total),
      fees: parseFloat(t.fees),
      notes: t.notes,
      term: t.term,
      linkedBuy: t.linked_buy_id,
      soldBy: t.sold_by_id
    }));

    // Ensure tradeCounter is correct
    if (!cloudState.tradeCounter || cloudState.tradeCounter <= (tradesData?.length || 0)) {
      cloudState.tradeCounter = (tradesData || []).reduce((max, t) => Math.max(max, t.id), 0) + 1;
    }

    // Fetch Todos
    const { data: todosData, error: todosError } = await window.sbClient
      .from('todos').select('*').order('date', { ascending: true });
    if (todosError) throw todosError;

    cloudState.todos = (todosData || []).map(t => ({
      id: t.id, type: t.type, title: t.title, date: t.date, time: t.time, done: t.done
    }));

    // Fetch Birthdays
    const { data: bdaysData, error: bdaysError } = await window.sbClient
      .from('birthdays').select('*');
    if (bdaysError) throw bdaysError;

    cloudState.birthdays = (bdaysData || []).map(b => ({
      id: b.id, name: b.name, date: b.date
    }));

    // Fetch Inventories
    const { data: invData, error: invError } = await window.sbClient
      .from('inventories').select('*').order('date', { ascending: false });
    if (invError) throw invError;

    cloudState.inventories = (invData || []).map(i => ({
      id: i.id, store: i.store, date: i.date, time: i.time, place: i.place,
      done: i.done, hours: parseFloat(i.hours), driveHours: parseFloat(i.drive_hours),
      pph: parseFloat(i.pph), accuracy: parseFloat(i.accuracy), paid: i.paid
    }));

    // Ensure invCounter is correct
    if (!cloudState.invCounter || cloudState.invCounter <= (invData?.length || 0)) {
      cloudState.invCounter = (invData || []).reduce((max, i) => Math.max(max, i.id), 0) + 1;
    }

        // Fetch Candidatures
    const { data: candData, error: candError } = await window.sbClient
      .from('candidatures').select('*').order('date', { ascending: false });
    if (candError) throw candError;
    
    cloudState.candidatures = (candData || []).map(c => ({
      id: c.id, date: c.date, position: c.position, company: c.company,
      platform: c.platform, status: c.status, notes: c.notes, link: c.link
    }));

    // Fetch Budgets
    const { data: budgData, error: budgError } = await window.sbClient
      .from('budgets').select('*');
    if (budgError) throw budgError;
    
    // Reconstruct the object format: { "Groceries": 200, "Rent": 500 }
    cloudState.budgets = {};
    (budgData || []).forEach(b => {
      cloudState.budgets[b.category] = parseFloat(b.limit_amount);
    });

        // Fetch Subscriptions
    const { data: subsData, error: subsError } = await window.sbClient
      .from('subscriptions').select('*').order('id', { ascending: true });
    if (subsError) throw subsError;

    cloudState.subscriptions = (subsData || []).map(s => ({
      id: s.id, name: s.name, amount: parseFloat(s.amount), 
      renewalDay: s.renewal_day, acct: s.account_id, active: s.active
    }));

    // Fetch Subscription Payments
    const { data: payData, error: payError } = await window.sbClient
      .from('subscription_payments').select('*');
    if (payError) throw payError;

    cloudState.paidSubs = {};
    (payData || []).forEach(p => {
      if (!cloudState.paidSubs[p.month_key]) cloudState.paidSubs[p.month_key] = [];
      cloudState.paidSubs[p.month_key].push(p.subscription_id);
    });

    // Fetch Savings Goals
    const { data: goalsData, error: goalsError } = await window.sbClient
      .from('savings_goals').select('*').order('order_index', { ascending: true });
    if (goalsError) throw goalsError;

    cloudState.savingsGoals = (goalsData || []).map(g => ({
      id: g.id, name: g.name, target: parseFloat(g.target), 
      order: g.order_index, done: g.done
    }));

    // Fetch DCA State
    const { data: dcaData, error: dcaError } = await window.sbClient
      .from('dca_state').select('*').eq('user_id', window.currentUserId).single();
    
    if (!dcaError && dcaData) {
      cloudState.dcaSettings = {
        buyAmount: parseFloat(dcaData.buy_amount),
        longLevels: dcaData.long_levels,
        shortBuyLevels: dcaData.short_buy_levels,
        shortSellLevels: dcaData.short_sell_levels,
        poolSplit: dcaData.pool_split
      };
      cloudState.usdcLongBalance = parseFloat(dcaData.long_balance);
      cloudState.usdcShortBalance = parseFloat(dcaData.short_balance);
    }

    // Fetch Accounts
    const { data: accData, error: accError } = await window.sbClient
      .from('accounts').select('*').order('id', { ascending: true });
    if (accError) throw accError;
    cloudState.accounts = (accData || []).map(a => ({
      id: a.id, name: a.name, balance: parseFloat(a.balance), color: a.color
    }));

    // Fetch User Settings
    const { data: setData, error: setError } = await window.sbClient
      .from('user_settings').select('*').eq('user_id', window.currentUserId).single();
    if (!setError && setData) {
      cloudState.savingsAccountId = setData.savings_account_id;
    }

    // Fetch USDC Deposits
    const { data: depData, error: depError } = await window.sbClient
      .from('usdc_deposits').select('*').order('date', { ascending: false });
    if (depError) throw depError;
    
    cloudState.usdcDeposits = (depData || []).map(d => ({
      id: d.id, date: d.date, amount: parseFloat(d.amount)
    }));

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
      console.log("⚠️ Les données locales sont PLUS RÉCENTES que le Cloud ! Restauration...");
      state = localState;
      save();
      if (typeof showToast === 'function') showToast("Synchronisation terminée", "success");
    } else {
      console.log("✅ Le Cloud est à jour.");
      state = cloudState;
      localStorage.setItem(KEY, JSON.stringify(state));
      if (isManual && typeof showToast === 'function') {
        showToast("✅ Données synchronisées depuis le Cloud", "success");
      }
    }
  } else if (cloudState) {
    state = cloudState;
    localStorage.setItem(KEY, JSON.stringify(state));
    if (isManual && typeof showToast === 'function') {
      showToast("✅ Données chargées depuis le Cloud", "success");
    }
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

  if (typeof showPage === 'function') showPage('overview');
}

async function save() {
  state.lastUpdated = Date.now();
  
  // Create a copy of the state without transactions, so we don't save them to the JSON
  const stateToSave = { ...state };
  delete stateToSave.transactions;
  delete stateToSave.trades;
  delete stateToSave.todos;
  delete stateToSave.birthdays; 
  delete stateToSave.inventories;
  delete stateToSave.candidatures;
  delete stateToSave.budgets;
  delete stateToSave.subscriptions;
  delete stateToSave.paidSubs;
  delete stateToSave.savingsGoals;
  delete stateToSave.dcaSettings;
  delete stateToSave.usdcLongBalance;
  delete stateToSave.usdcShortBalance;
  delete stateToSave.accounts;
  delete stateToSave.savingsAccountId;
  delete stateToSave.goals;
  delete stateToSave.objectives;
  delete stateToSave.usdcBalance;

  // Save full state to localStorage (for offline mode)
  localStorage.setItem(KEY, JSON.stringify(state));

  try {
    if (!window.sbClient) throw new Error("Supabase auth client not ready");
    if (!window.currentUserId) throw new Error("No authenticated user");

    // Use stateToSave here instead of state
    const { error } = await window.sbClient
      .from('app_state')
      .upsert(
        {
          id: USER_INSTANCE_ID,
          user_id: window.currentUserId,
          data: stateToSave, 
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
    tradeCounter: 1,
    invCounter: 1
  };
  save();
  if (typeof showPage === 'function') showPage('overview');
}

async function saveAccountToDB(acct) {
  if (!window.sbClient || !window.currentUserId) return;
  await window.sbClient.from('accounts').update({ 
    name: acct.name, 
    balance: acct.balance,
    color: acct.color
  }).eq('id', acct.id);
}