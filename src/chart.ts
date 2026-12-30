import { dollars, type Period, type Point } from "./portfolio.ts";

const ns = "http://www.w3.org/2000/svg";

function svg(tag: string, attrs: Record<string, string | number> = {}) {
  const el = document.createElementNS(ns, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

function coords(data: Point[]) {
  const first = data[0]!.time;
  const duration = data.at(-1)!.time - first;
  const min = data.reduce((low, p) => p.cents < low ? p.cents : low, data[0]!.cents);
  const max = data.reduce((high, p) => p.cents > high ? p.cents : high, data[0]!.cents);
  // Only normalized drawing coordinates need floating point.
  return data.map(({ time, cents }) => ({
    x: 100 * (time - first) / duration,
    y: min === max ? 50 : 92 - Number(8400n * (cents - min) / (max - min)) / 100,
  }));
}

function plot(data: Point[]) {
  const points = coords(data);
  const path = "M" + points.map(({ x, y }) => x.toFixed(2) + " " + y.toFixed(2)).join(" L");
  const line = svg("path", { d: path, fill: "none", stroke: "currentColor",
    "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" });
  const chart = svg("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" });
  chart.append(line);
  return { points, path, chart };
}

export function sparkline(data: Point[]) {
  const { chart } = plot(data);
  const change = data.at(-1)!.cents - data[0]!.cents;
  chart.classList.add("spark", change < 0n ? "loss" : change > 0n ? "gain" : "flat");
  return chart;
}

export function ringSegment(offset: number, share: number, color: string) {
  const visible = Math.max(0, share - 6);
  return svg("circle", {
    cx: 60, cy: 60, r: 50, fill: "none", stroke: color, "stroke-width": 15,
    pathLength: 1000, "stroke-dasharray": visible + " " + (1000 - visible),
    "stroke-dashoffset": -offset, transform: "rotate(-90 60 60)",
  });
}

function dateText(time: number, period: Period, full = false) {
  const date = new Date(time);
  const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const hour = date.toISOString().slice(11, 16);
  if (full) return day + ", " + date.getUTCFullYear() + " · " + hour + " UTC";
  if (period === "24H") return hour;
  if (period === "1Y") return date.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
  return day;
}

export function drawChart(host: HTMLElement, data: Point[], period: Period, label: string, hidden = false) {
  const { points, path, chart } = plot(data);
  const id = "fill-" + host.id;
  const gradient = svg("linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 });
  for (const [offset, opacity] of [[0, 0.28], [1, 0]] as const) {
    gradient.append(svg("stop", { offset, "stop-color": "currentColor", "stop-opacity": opacity }));
  }
  const area = svg("path", { d: path + " L100 100 H0 Z", fill: "url(#" + id + ")" });
  chart.prepend(gradient, area);

  const frame = document.createElement("div");
  frame.className = "chart-frame";
  const caption = document.createElement("div");
  caption.className = "axis";
  const end = data.length - 1;
  for (let i = 0; i <= 4; i++) {
    const tick = document.createElement("span");
    tick.textContent = dateText(data[Math.round(end * i / 4)]!.time, period);
    caption.append(tick);
  }

  const marker = document.createElement("span");
  marker.className = "marker";
  const tooltip = document.createElement("div");
  tooltip.className = "chart-tip";
  tooltip.setAttribute("aria-hidden", "true");
  const slider = document.createElement("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = slider.value = String(end);
  slider.setAttribute("aria-label", label + " history, " + period);
  const position = (index: number, inspect = true) => {
    const point = points[index]!;
    const sample = data[index]!;
    const text = dateText(sample.time, period, true) + (hidden ? "" : " · " + dollars(sample.cents));
    slider.value = String(index);
    slider.setAttribute("aria-valuetext", text);
    frame.classList.toggle("inspecting", inspect);
    frame.style.setProperty("--x", point.x + "%");
    frame.style.setProperty("--y", point.y + "%");
    tooltip.textContent = text;
  };
  slider.addEventListener("input", () => position(Number(slider.value)));
  slider.addEventListener("focus", () => position(Number(slider.value)));
  slider.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse") return;
    const bounds = slider.getBoundingClientRect();
    const index = Math.round(end * (event.clientX - bounds.left) / bounds.width);
    position(Math.min(end, Math.max(0, index)));
  });
  slider.addEventListener("pointerleave", event => {
    if (event.pointerType === "mouse") position(end, false);
  });
  slider.addEventListener("blur", () => position(end, false));
  slider.addEventListener("keydown", event => {
    if (event.key === "Escape") position(end, false);
  });
  position(end, false);
  frame.append(chart, marker, tooltip, slider);
  host.replaceChildren(frame, caption);
}
