import { units, type Balance } from "./transfer.ts";

export const OPENING_USDC = units("1240.50");
export const END = Date.UTC(2026, 11, 29, 12);
export const HOUR = 3_600_000;
export const periods = {
  "24H": { hours: 24, stride: 1, label: "24 hours" },
  "7D": { hours: 168, stride: 2, label: "7 days" },
  "30D": { hours: 720, stride: 6, label: "30 days" },
  "90D": { hours: 2160, stride: 12, label: "90 days" },
  "1Y": { hours: 8760, stride: 48, label: "1 year" },
} as const;
export type Period = keyof typeof periods;

// Prices are in USD cents. Balances are integer base units for each asset.
export const assets = [
  { symbol: "BTC", name: "Bitcoin", decimals: 8, balance: 11_200_000n, price: 9654025n, color: "#f49b36" },
  { symbol: "ETH", name: "Ethereum", decimals: 18, balance: 2_125_000_000_000_000_000n, price: 345862n, color: "#8194f2" },
  { symbol: "SOL", name: "Solana", decimals: 9, balance: 25_600_000_000n, price: 17436n, color: "#20ba93" },
  { symbol: "USDC", name: "USD Coin", decimals: 6, balance: OPENING_USDC, price: 100n, color: "#2776cd" },
  { symbol: "AVAX", name: "Avalanche", decimals: 18, balance: 28_000_000_000_000_000_000n, price: 3821n, color: "#f16a69" },
] as const;

export type Asset = typeof assets[number];
export type Ticker = Asset["symbol"];
export type Changes = Partial<Record<Ticker, bigint>>;
type Wallet = Pick<Balance, "available"> & { changes?: Changes };
export type Point = { time: number; cents: bigint };
export type Holding = {
  asset: Asset;
  quantity: bigint;
  value: bigint;
  share: number; // tenths of a percent
  dayChange: bigint; // basis points
};

export function valueInCents(quantity: bigint, decimals: number, price: bigint) {
  if (quantity < 0n || price < 0n) throw new RangeError("Negative amount");
  const scale = 10n ** BigInt(decimals);
  return (quantity * price + scale / 2n) / scale;
}

export function changeBps(start: bigint, end: bigint) {
  if (start <= 0n) throw new RangeError("Expected a positive opening value");
  const delta = end - start;
  const magnitude = ((delta < 0n ? -delta : delta) * 10_000n + start / 2n) / start;
  return delta < 0n ? -magnitude : magnitude;
}

export function dollars(cents: bigint) {
  const value = cents < 0n ? -cents : cents;
  return (cents < 0n ? "−" : "") + "$" + (value / 100n).toLocaleString("en-US")
    + "." + (value % 100n).toString().padStart(2, "0");
}

export function quantityText(units: bigint, decimals: number) {
  const digits = units.toString().padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  const whole = BigInt(digits.slice(0, -decimals)).toLocaleString("en-US");
  return whole + (fraction ? "." + fraction : "");
}

// Compact account balances only. Transfer amounts and receipts use exact units.
export function balanceText(units: bigint, decimals: number) {
  const places = Math.min(6, decimals);
  const scale = 10n ** BigInt(decimals - places);
  const rounded = (units + scale / 2n) / scale;
  if (units > 0n && rounded === 0n) return "< 0.000001";
  return (units % scale === 0n ? "" : "≈ ") + quantityText(rounded, places);
}

export function percent(bps: bigint) {
  const absolute = bps < 0n ? -bps : bps;
  return (bps < 0n ? "−" : bps > 0n ? "+" : "") + (absolute / 100n)
    + "." + (absolute % 100n).toString().padStart(2, "0") + "%";
}

// Distribute the remaining tenths to the largest remainders. Displayed weights
// add to exactly 100.0% even when several holdings have recurring fractions.
export function weights(values: readonly bigint[]): number[] {
  const total = values.reduce((a, b) => a + b, 0n);
  if (total <= 0n || values.some(value => value < 0n)) throw new RangeError("Invalid weights");
  const shares = values.map(value => Number(value * 1000n / total));
  const remainder = values.map((value, i) => ({ i, part: value * 1000n % total }));
  remainder.sort((a, b) => a.part === b.part ? 0 : a.part > b.part ? -1 : 1);
  const left = 1000 - shares.reduce((a, b) => a + b, 0);
  for (const { i } of remainder.slice(0, left)) shares[i] = shares[i]! + 1;
  return shares;
}

// Each anchor is an offset from the end of the demo, in hours, and the
// difference from the final price in basis points. USDC has a fixed $1 quote.
const offsets = [0, 4, 9, 15, 19, 24, 40, 56, 78, 96, 115, 136, 168, 210,
  252, 292, 330, 370, 420, 470, 505, 558, 602, 640, 684, 720, 950, 1200,
  1540, 1890, 2160, 2880, 3720, 4480, 5450, 6150, 7050, 7820, 8760];
const quotes = {
  BTC: [0,-75,-25,-196,-152,-268,-174,-395,-351,-540,-567,-475,-680,-830,
    -520,-695,-716,-1100,-1040,-1360,-1270,-1510,-1320,-1725,-1690,-1580,
    -1700,-1230,-1900,-1550,-1050,-1530,-1480,-2170,-1740,-2580,-2020,-2820,-2430],
  ETH: [0,-55,85,15,192,145,145,-84,154,-200,-130,-322,-242,-580,
    -360,-380,-680,-500,-950,-720,-650,-950,-770,-890,-1160,-980,
    -1570,-1460,-1990,-1350,-2300,-1840,-2740,-1950,-2870,-3070,-2680,-3690,-3400],
  SOL: [0,-148,-102,-436,-362,-492,-680,-620,-340,-660,-850,-640,-730,-610,
    -310,-790,-590,-1090,-720,-1580,-1470,-1340,-1130,-1760,-1620,-2050,
    -1920,-2260,-1230,-1920,-2840,-2100,-2580,-2990,-1360,-2260,-3000,-3650,-3160],
  AVAX: [0,120,-35,85,290,236,120,356,230,640,530,472,520,330,
    440,640,810,620,410,620,380,210,420,130,200,40,
    -200,420,270,800,840,1220,1460,2820,760,1060,1590,1270,2100],
};

export function quote(asset: Asset, ago: number): bigint {
  if (!Number.isInteger(ago) || ago < 0 || ago > periods["1Y"].hours) {
    throw new RangeError("Outside demo history");
  }
  if (asset.symbol === "USDC" || ago === 0) return asset.price;
  const path = quotes[asset.symbol];
  const right = offsets.findIndex(hour => hour >= ago);
  const start = offsets[right - 1]!;
  const span = offsets[right]! - start;
  const step = ago - start;
  const from = path[right - 1]!;
  const to = path[right]!;
  // Stable, bounded variation between anchors. The same UTC instant keeps
  // the same price when switching ranges. These are fictional market inputs.
  const seed = Math.imul(ago, 2654435761) ^ Math.imul(ago + asset.decimals, 2246822519);
  const noise = step === span ? 0 : (seed % Math.min(180, 18 + span));
  const bps = from + Math.round((to - from) * step / span) + noise;
  return (asset.price * BigInt(10000 + bps) + 5000n) / 10000n;
}

export function quantityOf(asset: Asset, wallet: Wallet) {
  const initial = asset.symbol === "USDC" ? wallet.available : asset.balance;
  return initial + (wallet.changes?.[asset.symbol] ?? 0n);
}

export function portfolio(balance: Wallet) {
  const positions = assets.map(asset => {
    const quantity = quantityOf(asset, balance);
    return {
      asset, quantity,
      value: valueInCents(quantity, asset.decimals, asset.price),
      dayChange: changeBps(quote(asset, 24), asset.price),
    };
  });
  const values = positions.map(p => p.value);
  const total = values.reduce((sum, value) => sum + value, 0n);
  const shares = total === 0n ? values.map(() => 0) : weights(values);
  return {
    total,
    holdings: positions.map((p, i): Holding => ({ ...p, share: shares[i]! })),
  };
}

export function history(period: Period, sample: (hoursAgo: number) => bigint): Point[] {
  const { hours, stride } = periods[period];
  const points = [];
  for (let ago: number = hours; ago > 0; ago -= stride) {
    points.push({ time: END - ago * HOUR, cents: sample(ago) });
  }
  points.push({ time: END, cents: sample(0) });
  return points;
}

// Session transfers change only the final observation.
export function balanceHistory(period: Period, balance: Wallet) {
  return history(period, ago => assets.reduce((sum, asset) => {
    const amount = ago === 0 ? quantityOf(asset, balance) : asset.balance;
    return sum + valueInCents(amount, asset.decimals, quote(asset, ago));
  }, 0n));
}
