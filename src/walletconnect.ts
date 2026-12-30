import { reviewedSwap } from "./swap.ts";
import { base58, base64 } from "@scure/base";
import { getTransactionDecoder, getTransactionEncoder, signatureBytes } from "@solana/kit";
import { chains, devnetGenesis, hex, networkClient, object, publicId, evmIds, type EvmChain, sepoliaId } from "./testnets.ts";
import { decodeUsdc } from "./usdc.ts";
import type { Connection, Ethereum } from "./wallets.ts";

export const network = "eip155:" + BigInt(sepoliaId);
const evmNetwork = (chain: EvmChain) => "eip155:" + BigInt(evmIds[chain]);
const evmProposal = (chain: EvmChain) => ({ optionalNamespaces: { eip155: {
  chains: [evmNetwork(chain)], methods: ["eth_sendTransaction"], events: ["chainChanged", "accountsChanged"],
} } });
export const proposal = evmProposal("sepolia");
export const solanaNetwork = "solana:" + devnetGenesis.slice(0, 32);
export const solanaProposal = { optionalNamespaces: { solana: {
  chains: [solanaNetwork], methods: ["solana_signTransaction"], events: ["chainChanged", "accountsChanged"],
} } };
type PairingChain = NonNullable<Connection["paired"]>["chain"];

type Namespace = { accounts: string[]; methods: string[] };
type Session = {
  topic: string; expiry: number; namespaces: Record<string, Namespace>;
  peer: { metadata: { name: string } };
};
type Changes = {
  session_delete: { topic: string };
  session_expire: { topic: string };
  session_event: { topic: string; params: { chainId: string; event: { name: string; data: unknown } } };
  session_update: { topic: string; params: { namespaces: Session["namespaces"] } };
};
export interface PairingClient {
  connect(options: typeof proposal | typeof solanaProposal): Promise<{ uri?: string | undefined; approval(): Promise<Session> }>;
  session: { get(topic: string): Session };
  request(options: { topic: string; chainId: string; request:
    { method: "eth_sendTransaction"; params: unknown[] } |
    { method: "solana_signTransaction"; params: { transaction: string } } }): Promise<unknown>;
  disconnect(options: { topic: string; reason: { code: number; message: string } }): Promise<void>;
  core: { pairing: { disconnect(options: { topic: string }): Promise<void> } };
  on<K extends keyof Changes>(event: K, listener: (args: Changes[K]) => void): void;
  off<K extends keyof Changes>(event: K, listener: (args: Changes[K]) => void): void;
}

export class PairingError extends Error {}

export function pairingDetails(uri: string) {
  const match = /^wc:([0-9a-f]{64})@2\?([^#\s]+)$/i.exec(uri);
  if (!match || uri.length > 1024) throw new PairingError("Invalid WalletConnect code. Try again.");
  const params = new URLSearchParams(match[2]);
  const expiry = Number(params.get("expiryTimestamp")) * 1000;
  if (params.get("relay-protocol") !== "irn" || !/^[a-f0-9]{64}$/i.test(params.get("symKey") ?? "") ||
    !Number.isSafeInteger(expiry) || expiry <= Date.now()) throw new PairingError("Pairing code expired or invalid. Try again.");
  return { topic: match[1]!, expiry };
}

function permitted(chain: PairingChain, namespaces: Session["namespaces"]) {
  const solana = chain === "devnet";
  const id = solana ? solanaNetwork : evmNetwork(chain);
  const ns = namespaces[id] ?? namespaces[solana ? "solana" : "eip155"];
  const prefix = id + ":";
  if (ns?.methods.includes(solana ? "solana_signTransaction" : "eth_sendTransaction")) {
    const entry = ns.accounts.find(a => a.startsWith(prefix));
    const account = entry?.slice(prefix.length);
    if (account && account.trim() === account && !/^0x0{40}$|^1{32}$/i.test(account)) {
      return publicId(chain, "address", account);
    }
  }
  throw new PairingError("Enable " + chains[chain].label + " in your wallet and approve a test account that supports transactions.");
}

function checkTransaction(params: unknown[], address: string, chain: EvmChain) {
  const tx = object(params[0]);
  if (chain === "sepolia" && params.length === 1 && reviewedSwap(tx, address)) return;
  const token = chain === "sepolia" ? decodeUsdc(tx.to, tx.data) : undefined;
  if (params.length !== 1 || tx.chainId !== evmIds[chain] || tx.from !== address || tx.type !== "0x2" ||
    typeof tx.to !== "string" || Object.keys(tx).length !== (token ? 9 : 8) ||
    hex(tx.gas) < 21000n || hex(tx.maxFeePerGas) < hex(tx.maxPriorityFeePerGas) ||
    (token ? token.value < 1n || hex(tx.value) !== 0n : "data" in tx || hex(tx.value) < 1n)) {
    throw new Error("Unsupported WalletConnect request.");
  }
  const recipient = publicId(chain, "address", token?.to ?? tx.to);
  if (/^0x0{40}$/i.test(recipient) || recipient.toLowerCase() === address.toLowerCase()) throw new Error("Invalid recipient.");
}

function endSession(client: PairingClient, topic: string) {
  void client.disconnect({ topic, reason: { code: 6000, message: "User disconnected." } }).catch(() => {});
}

// The Devnet transfer module builds the reviewed message and verifies both
// the returned message and its signature before it can submit to Devnet.
async function signDevnet(client: PairingClient, topic: string, address: string, bytes: Uint8Array) {
  const unsigned = getTransactionDecoder().decode(bytes);
  const [payer] = Object.keys(unsigned.signatures);
  if (payer !== address || Object.keys(unsigned.signatures).length !== 1 || Object.values(unsigned.signatures)[0] !== null) {
    throw new PairingError("The transaction needs a different signer.");
  }
  const result = object(await client.request({ topic, chainId: solanaNetwork, request: {
    method: "solana_signTransaction", params: { transaction: base64.encode(bytes) },
  } }));
  if (typeof result.transaction === "string" && result.transaction.length <= 1644) {
    const signed = base64.decode(result.transaction);
    if (signed.length === bytes.length) return signed;
  } else if (typeof result.signature === "string" && result.signature.length <= 88) {
    const signature = signatureBytes(base58.decode(result.signature));
    return new Uint8Array(getTransactionEncoder().encode({ ...unsigned, signatures: { [address]: signature } }));
  }
  throw new PairingError("Invalid Solana wallet response.");
}

function pairedWallet(client: PairingClient, chain: PairingChain, initial: Session, changed: () => void,
  read: typeof fetch, closePairing: () => void): Connection {
  const topic = initial.topic;
  const address = permitted(chain, initial.namespaces);
  const lifetime = new AbortController();
  const expiry = Math.min(initial.expiry * 1000, Date.now() + 60 * 60_000);
  if (!Number.isSafeInteger(initial.expiry) || expiry <= Date.now()) throw new PairingError("Session expired. Pair again.");
  const name = initial.peer.metadata.name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 40) || "Wallet";
  const same = (value: unknown) => typeof value === "string" && (chain === "devnet"
    ? value === address : value.toLowerCase() === address.toLowerCase());
  const expired = () => finish(true);
  const timer = setTimeout(expired, expiry - Date.now());
  const deleted = (event: Changes["session_delete"]) => { if (event.topic === topic) finish(true, false); };
  const updated = (event: Changes["session_update"]) => {
    if (event.topic !== topic) return;
    try { if (same(permitted(chain, event.params.namespaces))) return; } catch { /* Access revoked. */ }
    finish(true);
  };
  const event = ({ topic: id, params }: Changes["session_event"]) => {
    if (id !== topic) return;
    const { name, data } = params.event;
    const wrongChain = name === "chainChanged" && (chain === "devnet"
      ? data !== solanaNetwork && data !== solanaNetwork.slice(7)
      : data !== evmIds[chain] && data !== Number(evmIds[chain]) && data !== String(Number(evmIds[chain])));
    const wrongAccount = name === "accountsChanged" && (!Array.isArray(data) || !same(data[0]));
    if (wrongChain || wrongAccount) finish(true);
  };
  client.on("session_delete", deleted);
  client.on("session_expire", deleted);
  client.on("session_event", event);
  client.on("session_update", updated);
  function finish(notify: boolean, remote = true) {
    if (lifetime.signal.aborted) return;
    clearTimeout(timer);
    lifetime.abort();
    client.off("session_delete", deleted);
    client.off("session_expire", deleted);
    client.off("session_event", event);
    client.off("session_update", updated);
    if (remote) endSession(client, topic);
    closePairing();
    if (notify) changed();
  }
  function active() {
    lifetime.signal.throwIfAborted();
    try {
      const session = client.session.get(topic);
      if (session.expiry * 1000 > Date.now() && expiry > Date.now() && same(permitted(chain, session.namespaces))) return;
    } catch { /* A suspended browser may have missed a session event. */ }
    finish(true);
    throw new PairingError("Wallet permission changed. Pair again.");
  }
  function available() {
    try { active(); return true; } catch { return false; }
  }
  const session = { address, paired: { name, expiry, chain, active: available }, release: () => finish(false) };
  if (chain === "devnet") {
    return { ...session, solana: {
      active: available,
      async sign(bytes) {
        active();
        const signed = await signDevnet(client, topic, address, bytes);
        active();
        return signed;
      },
    } };
  }
  const ethereum: Ethereum = {
    on() {}, removeListener() {},
    async request({ method, params = [] }) {
      active();
      if (method === "eth_accounts") return [address];
      if (method === "eth_chainId") return evmIds[chain];
      if (method === "eth_sendTransaction") {
        checkTransaction(params, address, chain);
        return client.request({ topic, chainId: evmNetwork(chain), request: { method, params } });
      }
      if (!["eth_getBalance", "eth_call", "eth_getCode", "eth_estimateGas", "eth_feeHistory", "eth_maxPriorityFeePerGas"].includes(method)) {
        throw new Error("Unsupported WalletConnect method.");
      }
      const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(15_000)]);
      const { rpc } = await networkClient(chain, signal, read);
      active();
      return rpc(method, params);
    },
  };
  return { ...session, ethereum };
}

export async function pair(client: PairingClient, chain: PairingChain, signal: AbortSignal, display: (uri: string, expires: number) => void,
  changed: () => void, read = fetch): Promise<Connection> {
  signal.throwIfAborted();
  const { uri, approval } = await client.connect(chain === "devnet" ? solanaProposal : evmProposal(chain));
  const result = approval();
  let details: ReturnType<typeof pairingDetails> | undefined;
  let closed = false;
  function closePairing() {
    if (closed) return;
    closed = true;
    if (details) void client.core.pairing.disconnect({ topic: details.topic }).catch(() => {});
  }
  signal.addEventListener("abort", closePairing, { once: true });
  try {
    if (!uri) throw new PairingError("No pairing code received. Try again.");
    details = pairingDetails(uri);
    signal.throwIfAborted();
    display(uri, details.expiry);
    const session = await result;
    signal.throwIfAborted();
    if (Date.now() >= details.expiry) throw new PairingError("Pairing code expired. Try again.");
    return pairedWallet(client, chain, session, changed, read, closePairing);
  } catch (error) {
    closePairing();
    // Closing the dialog does not dismiss an approval already shown on a phone.
    void result.then(session => endSession(client, session.topic), () => {});
    throw error;
  } finally {
    signal.removeEventListener("abort", closePairing);
  }
}
