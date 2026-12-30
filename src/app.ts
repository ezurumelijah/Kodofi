import { find } from "./ui.ts";
import { leaveTestnets } from "./testnet-ui.ts";
import { showAccounts } from "./accounts-ui.ts";
import { showMarkets } from "./market-ui.ts";
import "./tokens-ui.ts";

if (location.protocol === "file:") find("#download").remove();

const routes = ["#testnets", "#balances", "#history", "#markets", "#tokens"];
function navigate() {
  for (const open of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) open.close();
  // Keep old bookmarks working without loading simulated balances or receipts.
  const hash = location.hash;
  const current = routes.includes(hash) ? hash : ["#overview", "#portfolio"].includes(hash) ? "#balances" : "#testnets";
  if (hash && current !== hash) {
    try { history.replaceState(null, "", current); } catch { /* Restricted webview */ }
  }
  for (const selector of routes) {
    const page = find(selector);
    page.hidden = selector !== current;
    if (!page.hidden) document.title = "Kodofi · " + page.querySelector("h1")!.textContent;
  }
  if (current !== "#testnets") leaveTestnets();
  showMarkets(current === "#markets");
  showAccounts(current);
  for (const link of document.querySelectorAll(".views a")) {
    if (link.getAttribute("href") === (current === "#tokens" ? "#balances" : current)) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", navigate);
navigate();

// A handoff opens the chooser only. Requesting access still needs a wallet tap.
if (!location.hash && (location.search === "?connect=metamask" || location.search === "?connect=solana")) {
  const devnet = location.search === "?connect=solana";
  try { history.replaceState(null, "", location.pathname); } catch { /* Some webviews restrict history changes. */ }
  if (devnet) find<HTMLButtonElement>("[data-chain=devnet]").click();
  find<HTMLButtonElement>("#net-connect").click();
}
