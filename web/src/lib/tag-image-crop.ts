export const CROP_SIZE = 240;
export const ICON_SIZE = 128;
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

type Size = { width: number; height: number };
export type Point = { x: number; y: number };
export type Crop = Point & { zoom: number };

const origin = { x: 0, y: 0 };
const clamp = (value: number, limit: number) => (limit === 0 ? 0 : Math.max(-limit, Math.min(limit, value)));

// At minimum zoom the shorter side exactly covers the crop, even for panoramas.
export function initialCrop(): Crop {
  return { ...origin, zoom: MIN_ZOOM };
}

function dimensions({ width, height }: Size, zoom: number) {
  const shortSide = Math.min(width, height);
  const size = CROP_SIZE * zoom;
  return { width: size * (width / shortSide), height: size * (height / shortSide) };
}

// Keep the point under a finger or mouse at the same relative position while zooming.
export function moveCrop(image: Size, crop: Crop, targetZoom: number, from = origin, to = from): Crop {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
  const { width, height } = dimensions(image, zoom);
  const ratio = zoom / crop.zoom;
  const offset = (next: number, start: number, size: number) => clamp(next + start * ratio, (size - CROP_SIZE) / 2);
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
