import { canReplay, restoreEntry, startSession, type Session, type Draft } from "./payments.ts";
import { OPENING_USDC } from "./portfolio.ts";
import { scenarios } from "./scenarios.ts";
import { project, units } from "./transfer.ts";

export type Replay = Readonly<{ active: number; cursor: number; amount: bigint; time: number }>;
export type Wallet = Readonly<{ session: Session; replay: Replay }>;
export const storageKey = "kodofi.demo.v1";
const limit = units("9999");

export function newWallet(): Wallet {
  const id = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(16).toUpperCase().padStart(8, "0");
  return { session: startSession(id), replay: { active: 0, cursor: 0, amount: units("125"), time: Date.now() } };
}

export function balanceAt(replay: Replay) {
  const steps = scenarios[replay.active]!.steps.slice(0, replay.cursor + 1);
  return project({ opening: OPENING_USDC, amount: replay.amount }, steps.map(step => step.event));
}

// Store inputs only. Quotes, balances, IDs and fees are recomputed on load.
export function serialize({ session, replay }: Wallet) {
  return JSON.stringify({
    version: 1, account: session.account,
    replay: { ...replay, amount: String(replay.amount) },
    entries: session.entries.map(({ draft, time, opening }) => ({ draft, time, opening: String(opening) })),
  });
}

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error("Invalid saved demo wallet");
}

function validTime(time: number) {
  return Number.isSafeInteger(time) && time > 0 && time < 253402300800000;
}

function readUnits(value: string) {
  check(typeof value === "string" && /^\d{1,11}$/.test(value));
  return BigInt(value);
}

export function deserialize(raw: string): Wallet {
  const saved = JSON.parse(raw);
  check(saved.version === 1 && typeof saved.account === "string" && /^[A-F0-9]{8}$/.test(saved.account));
  const { active, cursor, time } = saved.replay;
  const amount = readUnits(saved.replay.amount);
  check(Number.isInteger(active) && Number.isInteger(cursor) && !!scenarios[active]?.steps[cursor]);
  check(validTime(time) && amount > 0n && amount <= limit && Array.isArray(saved.entries));
  const replay = { active, cursor, time, amount };
  let session = startSession(saved.account);
  for (const item of saved.entries) {
    const { direction, symbol, network, recipient, amount }: Draft = item.draft;
    check(direction === "send" || direction === "receive");
    check([symbol, network, recipient, amount].every(field => typeof field === "string" && field.length <= 90));
    const opening = readUnits(item.opening);
    check(validTime(item.time) && opening >= OPENING_USDC && opening <= OPENING_USDC + limit);
    // Only the available USDC from the simulator affected this past quote.
    const receipt = project({ opening, amount: 1n }, []);
    check(canReplay(session, receipt));
    session = restoreEntry({ direction, symbol, network, recipient, amount }, session, receipt, item.time);
  }
  check(canReplay(session, balanceAt(replay)));
  return { session, replay };
}

export function openWallet(storage: Pick<Storage, "getItem" | "setItem"> | null, warn: (text: string) => void) {
  let previous: string | null = null;
  let wallet: Wallet;
  try {
    previous = storage?.getItem(storageKey) ?? null;
    wallet = previous === null ? newWallet() : deserialize(previous);
  } catch {
    storage = null;
    warn("Saved data is unavailable. This tab is temporary. Your existing data will stay untouched.");
    wallet = newWallet();
  }

  function save(next: Wallet) {
    if (!storage) return;
    try {
      if (storage.getItem(storageKey) !== previous) {
        warn("Another tab changed the wallet. Reload to use its changes. This tab can no longer save.");
        storage = null;
        return;
      }
      const raw = serialize(next);
      if (raw === previous) return;
      storage.setItem(storageKey, raw);
      previous = raw;
    } catch {
      storage = null;
      warn("Browser storage is unavailable. New activity will be lost on reload.");
    }
  }
  return { wallet, save };
}
