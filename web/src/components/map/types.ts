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
}

export interface PlaceMapProps {
  center: MapPoint;
  zoom?: number;
  fitPoints?: readonly MapPoint[];
  pins?: readonly PlacePin[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  onChange?: (point: MapPoint) => void;
  current?: MapPoint;
  marker?: MapPoint;
  onLocate?: () => void;
  mode: MapMode;
  onModeChange: (mode: MapMode) => void;
  global?: boolean;
  compact?: boolean;
  className?: string;
  onViewChange?: (center: MapPoint, zoom: number) => void;
  country?: string;
  onDeselect?: () => void;
  onUnavailableChange?: (unavailable: boolean) => void;
  bottomInset?: number;
  rightInset?: number;
}
