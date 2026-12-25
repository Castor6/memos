export const CROP_SIZE = 240;
export const ICON_SIZE = 128;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;

type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Crop = Point & { zoom: number };

const origin = { x: 0, y: 0 };
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

// One unit fits the whole image. Start with a filled square, but allow transparent margins.
export function initialCrop({ width, height }: Size): Crop {
  return { ...origin, zoom: Math.min(MAX_ZOOM, Math.max(width, height) / Math.min(width, height)) };
}

function dimensions({ width, height }: Size, zoom: number) {
  const scale = (CROP_SIZE * zoom) / Math.max(width, height);
  return { width: width * scale, height: height * scale };
}

// Keep the point under a finger or mouse at the same relative position while zooming.
export function moveCrop(image: Size, crop: Crop, targetZoom: number, from = origin, to = from): Crop {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
  const { width, height } = dimensions(image, zoom);
  const ratio = zoom / crop.zoom;
  const offset = (next: number, start: number, size: number) => clamp(next + start * ratio, CROP_SIZE / 2 + Math.max(0, size / 2 - 24));
  return { zoom, x: offset(to.x, crop.x - from.x, width), y: offset(to.y, crop.y - from.y, height) };
}

export function dragCrop(image: Size, crop: Crop, from: Point, to: Point, other?: Point): Crop {
  if (!other) return moveCrop(image, crop, crop.zoom, from, to);
  const distance = (p: Point) => Math.hypot(p.x - other.x, p.y - other.y);
  const center = (p: Point) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
  const ratio = distance(from) > 0 ? distance(to) / distance(from) : 1;
  return moveCrop(image, crop, crop.zoom * ratio, center(from), center(to));
}

// The large work area and the exported preview share one coordinate system.
export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop, scale: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  const { width, height } = dimensions(image, crop.zoom);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = "high";
  const x = canvas.width / 2 + (crop.x - width / 2) * scale;
  const y = canvas.height / 2 + (crop.y - height / 2) * scale;
  ctx.drawImage(image, x, y, width * scale, height * scale);
}
