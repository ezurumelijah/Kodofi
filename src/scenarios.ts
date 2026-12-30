import type { Observation } from "./transfer.ts";

type Step = Readonly<{ title: string; detail: string; event: Observation }>;
export type Scenario = Readonly<{ name: string; steps: readonly Step[] }>;

const first = { height: 18420, hash: "A" };
const replacement = { height: 18421, hash: "B" };
const received: Step = {
  title: "Transfer detected",
  detail: "Block A contains the deposit. It stays pending until three confirmations.",
  event: { kind: "included", block: first },
};
const nextBlock: Step = {
  title: "Next block added",
  detail: "A second confirmation brings the deposit closer to settlement.",
  event: { kind: "head", height: 18421 },
};
const settled: Step = {
  title: "Transfer settled",
  detail: "Three confirmations reached. The deposit moves to the available balance once.",
  event: { kind: "head", height: 18422 },
};

export const scenarios: readonly Scenario[] = [
  {
    name: "Duplicate event",
    steps: [
      received,
      {
        title: "Duplicate ignored",
        detail: "The provider sent the same receipt twice. The pending amount stays the same.",
        event: { kind: "included", block: first },
      },
      nextBlock,
      settled,
      {
        title: "Late retry ignored",
        detail: "A delayed copy of the receipt arrived after settlement. The balance holds steady.",
        event: { kind: "included", block: first },
      },
    ],
  },
  {
    name: "Chain reorg",
    steps: [
      received,
      {
        title: "Block removed",
        detail: "The network replaced block A. Its pending credit disappears while the wallet checks again.",
        event: { kind: "orphaned", hash: first.hash },
      },
      {
        title: "Transfer found again",
        detail: "The same deposit appears in block B. Confirmation counting starts again.",
        event: { kind: "included", block: replacement },
      },
      {
        title: "Old receipt ignored",
        detail: "A delayed message refers to the removed block A. Block B stays active.",
        event: { kind: "included", block: first },
      },
      {
        title: "Transfer settled",
        detail: "Two more blocks have arrived on the new chain. Only the replacement counts.",
        event: { kind: "head", height: 18423 },
      },
    ],
  },
  {
    name: "Network outage",
    steps: [
      received,
      {
        title: "Connection lost",
        detail: "The latest balance is unknown. The wallet labels its last values as stale.",
        event: { kind: "offline" },
      },
      {
        title: "Update held back",
        detail: "A single block update cannot fill the gap. The last known balance stays on screen.",
        event: { kind: "head", height: 18424 },
      },
      {
        title: "Connection restored",
        detail: "A fresh snapshot still includes block A. The wallet can trust its second confirmation.",
        event: { kind: "snapshot", block: first, head: 18421 },
      },
      settled,
    ],
  },
];
