export const spotUrl = "https://api.coingecko.com/api/v3/simple/price?ids=ethereum,solana,bitcoin,binancecoin,usd-coin"
  + "&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true";

export function samplePrices(now = Date.now()) {
  return Object.fromEntries(Object.entries({ ethereum: 2100, solana: 125, bitcoin: 61000, binancecoin: 635, "usd-coin": 0.9999 })
    .map(([id, usd]) => [id, { usd, usd_24h_change: id === "solana" ? -2.4 : 1.25, last_updated_at: Math.floor(now / 1000) }]));
}

export const fulfillPrices = route => route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: samplePrices() });
