import type { Chain } from "./testnets.ts";
import type { Contact } from "./contacts.ts";

// Absolute limits in testnet base units, independent of the amount or wallet balance.
export const feeLimits = { sepolia: 10_000_000_000_000_000n, bnb: 10_000_000_000_000_000n, devnet: 500_000n, signet: 2_000n } as const;

export function recipientStatus(chain: Chain, address: string, sender: string, contacts: Contact[]) {
  function key(s: string) {
    return chain === "sepolia" || chain === "bnb" ? s.slice(2).toLowerCase()
      : chain === "signet" && /^tb1/i.test(s) ? s.slice(3).toLowerCase() : s;
  }
  const target = key(address);
  const saved = contacts.find(c => key(c.address) === target);
  const similar = [sender, ...contacts.map(c => c.address)].map(key).some(other =>
    other !== target && other.slice(0, 4) === target.slice(0, 4) && other.slice(-4) === target.slice(-4));
  return { saved: saved?.name, similar };
}

export function transferWarnings(fee: bigint, amount: bigint, token: boolean, cost: bigint, balance: bigint,
  similar: boolean, contract: boolean) {
  const warnings: string[] = [];
  if (similar) warnings.push("Possible address impersonation. The first and last characters match another address you use.");
  if (contract) warnings.push("The recipient has contract code. Verify it can receive and return this asset.");
  if (!token && fee * 10n >= amount) warnings.push("The fee could cost at least 10% of the amount.");
  if (cost * 10n >= balance * 9n) warnings.push("This could use 90% or more of your native balance.");
  return warnings;
}
