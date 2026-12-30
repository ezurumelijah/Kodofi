import { chains, hex, object, publicId, reader, sepoliaId } from "./testnets.ts";
import { usdc } from "./usdc.ts";
import { quantityText } from "./portfolio.ts";

const wrapped = "0x4200000000000000000000000000000000000006";
export const networks = {
  sepolia: { name: "Ethereum Sepolia", id: sepoliaId, url: chains.sepolia.endpoint,
    usdc: usdc.sepolia, weth: "0xfff9976782d46cc05630d1f6ebab18b2324d6b14" },
  base: { name: "Base Sepolia", id: "0x14a34", url: "https://sepolia.base.org",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", weth: wrapped },
  op: { name: "OP Sepolia", id: "0xaa37dc", url: "https://sepolia.optimism.io",
    usdc: "0x5fd84259d66Cd46123540766Be93DFE6D43130D7", weth: wrapped },
};
export type Network = keyof typeof networks;
export const ids = Object.keys(networks) as Network[];
export type Custom = { network: Network; contract: string };
export type Token = { contract: string; symbol: string; decimals: number; units: bigint; known: boolean };
export type Snapshot = { network: Network; native?: bigint; tokens: Token[]; issues: string[]; height: bigint };

export function address(value: string) {
  const id = publicId("sepolia", "address", value).toLowerCase();
  if (/^0x0{40}$/.test(id)) throw new Error("Choose a nonzero address.");
  return id;
}

export function addCustom(items: Custom[], network: Network, value: string) {
  const contract = address(value);
  const net = networks[network];
  if (!net || !ids.includes(network)) throw new Error("Choose a supported network.");
  if ([net.usdc.toLowerCase(), net.weth].includes(contract) || items.some(i => i.network === network && i.contract === contract)) {
    throw new Error("Already included on this network.");
  }
  if (items.length >= 12) throw new Error("Remove a custom contract before adding another.");
  return [...items, { network, contract }];
}

function uint(data: unknown) {
  if (typeof data !== "string" || !/^0x[\da-f]{64}$/i.test(data)) throw new Error("Invalid ERC-20 response");
  return BigInt(data);
}

export function symbol(data: unknown) {
  if (typeof data !== "string" || !/^0x(?:[\da-f]{64}|[\da-f]{192})$/i.test(data)) throw new Error("Missing symbol");
  const body = data.slice(2);
  const dynamic = body.length === 192;
  if (dynamic && uint("0x" + body.slice(0, 64)) !== 32n) throw new Error("Invalid offset");
  const word = body.slice(-64);
  const bytes = Uint8Array.from(word.match(/../g)!, pair => parseInt(pair, 16));
  const value = new TextDecoder().decode(bytes).replace(/\0+$/, "");
  if (!/^[a-zA-Z0-9._-]{1,16}$/.test(value) ||
      (dynamic && uint("0x" + body.slice(64, 128)) !== BigInt(value.length))) throw new Error("Invalid symbol");
  return value;
}

export const displayUnits = (units: bigint, decimals: number) => decimals === 0 ? units.toString() : quantityText(units, decimals);

export async function scan(network: Network, value: string, custom: Custom[], signal: AbortSignal, request = fetch): Promise<Snapshot> {
  const owner = address(value);
  const net = networks[network];
  const read = reader(net.url, net.name, signal, request);
  const rpc = async (method: string, params: unknown[] = []) => {
    const response = await read("", JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));
    const reply = object(await response!.json());
    if (reply.id !== 1 || reply.jsonrpc !== "2.0" || reply.error || !("result" in reply)) throw new Error("RPC error");
    return reply.result;
  };
  if (await rpc("eth_chainId") !== net.id) throw new Error("Unexpected network identity.");
  const height = hex(await rpc("eth_blockNumber"));
  const block = "0x" + height.toString(16);
  const result: Snapshot = { network, height, tokens: [], issues: [] };
  const known = new Map<string, [string, number]>([[net.usdc.toLowerCase(), ["USDC", 6]], [net.weth, ["WETH", 18]]]);
  const contracts = new Set([...known.keys(), ...custom.filter(t => t.network === network).map(t => address(t.contract))]);
  const account = owner.slice(2).padStart(64, "0");
  try { result.native = hex(await rpc("eth_getBalance", [owner, block])); }
  catch { result.issues.push("ETH balance unavailable."); }
  // PublicNode requires a contract filter. Scan the catalog on Ethereum,
  // and also discover recent inbound ERC-20 transfers on the two L2s.
  if (network !== "sepolia") {
    const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    const to = "0x" + account;
    try {
      const logs = await rpc("eth_getLogs", [{ fromBlock: "0x" + (height > 199n ? height - 199n : 0n).toString(16),
        toBlock: block, topics: [transfer, null, to] }]);
      if (!Array.isArray(logs)) throw new Error();
      let found = 0;
      for (const entry of logs.slice(-100).reverse()) {
        if (entry?.removed || entry?.topics?.length !== 3 || entry.topics[0] !== transfer ||
          entry.topics[2] !== to || !/^0x[\da-f]{64}$/i.test(entry.data)) continue;
        const contract = address(entry.address);
        if (contracts.has(contract)) continue;
        contracts.add(contract);
        if (++found === 5) break;
      }
    } catch { result.issues.push("Recent token discovery unavailable."); }
  }
  for (const contract of contracts) {
    signal.throwIfAborted();
    try {
      const call = (data: string) => rpc("eth_call", [{ to: contract, data }, block]);
      const units = uint(await call("0x70a08231" + account));
      const preset = known.get(contract);
      if (!preset && !units && !custom.some(t => t.network === network && t.contract === contract)) continue;
      const [label, decimals] = preset ?? [symbol(await call("0x95d89b41")), Number(uint(await call("0x313ce567")))];
      if (!Number.isSafeInteger(decimals) || decimals > 36) throw new Error("Unsupported precision");
      result.tokens.push({ contract, symbol: label, decimals, units, known: !!preset });
    } catch { result.issues.push((known.get(contract)?.[0] ?? contract.slice(0, 10) + "…") + " unavailable."); }
  }
  signal.throwIfAborted();
  return result;
}

// Totals require all three networks and use only pinned contract identities.
// Never aggregate an arbitrary token using a self-reported symbol.
export function totals(rows: Snapshot[]) {
  const result = new Map<string, bigint>();
  for (const asset of ["ETH", "USDC", "WETH"] as const) {
    let sum = 0n;
    for (const id of ids) {
      const row = rows.find(r => r.network === id);
      const units = asset === "ETH" ? row?.native : row?.tokens.find(t => t.known &&
        t.contract === (asset === "USDC" ? networks[id].usdc.toLowerCase() : networks[id].weth))?.units;
      if (units === undefined) { sum = -1n; break; }
      sum += units;
    }
    if (sum >= 0n) result.set(asset, sum);
  }
  return result;
}
