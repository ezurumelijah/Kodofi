import { assetFor, parseAmount } from "./payments.ts";
import { changeBps, valueInCents, type Point } from "./portfolio.ts";

export const products = ["BTC", "ETH", "SOL", "BNB", "AVAX"] as const;
export type Product = typeof products[number];
export const intervals = { "24H": [3600, 24], "7D": [3600, 168], "30D": [21600, 120], "90D": [86400, 90] } as const;
export type Interval = keyof typeof intervals;
export type Position = { product: Product; quantity: bigint; unitCost: bigint };
export type Prices = Map<Product, Point[]>;

export function marketAsset(product: Product) {
  return product === "BNB" ? { symbol: "BNB", name: "BNB", decimals: 18 } : assetFor(product);
}

function usd(value: unknown) {
  const match = /^(0|[1-9]\d{0,10})(?:\.(\d{1,12}))?$/.exec(String(value));
  if (!match) throw new Error("Invalid price");
  const digits = (match[2] ?? "").padEnd(3, "0");
  const price = 100n * BigInt(match[1]!) + BigInt(digits.slice(0, 2)) + BigInt(Number(digits[2]) >= 5);
  if (!price) throw new Error("Price below one cent");
  return price;
}

export function position(product: Product, amount: string, price: string): Position {
  if (!products.includes(product) || !/^(0|[1-9]\d{0,10})(\.\d{1,2})?$/.test(price.trim())) {
    throw new Error("Enter an average cost in USD with up to two decimal places.");
  }
  const unitCost = usd(price.trim());
  const asset = marketAsset(product);
  const quantity = parseAmount(amount, asset);
  if (valueInCents(quantity, asset.decimals, unitCost) === 0n) throw new Error("Enter a holding worth at least one cent.");
  return { product, quantity, unitCost };
}

// Open buckets are excluded. Finish the line at the most recent trade.
// Align historical closes by timestamp, never by their order in the response.
export function priceSeries(raw: unknown, trade: unknown, period: Interval, now: number): Point[] {
  const [granularity, size] = intervals[period];
  const step = granularity * 1000;
  const boundary = Math.floor(now / step) * step;
  const ticker = trade as { time?: unknown; price?: unknown };
  if (!Array.isArray(raw) || !raw.length || raw.length > 500 || typeof ticker?.time !== "string" ||
    typeof ticker.price !== "string") throw new Error("Missing market data");
  const time = Date.parse(ticker.time);
  if (!Number.isSafeInteger(time) || time < now - 15 * 60_000 || time > now + 90_000) throw new Error("Stale price");
  const points = new Map<number, bigint>();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 5 || !Number.isSafeInteger(row[0]) || row[0] % granularity !== 0 ||
      !Number.isFinite(row[4]) || row[4] <= 0) throw new Error("Malformed candle");
    const close = row[0] * 1000 + step;
    if (close > boundary || close < boundary - size * step) continue;
    if (points.has(close)) throw new Error("Duplicate time");
    points.set(close, usd(row[4]));
  }
  const result: Point[] = [];
  for (let i = size; i > 0; i--) {
    const t = boundary - i * step;
    const cents = points.get(t);
    if (cents === undefined) throw new Error("Incomplete price history");
    result.push({ time: t, cents });
  }
  result.push({ time, cents: usd(ticker.price) });
  return result;
}

export async function prices(product: Product, period: Interval, signal: AbortSignal, request = fetch, now = Date.now()) {
  if (!products.includes(product)) throw new Error("Unsupported product");
  const base = "https://api.exchange.coinbase.com/products/" + product + "-USD/";
  const load = async (path: string) => {
    const response = await request(base + path, { signal, credentials: "omit", redirect: "error",
      cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Price feed unavailable");
    return response.json();
  };
  const [candles, trade] = await Promise.all([load("candles?granularity=" + intervals[period][0]), load("ticker")]);
  return priceSeries(candles, trade, period, now);
}

export function performance(positions: Position[], quotes: Prices) {
  if (!positions.length) return;
  let cost = 0n;
  const data: Point[] = [];
  for (const { product, quantity, unitCost } of positions) {
    const series = quotes.get(product);
    if (!series?.length) return;
    const decimals = marketAsset(product).decimals;
    cost += valueInCents(quantity, decimals, unitCost);
    if (!data.length) for (const p of series) data.push({ time: p.time, cents: 0n });
    if (series.length !== data.length) return;
    for (const [i, point] of series.entries()) {
      const current = data[i]!;
      if (i === data.length - 1) current.time = Math.max(current.time, point.time);
      else if (point.time !== current.time) return;
      current.cents += valueInCents(quantity, decimals, point.cents);
    }
  }
  const value = data.at(-1)!.cents;
  return { data, cost, value, pnl: value - cost, bps: changeBps(cost, value) };
}
