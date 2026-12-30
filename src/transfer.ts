/** A small read model for a *single* incoming transfer on a simulated network.
 * An adapter upstream has identified the transfer and ordered these events.
 * The wire format never accepts floating-point money.
 */
export const TARGET = 3;
const SCALE = 1_000_000n;

export function units(decimal: string): bigint {
  if (!/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(decimal)) {
    throw new Error("Expected an unsigned amount with at most six decimal places");
  }
  const [whole, fraction = ""] = decimal.split(".");
  return BigInt(whole!) * SCALE + BigInt(fraction.padEnd(6, "0"));
}

export function format(amount: bigint): string {
  if (amount < 0n) throw new Error("Expected a non-negative balance");
  const whole = (amount / SCALE).toLocaleString("en-US");
  const fraction = (amount % SCALE).toString().padStart(6, "0").replace(/0+$/, "");
  return whole + "." + fraction.padEnd(2, "0");
}

type Block = Readonly<{ hash: string; height: number }>;
export type Observation =
  | { kind: "included"; block: Block }
  | { kind: "head"; height: number }
  | { kind: "orphaned"; hash: string }
  | { kind: "offline" }
  | { kind: "snapshot"; block: Block | null; head: number };

export type Transfer = Readonly<{ opening: bigint; amount: bigint }>;
export type Status = "Waiting" | "Confirming" | "Rechecking" | "Settled" | "Review";
export type Balance = Readonly<{
  available: bigint;
  pending: bigint;
  confirmations: number;
  block: Block | null;
  status: Status;
  stale: boolean;
}>;

function validateHeight(height: number) {
  if (!Number.isSafeInteger(height) || height < 0) throw new RangeError("Invalid block height");
}

/**
 * Rebuild one receipt from its history. No event increments a stored balance.
 * Repeating a delivery, even under a different delivery ID, cannot mint a second credit.
 */
export function project(transfer: Transfer, history: readonly Observation[]): Balance {
  if (transfer.opening < 0n || transfer.amount <= 0n) throw new RangeError("Invalid transfer");

  let block: Block | null = null;
  let head = 0;
  let stale = false;
  let review = false;
  const removed = new Set<string>();

  const depth = () => block ? Math.min(TARGET, head - block.height + 1) : 0;
  function validateBlock(candidate: Block) {
    validateHeight(candidate.height);
    if (!candidate.hash) throw new Error("Missing block identifier");
  }

  for (const event of history) {
    if (review) break;
    // Once disconnected, ordinary callbacks cannot prove the gap is closed.
    if (stale && event.kind !== "snapshot") continue;
    switch (event.kind) {
      case "included":
        validateBlock(event.block);
        if (removed.has(event.block.hash)) break;
        if (block && (block.hash !== event.block.hash || block.height !== event.block.height)) {
          throw new Error("Resolve conflicting inclusions with an authoritative snapshot");
        }
        block = event.block;
        head = Math.max(head, block.height);
        break;
      case "head":
        validateHeight(event.height);
        head = Math.max(head, event.height);
        break;
      case "orphaned":
        removed.add(event.hash);
        if (event.hash === block?.hash) {
          if (depth() >= TARGET) {
            review = true;
          } else {
            block = null;
            head = 0;
          }
        }
        break;
      case "offline":
        stale = true;
        break;
      case "snapshot": {
        validateHeight(event.head);
        if (event.block && event.block.height > event.head) {
          throw new Error("Snapshot head precedes inclusion");
        }
        const sameBlock = block && event.block && event.block.hash === block.hash
          && event.block.height === block.height;
        if (depth() >= TARGET && (!sameBlock || event.head < head)) {
          review = true;
          break;
        }
        if (block && !sameBlock) removed.add(block.hash);
        block = null;
        head = event.head;
        if (event.block) {
          // A canonical snapshot can supersede an earlier removal.
          removed.delete(event.block.hash);
          validateBlock(event.block);
          block = event.block;
        }
        stale = false;
        break;
      }
    }
  }

  const confirmations = depth();
  const settled = confirmations >= TARGET;
  const status = review ? "Review" : settled ? "Settled" : block ? "Confirming"
    : removed.size ? "Rechecking" : "Waiting";
  return {
    block, confirmations, status, stale,
    available: transfer.opening + (settled ? transfer.amount : 0n),
    pending: !settled && block ? transfer.amount : 0n,
  };
}
