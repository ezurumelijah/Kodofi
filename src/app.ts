import { find } from "./ui.ts";
import { pauseWallet, restoreReceive, setupWalletViews, showWalletView, walletAsset, type WalletView, type RecordRequest } from "./testnet-ui.ts";
import { showMarkets } from "./market-ui.ts";
import { showWalletPrices } from "./spot-ui.ts";
import "./tokens-ui.ts";

if (location.protocol === "file:") find("#download").remove();

type Route = WalletView | "#prices" | "#tokens";
const pages: Record<Route, string> = {
  "#wallet": "#testnets", "#swap": "#testnets", "#send": "#testnets", "#receive": "#testnets",
  "#transaction": "#testnets", "#prices": "#markets", "#tokens": "#tokens",
};
const aliases: Record<string, Route> = {
  "#history": "#wallet", "#testnets": "#wallet", "#balances": "#wallet", "#portfolio": "#wallet", "#overview": "#wallet", "#markets": "#prices",
};
let previous: Route | undefined;
let viewingActivityRecord = false;

function navigate(request?: RecordRequest) {
  for (const dialog of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) dialog.close();
  const hash = location.hash;
  const route = Object.hasOwn(pages, hash) ? hash as Route : Object.hasOwn(aliases, hash) ? aliases[hash]! : "#wallet";
  if (hash && route !== hash) {
    try { history.replaceState(null, "", route); } catch { /* Restricted webview */ }
  }
  const resumeActivity = viewingActivityRecord && route === "#wallet";
  viewingActivityRecord = route === "#transaction" && !!request?.fromActivity;
  find("#wallet-return span").textContent = viewingActivityRecord ? "Back to activity" : "Back to wallet";
  const page = find(pages[route]);
  for (const main of document.querySelectorAll("main")) main.hidden = main !== page;
  if (route === "#prices" || route === "#tokens") {
    pauseWallet();
  } else {
    showWalletView(route, request);
  }
  showWalletPrices(route === "#wallet");
  showMarkets(route === "#prices", route === "#prices" && previous === "#wallet" ? walletAsset() : undefined);
  const active = route === "#prices" || route === "#swap" ? route : "#wallet";
  for (const link of document.querySelectorAll(".views a")) {
    if (link.getAttribute("href") === active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  const title = page.querySelector("h1")!;
  title.tabIndex = -1;
  document.title = "Kodofi · " + title.textContent;
  if (previous) title.focus({ preventScroll: true });
  previous = route;
  if (resumeActivity && !find("#accounts-content").hidden) {
    find("#feed-title").focus({ preventScroll: true });
    find("#account-feed").scrollIntoView({ block: "start" });
  } else if (hash === "#history") find("#balances").scrollIntoView();
  else window.scrollTo(0, 0);
}

// Change the screen immediately, including its active tab and signing state.
// Only the view name goes in the URL. Transfer details stay in memory.
function go(route: Route, request?: RecordRequest) {
  if (location.hash !== route) {
    try { history.pushState(null, "", route); }
    catch {
      // An embedded browser may allow hash navigation but block pushState.
      pending = request;
      location.hash = route;
      return;
    }
  }
  navigate(request);
}
let pending: RecordRequest | undefined;
setupWalletViews(request => go(request.transaction ? "#transaction" : "#wallet", request));
for (const link of document.querySelectorAll<HTMLAnchorElement>("main a[href^='#'], header a[href^='#']")) {
  link.addEventListener("click", event => {
    if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
      !Object.hasOwn(pages, link.hash)) return;
    event.preventDefault();
    if (link.hash === previous) window.scrollTo(0, 0);
    else {
      go(link.hash as Route);
      if (event.isTrusted && link.hash === "#receive") void restoreReceive();
    }
  });
}
window.addEventListener("hashchange", () => {
  const request = pending;
  pending = undefined;
  navigate(request);
});
window.addEventListener("pageshow", event => { if (event.persisted) navigate(); });
navigate();

// A handoff opens the chooser only. Requesting access still needs a wallet tap.
if (!location.hash && ["?connect=metamask", "?connect=bnb", "?connect=solana"].includes(location.search)) {
  const target = location.search;
  try { history.replaceState(null, "", location.pathname); } catch { /* Some webviews restrict history changes. */ }
  if (target === "?connect=bnb") find<HTMLButtonElement>("[data-chain=bnb]").click();
  if (target === "?connect=solana") find<HTMLButtonElement>("[data-chain=devnet]").click();
  find<HTMLButtonElement>("#net-connect").click();
}
