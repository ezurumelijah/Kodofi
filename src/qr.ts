import decoder from "jsqr";
import { encode } from "uqr";
import { readRequest, type Route } from "./payments.ts";
import { receiveUri } from "./receive.ts";
import { chains, networkName, type Chain } from "./testnets.ts";

export function qrPixels(payload: string) {
  readRequest(payload);
  return renderPixels(payload);
}

export function receivePixels(chain: Chain, address: string) {
  return renderPixels(receiveUri(chain, address));
}

// Use an integer pixel scale with a four-module quiet zone for both formats.
function renderPixels(payload: string) {
  const code = encode(payload, { ecc: "M", border: 4 });
  const scale = 12;
  const size = code.size * scale;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  code.data.forEach((row, y) => row.forEach((dark, x) => {
    if (!dark) return;
    for (let dy = 0; dy < scale; dy++) {
      for (let dx = 0; dx < scale; dx++) {
        const index = ((y * scale + dy) * size + x * scale + dx) * 4;
        pixels[index] = 16;
        pixels[index + 1] = 54;
        pixels[index + 2] = 43;
      }
    }
  }));
  return { pixels, size };
}

export function decodeRequest(pixels: Uint8ClampedArray, width: number, height: number, selected?: Route) {
  const code = decoder.default(pixels, width, height);
  if (!code) throw new Error("No QR code found. Try a clear image of the whole code.");
  return readRequest(code.data, selected);
}

export function drawRequest(canvas: HTMLCanvasElement, payload: string) {
  readRequest(payload);
  drawCode(canvas, payload);
}

export function drawCode(canvas: HTMLCanvasElement, uri: string) {
  const { pixels, size } = renderPixels(uri);
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.putImageData(new ImageData(pixels, size, size), 0, 0);
}

export function drawReceive(canvas: HTMLCanvasElement, chain: Chain, address: string) {
  const { pixels, size } = receivePixels(chain, address);
  const net = chains[chain];
  canvas.width = size;
  canvas.height = size + 90;
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(new ImageData(pixels, size, size), 0, 0);
  ctx.fillStyle = "#f1fae9";
  ctx.fillRect(0, size, size, 90);
  ctx.fillStyle = "#10362b";
  ctx.textAlign = "center";
  ctx.font = "bold 31px sans-serif";
  ctx.fillText(networkName(chain) + " only", size / 2, size + 37, size - 28);
  ctx.font = "23px sans-serif";
  ctx.fillText("Test " + net.asset + " · Verify the network before sending", size / 2, size + 70, size - 28);
}

export async function scanFile(file: File, selected: Route) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG or WebP image up to 8 MB.");
  }
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("Unable to open this image. Try another file.");
  });
  try {
    const ratio = Math.min(1, 1400 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    const width = canvas.width = Math.max(1, Math.round(image.width * ratio));
    const height = canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, width, height);
    return decodeRequest(context.getImageData(0, 0, width, height).data, width, height, selected);
  } finally {
    image.close();
  }
}
