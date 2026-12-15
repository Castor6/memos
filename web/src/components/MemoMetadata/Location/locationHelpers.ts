import type { Location } from "@/types/proto/api/v1/memo_service_pb";

export const getLocationDisplayText = (location: Location): string => {
  return location.placeholder || `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`;
};

export const LOCATION_CHIP =
  "inline-flex h-7 max-w-full min-w-0 items-center gap-1 rounded-lg bg-emerald-500/10 px-2 text-[13px] text-emerald-700 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400";
