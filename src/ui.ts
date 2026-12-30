import { periods, type Period } from "./portfolio.ts";

export function find<T extends Element = HTMLElement>(selector: string) {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error("Missing " + selector);
  return element;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", content = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

export function icon(id: string, className = "icon") {
  const ns = "http://www.w3.org/2000/svg";
  const shape = document.createElementNS(ns, "svg");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#" + id);
  shape.classList.add(className);
  shape.setAttribute("aria-hidden", "true");
  shape.append(use);
  return shape;
}

export function ranges(host: HTMLElement, initial: Period, onChange: (p: Period) => void) {
  for (const key of Object.keys(periods) as Period[]) {
    const button = element("button", "", key);
    button.setAttribute("aria-pressed", String(initial === key));
    button.addEventListener("click", () => {
      host.querySelector('[aria-pressed="true"]')!.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      onChange(key);
    });
    host.append(button);
  }
}

export function direction(amount: bigint) {
  return amount < 0n ? "loss" : amount > 0n ? "gain" : "flat";
}

export function downloadText(name: string, content: string, type = "text/plain") {
  const link = element("a");
  link.href = URL.createObjectURL(new Blob([content], { type: type + ";charset=utf-8" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
