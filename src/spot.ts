// Market data never needs the selected chain, a balance or an account.
const assets = {
  ETH: ["ethereum", "eth-ethereum"],
  SOL: ["solana", "sol-solana"],
  BTC: ["bitcoin", "btc-bitcoin"],
  BNB: ["binancecoin", "bnb-binance-coin"],
  USDC: ["usd-coin", "usdc-usd-coin"],
} as const;
export type SpotAsset = keyof typeof assets;
export type Spot = { usd: number; change: number | null; time: number; source: "CoinGecko" | "CoinPaprika" };
const symbols = Object.keys(assets) as SpotAsset[];
const batch = "https://api.coingecko.com/api/v3/simple/price?ids=" + symbols.map(symbol => assets[symbol][0]).join(",")
  + "&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true";

function quote(usd: unknown, change: unknown, time: number, source: Spot["source"], now: number): Spot | undefined {
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0 || usd > 1e10 ||
    !Number.isSafeInteger(time) || time < now - 10 * 60_000 || time > now + 90_000) return;
  return { usd, time, source, change: typeof change === "number" && Number.isFinite(change) && change >= -100 ? change : null };
}

export async function walletPrices(signal: AbortSignal, request = fetch, now = Date.now()) {
  const results = new Map<SpotAsset, Spot>();
  async function load(url: string) {
    const response = await request(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" });
    if (!response.ok) throw new Error("Market data unavailable");
    return response.json();
  }
  const data = await load(batch).catch(() => undefined);
  signal.throwIfAborted();
  await Promise.all(symbols.map(async symbol => {
    const [id, alternate] = assets[symbol];
    const row = data?.[id];
    const primary = quote(row?.usd, row?.usd_24h_change,
      typeof row?.last_updated_at === "number" ? row.last_updated_at * 1000 : NaN, "CoinGecko", now);
    if (primary) { results.set(symbol, primary); return; }
    // Only retry symbols with a missing or stale price.
    const other = await load("https://api.coinpaprika.com/v1/tickers/" + alternate + "?quotes=USD").catch(() => undefined);
    if (other?.id !== alternate || other.symbol !== symbol || typeof other.last_updated !== "string") return;
    const price = other.quotes?.USD;
    const fallback = quote(price?.price, price?.percent_change_24h, Date.parse(other.last_updated), "CoinPaprika", now);
    if (fallback) results.set(symbol, fallback);
  }));
  signal.throwIfAborted();
  return results;
}
