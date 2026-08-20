// supabase/functions/sync-acurast-nodes/index.ts

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Public Acurast Network & Hub Endpoints
const ACURAST_RPC_URL = "https://public-rpc.mainnet.acurast.com";
const ACURAST_HUB_API_URL = "https://api.hub.acurast.com/v1";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface NodeMetrics {
  capacityScore: number;
  totalAcuEarned: number;
  completedJobs: number;
  status: 'online' | 'busy' | 'offline';
  batteryLevel?: number;
  isCharging?: boolean;
}

interface SupabaseNode {
  id: string;
  device_name: string;
  processor_address: string;
}

async function fetchNodeOnChainData(processorAddress: string): Promise<NodeMetrics> {
  try {
    // 1. On-Chain RPC Query: Retrieve $ACU token balance directly via Substrate JSON-RPC
    const rpcPayload = {
      id: 1,
      jsonrpc: '2.0',
      method: 'state_getStorage',
      params: [processorAddress]
    };

    const rpcResponse = await fetch(ACURAST_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(rpcPayload)
    });

    let totalAcuEarned = 0;
    if (rpcResponse.ok) {
      const rpcData = await rpcResponse.json();
      const rawBalanceHex = rpcData?.result;
      if (rawBalanceHex) {
        // Convert raw Planck units (10^12) to human-readable $ACU
        const rawPlanck = parseInt(rawBalanceHex, 16);
        totalAcuEarned = isNaN(rawPlanck) ? 0 : rawPlanck / 1e12;
      }
    }

    // 2. Hub API Query: Retrieve Capacity Score, completed job metrics, and node status
    const consoleResponse = await fetch(`${ACURAST_HUB_API_URL}/processors/${processorAddress}`);
    
    let capacityScore = 0;
    let completedJobs = 0;
    let isOnline = false;
    let batteryLevel: number | undefined = undefined;
    let isCharging: boolean | undefined = undefined;

    if (consoleResponse.ok) {
      const consoleData = await consoleResponse.json();
      capacityScore = consoleData.capacityScore ?? consoleData.computeScore ?? 0;
      completedJobs = consoleData.executedJobsCount ?? consoleData.completedJobs ?? 0;
      isOnline = consoleData.isOnline ?? true;
      batteryLevel = consoleData.batteryLevel;
      isCharging = consoleData.isCharging;
    }

    return {
      capacityScore,
      totalAcuEarned,
      completedJobs,
      status: isOnline ? 'online' : 'offline',
      batteryLevel,
      isCharging
    };
  } catch (err) {
    console.error(`❌ Failed to sync node ${processorAddress}:`, err);
    return {
      capacityScore: 0,
      totalAcuEarned: 0,
      completedJobs: 0,
      status: 'offline'
    };
  }
}

serve(async (req) => {
  // Handle CORS preflight options
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Retrieve nodes configured with processor addresses
    const { data: nodes, error: fetchError } = await supabase
      .from('acurast_nodes')
      .select('id, device_name, processor_address');

    if (fetchError) throw fetchError;

    const syncResults = [];

    for (const node of (nodes as SupabaseNode[])) {
      if (!node.processor_address) continue;

      const metrics = await fetchNodeOnChainData(node.processor_address);

      // Update current state in acurast_nodes table
      const { error: updateError } = await supabase
        .from('acurast_nodes')
        .update({
          capacity_score: metrics.capacityScore,
          total_acu_earned: metrics.totalAcuEarned,
          completed_jobs: metrics.completedJobs,
          status: metrics.status,
          last_heartbeat: new Date().toISOString()
        })
        .eq('id', node.id);

      if (updateError) {
        console.error(`DB Update Error for ${node.device_name}:`, updateError);
      } else {
        // Record historical snapshot for UI charts
        await supabase.from('acurast_earnings_history').insert({
          node_id: node.id,
          capacity_score: metrics.capacityScore,
          acu_earned: metrics.totalAcuEarned,
          timestamp: new Date().toISOString()
        });

        syncResults.push({ device: node.device_name, ...metrics });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        synced_count: syncResults.length,
        nodes: syncResults
      }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200
      }
    );

  } catch (error) {
    return new Response(
      JSON.stringify({ success: false, error: (error as Error).message }),
      {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 500
      }
    );
  }
});