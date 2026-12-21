import { inMainland } from "@/components/map/coordinates";
import type { PlacePin } from "@/components/map/types";
import type { PlaceTag } from "@/hooks/usePlaceTags";
import { ROUTES } from "@/router/routes";
import type { Location, Memo } from "@/types/proto/api/v1/memo_service_pb";

export interface FootprintPlace {
  key: string;
  location: Location;
  memos: Memo[];
}

export interface FootprintCity {
  key: string;
  name: string;
  country: string;
  places: FootprintPlace[];
  memoCount: number;
}

// A city pin or the viewport center can be on the mainland even when some places are not.
export function requiresInternationalMap(places: readonly FootprintPlace[]): boolean {
  return (
    !places.length || places.some(({ location }) => !inMainland({ lat: location.latitude, lng: location.longitude }, location.country))
  );
}

export function cityPin({ key, name, places, memoCount }: FootprintCity): PlacePin {
  const lat = places.reduce((sum, { location }) => sum + location.latitude, 0) / places.length;
  const lng = places.reduce((sum, { location }) => sum + location.longitude, 0) / places.length;
  // A coastal city's average can land offshore, where the domestic SDK hides the pin.
  if (!inMainland({ lat, lng }) && !requiresInternationalMap(places)) {
    const { latitude, longitude } = places[0].location;
    return { id: key, name, lat: latitude, lng: longitude, count: memoCount };
  }
  return { id: key, name, lat, lng, count: memoCount };
}

export function memoLocations(memo: Pick<Memo, "locations" | "location">): Location[] {
  if (memo.locations?.length) return memo.locations;
  return memo.location ? [memo.location] : [];
}

// Older memos have no place ID. Match identical records only, never neighboring shops.
export function placeKey(location: Location): string {
  return location.placeId || JSON.stringify([location.latitude, location.longitude, location.placeholder.trim()]);
}

// Keep coordinates and personal labels out of URLs, including for legacy locations.
export function placeAnchor(location: Location): string {
  let hash = 14695981039346656037n;
  for (const char of placeKey(location)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0) ?? 0)) * 1099511628211n);
  }
  return hash.toString(36);
}

export function footprintPath(location: Location): string {
  return `${ROUTES.FOOTPRINTS}#${placeAnchor(location)}`;
}

export const UNASSIGNED = "unassigned";
export const WORLD = "world";

function countryKey(location: Location): string {
  const country = location.country?.trim().toUpperCase() || "";
  if (country === "中国" || country === "中国大陆") return "CN";
  if (country === "日本") return "JP";
  return country;
}

function cityName(location: Location): string {
  const city = location.city?.trim() ?? "";
  return countryKey(location) === "CN" ? city.replace(/^(.{2,})市$/, "$1") : city;
}

export function cityKey(location: Location): string {
  const city = cityName(location);
  return city ? `${countryKey(location)}:${city}` : UNASSIGNED;
}

export function countMemos(places: FootprintPlace[]): number {
  return new Set(places.flatMap((place) => place.memos.map((memo) => memo.name))).size;
}

// Keep empty cities selectable so a filter never moves the user to a different city.
export function filterFootprints(cities: FootprintCity[], places: FootprintPlace[], tags: Map<string, PlaceTag[]>, filters: string[]) {
  if (!filters.length) return { cities, places };
  const ids = new Set(filters);
  const matches = (place: FootprintPlace) => tags.get(place.key)?.some(({ id }) => ids.has(id));
  return {
    cities: cities.map((city) => {
      const visible = city.places.filter(matches);
      return { ...city, places: visible, memoCount: countMemos(visible) };
    }),
    places: places.filter(matches),
  };
}

// Pages arrive newest first. Reusing a place keeps its most recent personal label.
export function collectFootprints(memos: Memo[]) {
  const byPlace = new Map<string, FootprintPlace>();
  const seen = new Set<string>();
  for (const memo of memos) {
    if (seen.has(memo.name)) continue;
    seen.add(memo.name);
    for (const location of memoLocations(memo)) {
      if (!(Math.abs(location.latitude) <= 90 && Math.abs(location.longitude) <= 180)) continue;
      const key = placeKey(location);
      const place = byPlace.get(key);
      if (!place) byPlace.set(key, { key, location, memos: [memo] });
      else if (place.memos.at(-1) !== memo) place.memos.push(memo);
    }
  }
  const places = [...byPlace.values()];
  const byCity = new Map<string, FootprintCity>();
  const countries = new Set<string>();
  for (const place of places) {
    const { location } = place;
    const key = cityKey(location);
    const country = countryKey(location);
    if (country) countries.add(country);
    let city = byCity.get(key);
    if (!city) {
      city = {
        key,
        name: cityName(location) || "待补充城市",
        country: key === UNASSIGNED ? "" : country,
        places: [],
        memoCount: 0,
      };
      byCity.set(key, city);
    }
    city.places.push(place);
  }
  const cities = [...byCity.values()];
  for (const city of cities) city.memoCount = countMemos(city.places);
  return { places, cities, countryCount: countries.size, cityCount: cities.length - Number(byCity.has(UNASSIGNED)) };
}

export function initialCity(cities: FootprintCity[], preferred?: string) {
  return cities.find((city) => city.key === preferred) ?? cities.find((city) => city.key !== UNASSIGNED) ?? cities[0];
}
