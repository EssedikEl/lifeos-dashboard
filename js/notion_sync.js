// js/notion_sync.js
// Notion API Integration for LifeOS
// Syncs: Tasks, RGIS Missions, Birthdays, Subscriptions → Notion Database

const NOTION_CONFIG = {
  apiKey: '', // User will paste their Notion Integration Token here
  databaseId: '', // User will paste their Database ID here
  lastSyncTime: null
};

function saveNotionConfig() {
  localStorage.setItem('notion_config', JSON.stringify(NOTION_CONFIG));
}

function loadNotionConfig() {
  const saved = localStorage.getItem('notion_config');
  if (saved) {
    const parsed = JSON.parse(saved);
    NOTION_CONFIG.apiKey = parsed.apiKey || '';
    NOTION_CONFIG.databaseId = parsed.databaseId || '';
    NOTION_CONFIG.lastSyncTime = parsed.lastSyncTime || null;
  }
}

loadNotionConfig();


async function notionRequest(endpoint, method = 'GET', body = null) {
  // On vérifie que tes variables Supabase globales (définies dans js/supabase.js) sont bien là
  if (typeof SUPABASE_URL === 'undefined' || typeof SUPABASE_KEY === 'undefined') {
    throw new Error('Configuration Supabase introuvable. Vérifie que js/supabase.js est bien chargé.');
  }

  // URL dynamique qui pointe vers TA Edge Function Supabase
  const proxyUrl = `${SUPABASE_URL}/functions/v1/notion-proxy`;

  const options = {
    method: 'POST', // On communique TOUJOURS en POST avec notre Edge Function
    headers: {
      'apikey': SUPABASE_KEY,
      'Authorization': `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json'
    },
    // On encapsule la demande pour Notion dans le corps (body) de la requête
    body: JSON.stringify({
      endpoint: endpoint,
      method: method,
      body: body
    })
  };

  try {
    const response = await fetch(proxyUrl, options);
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || `Erreur serveur Supabase (Statut: ${response.status})`);
    }

    return await response.json();
    
  } catch (error) {
    console.error("Erreur lors de la requête Notion via Supabase :", error);
    throw error;
  }
}

// ==================== SYNC TO NOTION ====================

async function syncToNotion() {
  if (!NOTION_CONFIG.apiKey || !NOTION_CONFIG.databaseId) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Notion not configured. Open settings first.', 'warning');
    }
    return;
  }

  if (typeof showSpinner === 'function') showSpinner();

  try {
    const today = getLocalDateString();
    const todayDate = new Date(today);
    const futureDate = new Date(todayDate);
    futureDate.setDate(futureDate.getDate() + 14); // Next 2 weeks
    const futureIso = futureDate.toISOString().slice(0, 10);

    let itemsToSync = [];

    // 1. TASKS & MEETINGS
    if (state.todos) {
      state.todos.forEach(task => {
        if (!task.done && task.date >= today && task.date <= futureIso) {
          itemsToSync.push({
            type: 'Task',
            title: `${task.type === 'Meeting' ? '👥' : '⚡'} ${task.title}`,
            date: task.date,
            time: task.time || '—',
            category: task.type,
            status: 'Pending',
            id: `task_${task.id}`
          });
        }
      });
    }

    // 2. RGIS MISSIONS
    if (state.inventories) {
      state.inventories.forEach(inv => {
        if (!inv.done && inv.date >= today && inv.date <= futureIso) {
          itemsToSync.push({
            type: 'RGIS Mission',
            title: `🏢 ${inv.store}`,
            date: inv.date,
            time: inv.time,
            category: inv.place,
            status: 'Scheduled',
            id: `inv_${inv.id}`
          });
        }
      });
    }

    // 3. SUBSCRIPTIONS DUE
    if (state.subscriptions) {
      const currentDayNum = todayDate.getDate();
      const monthKey = today.slice(0, 7);
      const checkedPaid = state.paidSubs?.[monthKey] || [];

      state.subscriptions.forEach(sub => {
        if (sub.active && Number(sub.renewalDay) === currentDayNum && !checkedPaid.includes(sub.id)) {
          itemsToSync.push({
            type: 'Subscription',
            title: `💳 ${sub.name}`,
            date: today,
            time: '—',
            category: 'Payment',
            status: 'Due Today',
            id: `sub_${sub.id}`
          });
        }
      });
    }

    // 4. UPCOMING BIRTHDAYS (next 14 days)
    if (state.birthdays) {
      state.birthdays.forEach(b => {
        const birthDate = new Date(b.date);
        const daysUntil = getDaysUntilBirthday(b.date, todayDate);
        
        if (daysUntil >= 0 && daysUntil <= 14) {
          const currentYear = todayDate.getFullYear();
          let nextBday = new Date(currentYear, birthDate.getMonth(), birthDate.getDate());
          if (nextBday < todayDate) {
            nextBday.setFullYear(currentYear + 1);
          }
          const bdayIso = nextBday.toISOString().slice(0, 10);

          itemsToSync.push({
            type: 'Birthday',
            title: `🎂 ${b.name}'s Birthday`,
            date: bdayIso,
            time: '—',
            category: 'Personal',
            status: daysUntil === 0 ? 'Today!' : `In ${daysUntil} days`,
            id: `bday_${b.id}`
          });
        }
      });
    }

    // Push all items to Notion
    let successCount = 0;
    for (const item of itemsToSync) {
      try {
        await createNotionPage(item);
        successCount++;
      } catch (e) {
        console.error(`Failed to sync item: ${item.title}`, e);
      }
    }

    NOTION_CONFIG.lastSyncTime = new Date().toISOString();
    saveNotionConfig();

    if (typeof showToast === 'function') {
      showToast(`✅ Synced ${successCount}/${itemsToSync.length} items to Notion`, 'success');
    }

  } catch (error) {
    console.error('Notion sync failed:', error);
    if (typeof showToast === 'function') {
      showToast(`❌ Sync failed: ${error.message}`, 'error');
    }
  } finally {
    if (typeof hideSpinner === 'function') hideSpinner();
  }
}

async function createNotionPage(item) {
  const pageData = {
    parent: { database_id: NOTION_CONFIG.databaseId },
    properties: {
      'Name': {
        title: [{ text: { content: item.title } }]
      },
      'Type': {
        select: { name: item.type }
      },
      'Date': {
        date: { start: item.date }
      },
      'Time': {
        rich_text: [{ text: { content: item.time } }]
      },
      'Category': {
        select: { name: item.category }
      },
      'Status': {
        select: { name: item.status }
      },
      'LifeOS_ID': {
        rich_text: [{ text: { content: item.id } }]
      }
    }
  };

  return await notionRequest('/pages', 'POST', pageData);
}

// ==================== SYNC FROM NOTION ====================

async function syncFromNotion() {
  if (!NOTION_CONFIG.apiKey || !NOTION_CONFIG.databaseId) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Notion not configured', 'warning');
    }
    return;
  }

  if (typeof showSpinner === 'function') showSpinner();

  try {
    // Query Notion database for items
    const response = await notionRequest(`/databases/${NOTION_CONFIG.databaseId}/query`, 'POST', {
      filter: {
        property: 'Status',
        select: {
          does_not_equal: 'Completed'
        }
      },
      sorts: [
        {
          property: 'Date',
          direction: 'ascending'
        }
      ]
    });

    const pages = response.results;
    let syncedCount = 0;

    // Process each Notion page
    for (const page of pages) {
      const props = page.properties;
      
      // Extract data
      const lifeos_id = props.LifeOS_ID?.rich_text?.[0]?.text?.content || '';
      const status = props.Status?.select?.name || '';
      
      // If marked as "Done" in Notion, update LifeOS
      if (status === 'Done' || status === 'Completed') {
        if (lifeos_id.startsWith('task_')) {
          const taskId = parseInt(lifeos_id.replace('task_', ''));
          const task = state.todos?.find(t => t.id === taskId);
          if (task && !task.done) {
            task.done = true;
            syncedCount++;
          }
        } else if (lifeos_id.startsWith('inv_')) {
          const invId = parseInt(lifeos_id.replace('inv_', ''));
          const inv = state.inventories?.find(i => i.id === invId);
          if (inv && !inv.done) {
            inv.done = true;
            syncedCount++;
          }
        }
      }
    }

    if (syncedCount > 0) {
      await save();
      renderAll();
    }

    if (typeof showToast === 'function') {
      showToast(`✅ Pulled ${syncedCount} updates from Notion`, 'success');
    }

  } catch (error) {
    console.error('Notion pull failed:', error);
    if (typeof showToast === 'function') {
      showToast(`❌ Pull failed: ${error.message}`, 'error');
    }
  } finally {
    if (typeof hideSpinner === 'function') hideSpinner();
  }
}

// ==================== AUTO-SYNC ====================

let autoSyncInterval = null;

function startAutoSync(intervalMinutes = 30) {
  stopAutoSync(); // Clear any existing interval
  
  autoSyncInterval = setInterval(() => {
    console.log('🔄 Auto-syncing with Notion...');
    syncToNotion();
  }, intervalMinutes * 60 * 1000);

  console.log(`✅ Auto-sync enabled (every ${intervalMinutes} minutes)`);
}

function stopAutoSync() {
  if (autoSyncInterval) {
    clearInterval(autoSyncInterval);
    autoSyncInterval = null;
    console.log('⏸️ Auto-sync disabled');
  }
}

// ==================== UI FUNCTIONS ====================

function openNotionSettings() {
  const modal = document.getElementById('modal-notion-settings');
  if (!modal) return;

  // Pre-fill current settings
  document.getElementById('notion-api-key').value = NOTION_CONFIG.apiKey || '';
  document.getElementById('notion-db-id').value = NOTION_CONFIG.databaseId || '';
  
  const lastSync = NOTION_CONFIG.lastSyncTime 
    ? new Date(NOTION_CONFIG.lastSyncTime).toLocaleString('fr-FR')
    : 'Never';
  document.getElementById('last-sync-time').textContent = lastSync;

  openModal('modal-notion-settings');
}

function saveNotionSettings() {
  const apiKey = document.getElementById('notion-api-key').value.trim();
  const dbId = document.getElementById('notion-db-id').value.trim();

  if (!apiKey || !dbId) {
    if (typeof showToast === 'function') {
      showToast('⚠️ Please fill both API Key and Database ID', 'warning');
    }
    return;
  }

  NOTION_CONFIG.apiKey = apiKey;
  NOTION_CONFIG.databaseId = dbId;
  saveNotionConfig();

  if (typeof showToast === 'function') {
    showToast('✅ Notion settings saved', 'success');
  }

  closeModal('modal-notion-settings');
}

function testNotionConnection() {
  if (!NOTION_CONFIG.apiKey) {
    if (typeof showToast === 'function') {
      showToast('⚠️ No API key configured', 'warning');
    }
    return;
  }

  if (typeof showSpinner === 'function') showSpinner();

  notionRequest('/users/me')
    .then(user => {
      if (typeof hideSpinner === 'function') hideSpinner();
      if (typeof showToast === 'function') {
        showToast(`✅ Connected as: ${user.name || 'Notion User'}`, 'success');
      }
    })
    .catch(error => {
      if (typeof hideSpinner === 'function') hideSpinner();
      if (typeof showToast === 'function') {
        showToast(`❌ Connection failed: ${error.message}`, 'error');
      }
    });
}

// ==================== CLEAR NOTION DATA ====================

async function clearNotionDatabase() {
  if (!confirm('⚠️ This will DELETE all LifeOS items from your Notion database. Continue?')) {
    return;
  }

  if (typeof showSpinner === 'function') showSpinner();

  try {
    const response = await notionRequest(`/databases/${NOTION_CONFIG.databaseId}/query`, 'POST', {
      filter: {
        property: 'LifeOS_ID',
        rich_text: {
          is_not_empty: true
        }
      }
    });

    const pages = response.results;
    let deletedCount = 0;

    for (const page of pages) {
      try {
        await notionRequest(`/pages/${page.id}`, 'PATCH', {
          archived: true
        });
        deletedCount++;
      } catch (e) {
        console.error('Failed to archive page:', e);
      }
    }

    if (typeof showToast === 'function') {
      showToast(`✅ Cleared ${deletedCount} items from Notion`, 'success');
    }

  } catch (error) {
    if (typeof showToast === 'function') {
      showToast(`❌ Clear failed: ${error.message}`, 'error');
    }
  } finally {
    if (typeof hideSpinner === 'function') hideSpinner();
  }
}
