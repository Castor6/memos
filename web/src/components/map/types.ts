import type { PlaceTag } from "@/hooks/usePlaceTags";
import type { MapConfig } from "@/types/proto/api/v1/instance_service_pb";

export type MapKeys = Pick<MapConfig, "amapJsKey" | "geoapifyApiKey">;

export interface MapPoint {
  lat: number;
  lng: number;
}

export type MapMode = "auto" | "amap" | "international";

export interface PlaceResult extends MapPoint {
  name: string;
  city: string;
  country: string;
  placeId: string;
  distance?: number;
}

export interface PlacePin extends MapPoint {
  id: string;
  name: string;
  count?: number;
  tag?: PlaceTag;
}

export interface PlaceMapProps {
  center: MapPoint;
  // A repeated choice should restore the center even after a manual pan.
  recenterKey?: number;
  // A restored viewport may be far from the place the user opened.
  servicePoint?: MapPoint;
  zoom?: number;
  fitPoints?: readonly MapPoint[];
  pins?: readonly PlacePin[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onChange?: (point: MapPoint) => void;
  current?: MapPoint;
  marker?: MapPoint;
  markerTag?: PlaceTag;
  onLocate?: () => void;
  mode: MapMode;
  onModeChange: (mode: MapMode) => void;
  global?: boolean;
  internationalOnly?: boolean;
  compact?: boolean;
  className?: string;
  onViewChange?: (center: MapPoint, zoom: number) => void;
  country?: string;
  onDeselect?: () => void;
  onUnavailableChange?: (unavailable: boolean) => void;
  bottomInset?: number;
  rightInset?: number;
}
