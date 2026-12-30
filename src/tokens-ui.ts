import { addCustom, address, displayUnits, ids, networks, scan, totals, type Custom, type Network, type Snapshot } from "./tokens.ts";
import { find, element } from "./ui.ts";

const owner = find<HTMLInputElement>("#token-owner");
const form = find<HTMLFormElement>("#scan-form");
const contract = find<HTMLInputElement>("#custom-contract");
const chain = find<HTMLSelectElement>("#custom-network");
const customForm = find<HTMLFormElement>("#custom-form");
const status = find("#scan-status");
const results = find("#token-results");
const summary = find("#token-totals");
const button = find<HTMLButtonElement>("#scan-start");
const note = find("#custom-note");
let custom: Custom[] = [];
let job: AbortController | undefined;

function resetResults() {
  job?.abort();
  job = undefined;
  results.replaceChildren();
  summary.replaceChildren();
  status.textContent = "";
  button.disabled = false;
}

function customList() {
  find("#custom-list").replaceChildren(...custom.map(item => {
    const row = element("div", "row token-custom");
    const description = element("span", "", networks[item.network].name);
    description.append(element("code", "", item.contract));
    const remove = element("button", "", "Remove");
    remove.onclick = () => {
      custom = custom.filter(t => t !== item);
      resetResults();
      note.textContent = "Contract removed. Scan again to update balances.";
      customList();
    };
    row.append(description, remove);
    return row;
  }));
}

customForm.onsubmit = e => {
  e.preventDefault();
  try {
    custom = addCustom(custom, chain.value as Network, contract.value);
    resetResults();
    customList();
    contract.value = "";
    note.textContent = "Added for this tab. Select Scan balances to check the token.";
  } catch (e) { note.textContent = e instanceof Error ? e.message : "Check the contract address."; }
};

function renderBalances(rows: Snapshot[]) {
  const combined = totals(rows);
  summary.replaceChildren(...["ETH", "USDC", "WETH"].map(asset => {
    const box = element("div");
    const units = combined.get(asset);
    box.append(element("span", "", "Total test " + asset), element("strong", "",
      units === undefined ? "Incomplete" : displayUnits(units, asset === "USDC" ? 6 : 18)));
    return box;
  }));
  results.replaceChildren(...ids.map(id => {
    const row = rows.find(item => item.network === id);
    const card = element("article", "surface token-network");
    card.append(element("h2", "", networks[id].name));
    if (!row) {
      card.append(element("p", "", "Network unavailable or identity check failed."));
      return card;
    }
    card.append(element("p", "", "Block " + row.height.toLocaleString("en-US")));
    if (row.native !== undefined) card.append(element("strong", "", displayUnits(row.native, 18) + " ETH"));
    for (const item of row.tokens) {
      card.append(element("strong", "", displayUnits(item.units, item.decimals) + " " + item.symbol));
      if (!item.known) card.append(element("small", "", "Unverified token · Excluded from totals"));
      card.append(element("code", "", item.contract));
    }
    for (const issue of row.issues) card.append(element("small", "", issue));
    return card;
  }));
}

owner.oninput = resetResults;
form.onsubmit = async e => {
  e.preventDefault();
  resetResults();
  let id: string;
  try { id = address(owner.value); } catch { status.textContent = "Enter a valid nonzero Ethereum address."; return; }
  const current = job = new AbortController();
  button.disabled = true;
  status.textContent = "Checking three networks…";
  const responses = await Promise.allSettled(ids.map(key => scan(key, id, custom,
    AbortSignal.any([current.signal, AbortSignal.timeout(25_000)]))));
  if (current !== job) return;
  job = undefined;
  button.disabled = false;
  const rows = responses.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
  status.textContent = rows.length + " of 3 networks responded · " + new Date().toLocaleTimeString() +
    (rows.some(row => row.issues.length) || rows.length < ids.length ? " · Some results are unavailable." : "");
  renderBalances(rows);
};

export function clearTokens() {
  resetResults();
  form.reset();
  customForm.reset();
  find<HTMLDetailsElement>("#custom-tokens").open = false;
  note.textContent = "";
  custom = [];
  customList();
}

find("#token-clear").onclick = clearTokens;
window.addEventListener("pagehide", clearTokens);
