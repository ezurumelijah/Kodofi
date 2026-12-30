import { reviewedSwap } from "./swap.ts";
import { createKeyPairSignerFromPrivateKeyBytes, getTransactionDecoder, getTransactionEncoder, signTransaction } from "@solana/kit";
import { Transaction } from "micro-eth-signer";
import { hex, networkClient, object, publicId, evmIds, isEvm, type Chain } from "./testnets.ts";
import { TransferError, UncertainSubmission } from "./sepolia.ts";
import { withVault, VaultError, type Addresses } from "./vault.ts";
import type { Connection } from "./wallets.ts";
import { decodeUsdc } from "./usdc.ts";

export const idleLimit = 5 * 60_000;

export function localConnection(chain: Chain, accounts: Addresses, backup: string, locked: () => void,
  request: typeof fetch = fetch): Connection {
  const address = accounts[chain === "bnb" ? "sepolia" : chain];
  const lifetime = new AbortController();
  let deadline = Date.now() + idleLimit;
  let timer: ReturnType<typeof setTimeout>;
  let approval: { signal: AbortSignal; expires: number; password?: string } | undefined;

  function release() {
    clearTimeout(timer);
    lifetime.abort();
    approval = undefined;
  }
  function active() {
    if (!lifetime.signal.aborted && Date.now() >= deadline) {
      release();
      locked();
    }
    return !lifetime.signal.aborted;
  }
  function schedule(event?: Event) {
    if (!active()) return;
    if (event?.isTrusted && (event.type === "pointerdown" || event.type === "keydown")) {
      deadline = Date.now() + idleLimit;
    }
    clearTimeout(timer);
    timer = setTimeout(schedule, deadline - Date.now());
  }
  if (typeof window !== "undefined") {
    for (const type of ["pointerdown", "keydown", "pageshow", "visibilitychange"]) {
      window.addEventListener(type, schedule, { signal: lifetime.signal, capture: true });
    }
    schedule();
  }

  function check() {
    if (!active() || !approval || approval.signal.aborted || Date.now() >= approval.expires) {
      throw new TransferError("Approval expired. Unlock the wallet and review again.");
    }
    return approval;
  }

  // Only the reviewed transaction can enter the signing path, once. Decrypt
  // after network preflight and clear the raw key bytes before broadcasting.
  async function sign<T>(use: (keys: Uint8Array) => Promise<T>) {
    const current = check();
    if (!current.password) throw new TransferError("Already signed. Review again.");
    const password = current.password;
    delete current.password;
    try {
      return await withVault(backup, password, async keys => {
        check();
        const result = await use(keys);
        check();
        return result;
      });
    } catch (error) {
      throw new TransferError(error instanceof VaultError ? "Incorrect wallet password. Review again."
        : "Unable to sign. Check this wallet and review again.");
    }
  }

  const session: Connection = {
    address, release,
    local: {
      async approve(password, signal, expires, submit) {
        if (approval) throw new TransferError("Another approval is pending.");
        approval = { signal, expires, password };
        try {
          check();
          return await submit();
        } finally {
          approval = undefined;
        }
      },
    },
  };

  if (chain === "devnet") {
    session.solana = {
      active,
      sign: bytes => sign(async keys => {
        const signer = await createKeyPairSignerFromPrivateKeyBytes(keys.subarray(32, 64), false);
        if (signer.address !== address) throw new Error();
        const tx = getTransactionDecoder().decode(bytes);
        const signed = await signTransaction([signer.keyPair], tx);
        return new Uint8Array(getTransactionEncoder().encode(signed));
      }),
    };
  }

  if (chain === "signet") {
    session.bitcoin = {
      active,
      sign: tx => sign(async keys => {
        if (tx.sign(keys.subarray(64)) !== tx.inputsLength) throw new Error();
        tx.finalize();
      }),
    };
  }

  if (isEvm(chain)) {
    const chainId = evmIds[chain];
    session.ethereum = {
      on() {}, removeListener() {},
      async request({ method, params }) {
        if (!active()) throw new TransferError("Wallet locked.");
        if (method === "eth_accounts") return [address];
        if (method === "eth_chainId") return chainId;
        const signals = [lifetime.signal, AbortSignal.timeout(15_000)];
        if (approval) signals.push(approval.signal);
        const client = () => networkClient(chain, AbortSignal.any(signals), request);
        if (["eth_getBalance", "eth_call", "eth_getCode", "eth_estimateGas", "eth_feeHistory", "eth_maxPriorityFeePerGas"].includes(method)) {
          return (await client()).rpc(method, params);
        }
        if (method !== "eth_sendTransaction") throw new TransferError("Unsupported request.");
        check();
        let raw: string;
        let hash: string;
        try {
          const tx = object(params?.[0]);
          const swap = chain === "sepolia" && params?.length === 1 && reviewedSwap(tx, address);
          const token = chain === "sepolia" ? decodeUsdc(tx.to, tx.data) : undefined;
          if (tx.from !== address || tx.chainId !== chainId || tx.type !== "0x2" ||
            typeof tx.to !== "string" || Object.keys(tx).length !== (token || swap ? 9 : 8) ||
            (!swap && (token ? hex(tx.value) !== 0n || token.value < 1n : hex(tx.value) === 0n || "data" in tx))) throw new Error();
          const to = publicId(chain, "address", tx.to);
          const { rpc } = await client();
          const nonce = hex(await rpc("eth_getTransactionCount", [address, "pending"]));
          const unsigned = Transaction.prepare({ chainId: BigInt(chainId), nonce, to, value: hex(tx.value),
            ...(token || swap ? { data: String(tx.data) } : {}),
            gasLimit: hex(tx.gas), maxPriorityFeePerGas: hex(tx.maxPriorityFeePerGas), maxFeePerGas: hex(tx.maxFeePerGas) });
          const signed = await sign(async keys => unsigned.signBy(keys.subarray(0, 32)));
          if (signed.sender !== address) throw new Error();
          raw = signed.toHex();
          hash = signed.hash;
        } catch (error) {
          if (error instanceof TransferError) throw error;
          throw new TransferError("Could not prepare the transfer. Review again.");
        }
        const { rpc } = await client().catch(() => {
          throw new TransferError("Could not verify the network. Nothing was submitted.");
        });
        check();
        try {
          const result = await rpc("eth_sendRawTransaction", [raw]);
          if (result === hash) return hash;
        } catch { /* A lost response leaves the signed hash available for tracking. */ }
        throw new UncertainSubmission(hash);
      },
    };
  }
  return session;
}
