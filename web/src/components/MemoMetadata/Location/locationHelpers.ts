import type { MapPoint, PlaceResult } from "@/components/map/types";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";

export const getLocationDisplayText = (location: Location): string => {
  return location.placeholder || `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`;
};

function distanceInMetres(a: MapPoint, b: MapPoint) {
  const rad = Math.PI / 180;
  const earthRadius = 6_371_000;
  const haversine =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function getPlaceDetail(result: PlaceResult, searching: boolean, current?: MapPoint): string {
  // Nearby distances refer to the query center. Keyword searches have no center.
  let metres = result.distance;
  if (searching) {
    if (!current) return result.city;
    metres = distanceInMetres(current, result);
  }
  if (metres === undefined || !Number.isFinite(metres) || metres < 0) return result.city;
  return metres < 1000 ? `${Math.round(metres)} 米` : `${(metres / 1000).toFixed(1)} 公里`;
}

export const LOCATION_CHIP =
  "inline-flex h-7 max-w-full min-w-0 items-center gap-1 rounded-lg bg-emerald-500/10 px-2 text-[13px] text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400";
