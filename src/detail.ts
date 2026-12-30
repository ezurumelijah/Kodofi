import { drawChart } from "./chart.ts";
import { changeBps, dollars, history, percent, periods, quantityText, quote, type Holding, type Period } from "./portfolio.ts";
import { direction, element, find, icon, ranges } from "./ui.ts";

const dialog = find<HTMLDialogElement>("#asset-dialog");
const close = () => dialog.close();
find("#close-asset").addEventListener("click", close);
find("#open-receipt").addEventListener("click", close);
dialog.addEventListener("click", event => {
  if (event.target !== dialog) return;
  const { left, top, bottom, right } = dialog.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
});

export function openAsset({ asset, value, quantity, share }: Holding, masked: boolean, stale: boolean) {
  dialog.dataset.symbol = asset.symbol;
  const price = (hours: number) => quote(asset, hours);
  const day = history("24H", price).map(p => p.cents);
  find("#asset-title").replaceChildren(icon(asset.symbol, "coin"), asset.name, element("span", "", asset.symbol));
  find("#quote").textContent = dollars(asset.price);
  find("#units-held").textContent = masked ? "••••••" : quantityText(quantity, asset.decimals) + " " + asset.symbol;
  find("#holding-value").textContent = masked ? "••••••" : dollars(value);
  find("#share").textContent = (share / 10).toFixed(1) + "%";
  find("#low").textContent = dollars(day.reduce((a, b) => a < b ? a : b));
  find("#high").textContent = dollars(day.reduce((a, b) => a > b ? a : b));
  find("#open-receipt").hidden = asset.symbol !== "USDC";
  find(".facts dt").textContent = stale && asset.symbol === "USDC" ? "Last known" : "Available";
  function draw(period: Period) {
    const points = history(period, price);
    const change = changeBps(points[0]!.cents, asset.price);
    const chart = find("#price-trend");
    chart.className = direction(change);
    find("#quote-change").replaceChildren(
      element("strong", direction(change), percent(change)),
      element("span", "", "Past " + periods[period].label),
    );
    drawChart(chart, points, period, asset.name + " price");
  }
  const buttons = find("#asset-periods");
  buttons.replaceChildren();
  ranges(buttons, "7D", draw);
  draw("7D");
  dialog.showModal();
  dialog.scrollTop = 0;
}
