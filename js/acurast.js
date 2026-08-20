// js/acurast.js

let polkadotApiPromise = null;

/**
 * Dynamically import Polkadot SDK to bundle dependencies cleanly
 */
async function getAcurastApi() {
  if (polkadotApiPromise) return polkadotApiPromise;

  const endpoints = [
    'wss://public-rpc.mainnet.acurast.com',
    'wss://archive.mainnet.acurast.com'
  ];

  try {
    const { ApiPromise, WsProvider } = await import('https://esm.sh/@polkadot/api@10.12.1');

    for (const endpoint of endpoints) {
      try {
        const provider = new WsProvider(endpoint, 3000);
        const api = await Promise.race([
          ApiPromise.create({ provider }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("RPC Timeout")), 6000))
        ]);
        polkadotApiPromise = api;
        return polkadotApiPromise;
      } catch (err) {
        console.warn(`WebSocket connection failed for ${endpoint}:`, err);
      }
    }
  } catch (sdkErr) {
    console.warn("Dynamic import of Polkadot.js failed:", sdkErr);
  }

  return null;
}

/**
 * Fetch real ACU balance with Subscan REST fallback
 */
async function fetchRealAcuBalance(address) {
  if (!address || address.includes('...')) return null;

  // 1. WebSocket RPC via Polkadot SDK
  try {
    const api = await getAcurastApi();
    if (api) {
      const account = await api.query.system.account(address);
      if (account && account.data) {
        const free = BigInt(account.data.free.toString());
        return (Number(free) / 1e12).toFixed(2);
      }
    }
  } catch (err) {
    console.warn(`WebSocket fetch failed for ${address}:`, err);
  }

  // 2. HTTP Fallback via Subscan
  try {
    const res = await fetch('https://acurast.api.subscan.io/api/scan/account/tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address })
    });
    const json = await res.json();
    if (json.code === 0 && json.data && json.data.native && json.data.native.length > 0) {
      const balance = BigInt(json.data.native[0].balance || "0");
      return (Number(balance) / 1e12).toFixed(2);
    }
  } catch (err) {
    console.warn(`Subscan HTTP fetch failed for ${address}:`, err);
  }

  return null;
}

/**
 * Fetch and render node state from Supabase
 */
async function loadAcurastData() {
  const tableBody = document.getElementById('acu-fleet-table');
  if (!tableBody) return;

  let nodes = [];
  const client = window.sbClient || window.supabase || (typeof supabase !== 'undefined' ? supabase : null);

  try {
    if (client) {
      const { data, error } = await client
        .from('acurast_nodes')
        .select('*')
        .order('capacity_score', { ascending: false });

      if (error) console.error("Error fetching Acurast nodes:", error);
      else if (data) nodes = data;
    }
  } catch (err) {
    console.warn('Supabase fetch failed:', err);
  }

  if (!nodes || nodes.length === 0) {
    tableBody.innerHTML = `
      <tr>
        <td colspan="7" class="text-muted" style="text-align: center; padding: 20px;">
          No nodes found in Supabase.
        </td>
      </tr>`;
    return;
  }

  // Calculate statistics
  const totalNodes = nodes.length;
  const activeNodes = nodes.filter(n => n.status === 'online').length;
  const totalScore = nodes.reduce((acc, n) => acc + (n.capacity_score || 0), 0);
  const avgScore = totalNodes ? Math.round(totalScore / totalNodes) : 0;

  const todayEarned = nodes.reduce((acc, n) => acc + (parseFloat(n.earned_today || 0)), 0).toFixed(2);
  const monthEarned = nodes.reduce((acc, n) => acc + (parseFloat(n.earned_month || 0)), 0).toFixed(2);
  const totalEarned = nodes.reduce((acc, n) => acc + (parseFloat(n.earned_total || n.total_acu_earned || 0)), 0).toFixed(2);

  // Update DOM cards
  const activeEl = document.getElementById('acu-active-nodes');
  const scoreEl = document.getElementById('acu-avg-score');
  const todayEl = document.getElementById('acu-earned-today');
  const monthEl = document.getElementById('acu-earned-month');
  const totalEl = document.getElementById('acu-total-earned');

  if (activeEl) activeEl.textContent = `${activeNodes} / ${totalNodes}`;
  if (scoreEl) scoreEl.textContent = avgScore;
  if (todayEl) todayEl.textContent = `${todayEarned} $ACU`;
  if (monthEl) monthEl.textContent = `Month: ${monthEarned} $ACU`;
  if (totalEl) totalEl.textContent = `${totalEarned} $ACU`;

  // Render Table
  tableBody.innerHTML = nodes.map(node => {
    const isOnline = node.status === 'online';
    const tempVal = node.cpu_temp_c ? `${node.cpu_temp_c}°C` : 'N/A';
    const tempBadge = node.cpu_temp_c > 45 ? 'badge-red' : 'badge-amber';
    const nodeType = node.node_type || node.type || 'Lite';
    const nodeTotalAcu = node.earned_total || node.total_acu_earned || 0;

    return `
      <tr>
        <td>
          <strong>${node.device_name || 'Unknown Device'}</strong>
          <div class="linked-id">Single: ${node.cpu_single_score || 0} | Multi: ${node.cpu_multi_score || 0}</div>
        </td>
        <td><span class="badge ${nodeType === 'Core' ? 'badge-blue' : 'badge-amber'}">${nodeType}</span></td>
        <td>
          <span class="badge ${isOnline ? 'badge-green' : 'badge-red'}">${node.status || 'offline'}</span>
          ${isOnline && node.cpu_temp_c ? `<span class="badge ${tempBadge}">${tempVal}</span>` : ''}
        </td>
        <td>${node.capacity_score || 0}</td>
        <td><span class="badge badge-blue">${node.active_deployments || 0} Active</span></td>
        <td>
          <div class="text-green">+${parseFloat(node.earned_today || 0).toFixed(2)} $ACU</div>
          <div class="linked-id">Total: ${parseFloat(nodeTotalAcu).toFixed(2)}</div>
        </td>
        <td class="mono">${node.address ? node.address.substring(0, 8) + '...' + node.address.slice(-6) : '-'}</td>
      </tr>
    `;
  }).join('');
}

/**
 * Triggered by "Sync On-Chain Data" button
 */
async function syncAcurastData() {
  if (typeof showToast === 'function') showToast("🔄 Connecting to Acurast RPC...", "info");

  const client = window.sbClient || window.supabase || (typeof supabase !== 'undefined' ? supabase : null);
  if (!client) {
    if (typeof showToast === 'function') showToast("❌ Database client not ready.", "error");
    return;
  }

  try {
    const { data: nodes, error } = await client.from('acurast_nodes').select('id, address, device_name');
    if (error) throw error;

    let updatedCount = 0;

    if (nodes && nodes.length > 0) {
      for (const node of nodes) {
        if (!node.address || node.address.includes('...')) {
          console.warn(`[Acurast Sync] Skipped "${node.device_name}": Address missing or truncated.`);
          continue;
        }

        const totalBalance = await fetchRealAcuBalance(node.address);
        if (totalBalance !== null) {
          await client
            .from('acurast_nodes')
            .update({ 
              earned_total: totalBalance 
            })
            .eq('id', node.id);
          updatedCount++;
        }
      }
    }

    await loadAcurastData();
    if (updatedCount > 0) {
      if (typeof showToast === 'function') showToast(`✅ Synced ${updatedCount} nodes from blockchain!`, "success");
    } else {
      if (typeof showToast === 'function') showToast("⚠️ No nodes updated.", "amber");
    }
  } catch (err) {
    console.error("Sync error:", err);
    if (typeof showToast === 'function') showToast("❌ Blockchain sync failed. Check console.", "error");
  }
}

// Auto-refresh UI every 30 seconds
setInterval(loadAcurastData, 30000);

// Load data on DOM ready
document.addEventListener('DOMContentLoaded', loadAcurastData);