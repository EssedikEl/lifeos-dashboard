// supabase/functions/acurast-balance/lib.ts
// Pure helpers (no network, no Deno APIs) so they can be unit-tested.
//
// What the Python script did with substrate-interface:
//   substrate.query('System', 'Account', [address])  ->  ['data']['free'] / 10**12
// Done here by hand over plain JSON-RPC:
//   1. address (SS58)  -> 32-byte public key
//   2. storage key     -> twox128("System") ++ twox128("Account") ++ blake2_128(pubkey) ++ pubkey
//   3. state_getStorage(key) -> SCALE bytes of AccountInfo
//   4. AccountInfo = nonce(4) consumers(4) providers(4) sufficients(4) | free u128 | reserved | frozen | flags
//      so `free` is the 16 bytes at offset 16, little-endian.

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

// twox128("System") ++ twox128("Account")  — fixed for every Substrate chain
export const SYSTEM_ACCOUNT_PREFIX =
  "26aa394eea5630e07c48ae0c9558cef7b99d880ec681799c0cf30e8886371da9";

export const toHex = (b: Uint8Array): string =>
  Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  if (h.length % 2) throw new Error("Odd-length hex");
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

// SS58 address -> 32-byte public key (single-byte network prefix, e.g. 42 for "5..." addresses)
export function ss58ToPubkey(address: string): Uint8Array {
  let n = 0n;
  for (const ch of address.trim()) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error("Invalid address character: " + ch);
    n = n * 58n + BigInt(i);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const bytes = hexToBytes(hex);
  if (bytes.length !== 35) throw new Error("Unexpected address length (expected a 1-byte-prefix SS58 address)");
  return bytes.slice(1, 33); // drop prefix byte and 2 checksum bytes
}

// blake2b128 is injected so this file has no dependency
export function storageKeyFor(address: string, blake2b128: (d: Uint8Array) => Uint8Array): string {
  const pub = ss58ToPubkey(address);
  return "0x" + SYSTEM_ACCOUNT_PREFIX + toHex(blake2b128(pub)) + toHex(pub);
}

// "free" balance in planck (bigint) from the raw AccountInfo hex
export function decodeFreeBalance(rawHex: string): bigint {
  const b = hexToBytes(rawHex);
  if (b.length < 32) throw new Error("AccountInfo too short: " + b.length + " bytes");
  let v = 0n;
  for (let i = 15; i >= 0; i--) v = (v << 8n) | BigInt(b[16 + i]);
  return v;
}

// planck -> "123.456789012345" (12 decimals, exact, no float rounding)
export function formatPlanck(planck: bigint, decimals = 12): string {
  const base = 10n ** BigInt(decimals);
  return `${planck / base}.${(planck % base).toString().padStart(decimals, "0")}`;
}
