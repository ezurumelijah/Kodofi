import { usdc } from "./usdc.ts";

export const router = "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E";
// Sepolia emits native transfers from the EIP-7708 system address.
const native = "0xfffffffffffffffffffffffffffffffffffffffe";
const transfer = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const approval = "0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925";
const topic = (address: string) => "0x" + address.slice(2).toLowerCase().padStart(64, "0");

export type SwapDetails = {
  usdcApproved?: bigint;
  usdcReceived?: bigint;
  reverseSwap?: { usdcPaid: bigint; ethReceived: bigint };
};

// Call only after checking a successful Sepolia receipt against the transaction.
// The transfer counterparty can be a pool. Never substitute the quote, a WETH
// withdrawal or the account's total ETH balance for a native credit.
export function swapDetails(logs: unknown, owner: string, to: string | null, value: bigint,
  hash: string, blockHash: string): SwapDetails {
  if (!Array.isArray(logs)) return {};
  const account = topic(owner);
  const spender = topic(router);
  const amount = (contract: string, event: string, from: string | null, recipient: string | null) => {
    let found: bigint | undefined;
    for (const log of logs) {
      if (typeof log?.address !== "string" || log.address.toLowerCase() !== contract.toLowerCase() ||
        !Array.isArray(log.topics) || log.topics[0] !== event ||
        (from && log.topics[1] !== from) || (recipient && log.topics[2] !== recipient)) continue;
      if (found !== undefined || log.removed !== false || log.transactionHash !== hash || log.blockHash !== blockHash ||
        log.topics.length !== 3 || log.topics[1] === log.topics[2] ||
        !log.topics.slice(1).every((v: unknown) => typeof v === "string" && /^0x0{24}[a-f0-9]{40}$/.test(v)) ||
        typeof log.data !== "string" || !/^0x[0-9a-f]{64}$/i.test(log.data)) return;
      found = BigInt(log.data);
    }
    return found;
  };
  if (to?.toLowerCase() === usdc.sepolia.toLowerCase() && value === 0n) {
    const usdcApproved = amount(usdc.sepolia, approval, account, spender);
    return usdcApproved === undefined ? {} : { usdcApproved };
  }
  if (to?.toLowerCase() !== router.toLowerCase()) return {};
  if (value > 0n) {
    const usdcReceived = amount(usdc.sepolia, transfer, null, account);
    return usdcReceived ? { usdcReceived } : {};
  }
  const usdcPaid = amount(usdc.sepolia, transfer, account, null);
  const ethReceived = amount(native, transfer, spender, account);
  return usdcPaid && ethReceived ? { reverseSwap: { usdcPaid, ethReceived } } : {};
}
