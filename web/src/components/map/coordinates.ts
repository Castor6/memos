import mainland from "./mainland.json";
import type { MapPoint } from "./types";

export const validPoint = ({ lat, lng }: MapPoint) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

// Service routing only. Simplified public-domain Natural Earth 1:50m admin-0
// CHN rings, stored as alternating longitude/latitude values (0.02° tolerance).
// https://www.naturalearthdata.com/about/terms-of-use/
export function inMainland(point: MapPoint, country?: string) {
  if (!validPoint(point)) return false;
  if (country && !["CN", "中国", "中国大陆"].includes(country.toUpperCase())) return false;
  const { lat, lng } = point;
  if (lat < 18 || lat > 54 || lng < 73 || lng > 135) return false;
  return mainland.some((ring) => {
    let inside = false;
    for (let i = 2; i < ring.length; i += 2) {
      const x = ring[i - 2],
        y = ring[i - 1],
        nextX = ring[i],
        nextY = ring[i + 1];
      if (y > lat !== nextY > lat && lng < x + ((nextX - x) * (lat - y)) / (nextY - y)) inside = !inside;
    }
    return inside;
  });
}

// The domestic SDK uses GCJ-02. Convert only at the SDK boundary so that
// switching providers never rewrites the stored WGS84 coordinates.
export function toGCJ({ lat, lng }: MapPoint): MapPoint {
  const x = lng - 105;
  const y = lat - 35;
  const sin = (v: number) => Math.sin(v * Math.PI);
  const wave = (v: number, a: number, b: number, c: number, d: number) =>
    (2 / 3) * (20 * (sin(6 * x) + sin(2 * x)) + a * sin(v) + b * sin(v / 3) + c * sin(v / 12) + d * sin(v / 30));
  const dy = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x)) + wave(y, 20, 40, 160, 320);
  const dx = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x)) + wave(x, 20, 40, 150, 300);
  const radians = (lat / 180) * Math.PI;
  const eccentricity = 0.006693421622965943;
  const factor = 1 - eccentricity * Math.sin(radians) ** 2;
  const radius = 6378245 / Math.sqrt(factor);
  return {
    lat: lat + (dy * 180 * factor) / (radius * (1 - eccentricity) * Math.PI),
    lng: lng + (dx * 180) / (radius * Math.cos(radians) * Math.PI),
  };
}

export function fromGCJ(point: MapPoint): MapPoint {
  let result = point;
  for (let i = 0; i < 4; i++) {
    const projected = toGCJ(result);
    result = { lat: result.lat + point.lat - projected.lat, lng: result.lng + point.lng - projected.lng };
  }
  return result;
}
