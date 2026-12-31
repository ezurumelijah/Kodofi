import { weights } from "./portfolio.ts";
import { chains, type Chain } from "./testnets.ts";
import type { Spot, SpotAsset } from "./spot.ts";

// An unfinished read is undefined. A failed read is null. Only 0n is a zero balance.
export type Balances = { native?: bigint | null; usdc?: bigint | null };
type Position = { symbol: SpotAsset; decimals: number; units: bigint; cents: bigint };

export function holdings(balances: ReadonlyMap<Chain, Balances>, prices: ReadonlyMap<SpotAsset, Spot> | undefined) {
  const amounts = new Map<SpotAsset, { units: bigint; decimals: number }>();
  const missing: string[] = [];
  let loading = false;
  function add(symbol: SpotAsset, decimals: number, units: bigint | null | undefined, label: string) {
    if (units === undefined) loading = true;
    else if (units === null) missing.push(label + " " + symbol + " balance");
    else if (units > 0n) amounts.set(symbol, { decimals, units: (amounts.get(symbol)?.units ?? 0n) + units });
  }
  for (const [network, balance] of balances) {
    const { asset, decimals, label } = chains[network];
    add(asset, decimals, balance.native, label);
    if (network === "sepolia" || network === "devnet") add("USDC", 6, balance.usdc, label);
  }
  const positions: Position[] = [];
  let total = 0n;
  for (const [symbol, { units, decimals }] of amounts) {
    if (!prices) { loading = true; continue; }
    const price = prices.get(symbol);
    if (!price) { missing.push(symbol + " price"); continue; }
    // Preserve fractional cents in USDC prices. Round once per asset after
    // combining quantities across networks, never while converting base units.
    const rate = BigInt(price.usd.toFixed(8).replace(".", ""));
    const scale = 10n ** BigInt(decimals + 6);
    const cents = (units * rate + scale / 2n) / scale;
    total += cents;
    positions.push({ symbol, decimals, units, cents });
  }
  if (loading || missing.length) return { loading, missing };
  positions.sort((a, b) => a.cents === b.cents ? a.symbol.localeCompare(b.symbol) : a.cents > b.cents ? -1 : 1);
  const shares = total ? weights(positions.map(p => p.cents)) : [];
  return { loading, missing, total, assets: positions.map((p, i) => ({ ...p, share: shares[i] ?? 0 })) };
}
