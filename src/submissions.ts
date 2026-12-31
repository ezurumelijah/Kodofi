import { chains, publicId, type Chain } from "./testnets.ts";

export const submissionKey = "kodofi.pending.v1";
export const submissionLimit = 20;
const lifetime = 24 * 60 * 60 * 1000;
export type Operation = "transfer" | "swap" | "USDC permission";
export type Submission = { chain: Chain; id: string; operation: Operation; started: number };

// Stored references are untrusted hints for a user-initiated lookup. Never
// restore a status, review, address, signature request or wallet session.
export function decodeSubmissions(raw: string | null, now = Date.now()): Submission[] {
  if (!raw || raw.length > 8192) return [];
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const entries: Submission[] = [];
  for (const row of data.slice(0, submissionLimit)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const { chain, id, operation, started } = row;
    if (typeof chain !== "string" || !Object.hasOwn(chains, chain) || typeof id !== "string" || id.length > 100 ||
      !Number.isSafeInteger(started) || started > now || now - started >= lifetime ||
      !(operation === "transfer" || (chain === "sepolia" && (operation === "swap" || operation === "USDC permission")))) continue;
    try {
      const network = chain as Chain;
      const hash = publicId(network, "tx", id);
      if (!entries.some(e => e.chain === chain && e.id === hash)) entries.push({ chain: network, id: hash, operation, started });
    } catch { /* Ignore damaged or wrong-network IDs. */ }
  }
  return entries;
}

export function pendingStatus(status: string) {
  return ["Submitted", "Submission unconfirmed", "Pending", "Processed", "Check status"].includes(status);
}

export function persistSubmissions(entries: readonly (Submission & { incoming: boolean; status: string })[]) {
  try {
    const rows = entries.filter(row => !row.incoming && pendingStatus(row.status))
      .map(({ chain, id, operation, started }) => ({ chain, id, operation, started }));
    const valid = decodeSubmissions(JSON.stringify(rows));
    if (valid.length) sessionStorage.setItem(submissionKey, JSON.stringify(valid));
    else sessionStorage.removeItem(submissionKey);
    return true;
  } catch { return false; }
}
