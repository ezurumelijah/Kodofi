import type { Spot, SpotAsset } from "./spot.ts";
import type { SwapQuote } from "./swap.ts";
import { networkClient } from "./testnets.ts";
import { networks } from "./tokens.ts";

const factory = "0x0227628f3F023bb0B980b67D528571c95c6DaC1c";
const oneEth = 10n ** 18n;
const oneUsdc = 10n ** 6n;
const basis = 10_000n;
const q192 = 1n << 192n;
const word = (s: string) => s.toLowerCase().padStart(64, "0");
const abs = (value: bigint) => value < 0n ? -value : value;
const round = (n: bigint, d: bigint) => (n + d / 2n) / d;

// Keep display-only reference data out of every transaction field. Compare
// output for the same input, before gas, without assuming USDC is $1.
export function compareOutput(q: SwapQuote, prices: ReadonlyMap<SpotAsset, Spot>) {
  const input = prices.get(q.input);
  const output = prices.get(q.output);
  if (!input || !output) return;
  const scaled = (spot: Spot) => {
    if (!Number.isFinite(spot.usd) || spot.usd <= 0 || spot.usd > 1e10 ||
      !Number.isSafeInteger(spot.time) || spot.time < q.expires - 600_000 || spot.time > Date.now() + 90_000) return 0n;
    return BigInt(spot.usd.toFixed(8).replace(".", ""));
  };
  const numerator = q.amount * scaled(input) * (q.output === "ETH" ? oneEth : oneUsdc);
  const denominator = scaled(output) * (q.input === "ETH" ? oneEth : oneUsdc);
  if (!numerator || !denominator) return;
  const difference = q.expected * denominator - numerator;
  const gap = round(abs(difference) * basis, numerator);
  return {
    reference: round(numerator, denominator),
    deviation: difference < 0n ? -gap : gap,
    warning: abs(difference) * 100n >= numerator * 5n,
    source: [...new Set([input.source, output.source])].join(" + "),
    time: Math.min(input.time, output.time),
  };
}

// The fixed Sepolia pool orders USDC as token0 and WETH as token1.
// slot0 supplies sqrt(raw WETH / raw USDC) in Q64.96. Compare with a
// fee-adjusted fill at the pre-swap price, without rounding token units.
export function priceImpact(q: SwapQuote, sqrt: bigint) {
  if (sqrt <= 0n || sqrt >= 1n << 160n) return;
  const square = sqrt * sqrt;
  const expected = q.amount * (1_000_000n - BigInt(q.fee)) * (q.input === "ETH" ? q192 : square);
  const actual = q.expected * 1_000_000n * (q.input === "ETH" ? square : q192);
  if (actual > expected) return;
  return round((expected - actual) * basis, expected);
}

export async function poolImpact(q: SwapQuote, signal: AbortSignal, request = fetch) {
  const { rpc } = await networkClient("sepolia", signal, request);
  const height = "0x" + q.height.toString(16);
  const { usdc, weth } = networks.sepolia;
  const tokens = word(usdc.slice(2)) + word(weth.slice(2)) + word(q.fee.toString(16));
  // getPool(address,address,uint24), followed by slot0() at the quoted block.
  const result = await rpc("eth_call", [{ to: factory, data: "0x1698ee82" + tokens }, height]);
  if (typeof result !== "string" || !/^0x0{24}[a-f0-9]{40}$/i.test(result) || BigInt(result) === 0n) return;
  const slot = await rpc("eth_call", [{ to: "0x" + result.slice(-40), data: "0x3850c7bd" }, height]);
  if (typeof slot !== "string" || !/^0x[a-f0-9]{448}$/i.test(slot) || BigInt("0x" + slot.slice(-64)) !== 1n) return;
  return priceImpact(q, BigInt(slot.slice(0, 66)));
}
