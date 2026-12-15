import { useSyncExternalStore } from "react";
import { instanceServiceClient } from "@/connect";
import { validPoint } from "./coordinates";
import { amapOutside, notConfigured, providerFor, searchInMainland } from "./providers";
import type { MapKeys, MapMode, MapPoint, PlaceResult } from "./types";

const preference = "memos-map-mode";
let inMemory: MapMode = "auto";
const readMode = (): MapMode => {
  try {
    const mode = localStorage.getItem(preference);
    return mode === "amap" || mode === "international" ? mode : "auto";
  } catch {
    return inMemory;
  }
};
function subscribe(callback: () => void) {
  window.addEventListener(preference, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(preference, callback);
    window.removeEventListener("storage", callback);
  };
}
function saveMode(mode: MapMode) {
  inMemory = mode;
  try {
    localStorage.setItem(preference, mode);
  } catch {
    // The map remains usable in browsers with disabled storage.
  }
  window.dispatchEvent(new Event(preference));
}
export function useMapMode(): [MapMode, typeof saveMode] {
  return [useSyncExternalStore(subscribe, readMode), saveMode];
}

export function locate(): Promise<MapPoint> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("当前环境无法定位，请使用 HTTPS 或在地图上选点"));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude };
        if (validPoint(point)) resolve(point);
        else reject(new Error("定位结果无效，请重新定位"));
      },
      ({ code }) => reject(new Error(code === 1 ? "未获定位授权，可在地图上选点" : "定位失败，请重试或在地图上选点")),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 12000 },
    );
  });
}

interface GeoPlace {
  name?: string;
  formatted?: string;
  address_line1?: string;
  country_code?: string;
  city?: string;
  town?: string;
  village?: string;
  county?: string;
  place_id?: string;
  distance?: number;
  lat: number;
  lon: number;
}

async function geoapify(
  apiKey: string | undefined,
  path: string,
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<PlaceResult[]> {
  if (!apiKey) throw new Error(notConfigured(false));
  const timeout = AbortSignal.timeout(10000);
  const query = new URLSearchParams({ limit: "12", lang: "zh", ...params, apiKey });
  try {
    const response = await fetch(`https://api.geoapify.com/${path}?${query}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: "omit",
    });
    if (response.status === 429) throw new Error("国际地图请求过多或额度已用完，请稍后重试");
    if (!response.ok) throw new Error("国际地图请求失败，请检查配置或切换服务");
    const { features }: { features: { properties: GeoPlace }[] } = await response.json();
    return features.flatMap(({ properties: p }) => {
      const point = { lat: p.lat, lng: p.lon };
      const name = p.name || p.address_line1 || p.formatted;
      if (!validPoint(point) || !name) return [];
      return [
        {
          ...point,
          name,
          city: p.city || p.town || p.village || p.county || "",
          country: p.country_code?.toUpperCase() || "",
          distance: p.distance,
          placeId: `geoapify:${p.place_id || [p.lat, p.lon].join(",")}`,
        },
      ];
    });
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Error && error.message.startsWith("国际地图")) throw error;
    throw new Error("无法连接国际地图，请检查网络或切换服务");
  }
}

export async function searchPlaces(keys: MapKeys | undefined, query: string, city: string, mode: MapMode, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!query.trim()) return [];
  if (searchInMainland(city.trim(), mode, Boolean(keys?.amapJsKey)))
    return (await import("./amap")).findPlaces(keys?.amapJsKey, { query, city }, signal);
  return geoapify(
    keys?.geoapifyApiKey,
    "v1/geocode/search",
    { text: [query.trim(), city.trim()].filter(Boolean).join(", "), bias: "countrycode:none" },
    signal,
  );
}

function pointProvider(keys: MapKeys | undefined, point: MapPoint, mode: MapMode, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!validPoint(point)) throw new Error("地点坐标无效");
  const provider = providerFor(mode, point, Boolean(keys?.amapJsKey));
  if (provider === "outside") throw new Error(amapOutside);
  return provider;
}

export async function nearbyPlaces(keys: MapKeys | undefined, point: MapPoint, mode: MapMode, signal?: AbortSignal) {
  if (pointProvider(keys, point, mode, signal) === "amap") return (await import("./amap")).findPlaces(keys?.amapJsKey, { point }, signal);
  const coords = `${point.lng},${point.lat}`;
  return geoapify(
    keys?.geoapifyApiKey,
    "v2/places",
    {
      categories: "catering,commercial,tourism,entertainment,leisure,accommodation,public_transport",
      filter: `circle:${coords},1000`,
      bias: `proximity:${coords}`,
    },
    signal,
  );
}

export async function reversePlace(keys: MapKeys | undefined, point: MapPoint, mode: MapMode, signal?: AbortSignal): Promise<PlaceResult> {
  if (pointProvider(keys, point, mode, signal) === "amap") return (await import("./amap")).reverse(keys?.amapJsKey, point, signal);
  const [result] = await geoapify(
    keys?.geoapifyApiKey,
    "v1/geocode/reverse",
    { lat: String(point.lat), lon: String(point.lng), limit: "1" },
    signal,
  );
  if (!result) throw new Error("未找到地址，可自行填写地点");
  return { ...result, lat: point.lat, lng: point.lng };
}

// A draft must never replace the global AMap SDK or silently use a saved credential.
export async function testMapConnection(provider: Exclude<MapMode, "auto">, draft?: { key: string; securityCode?: string }): Promise<void> {
  if (provider === "amap" && draft) {
    if (!draft.securityCode) throw new Error("请填写高德安全密钥");
    const response = await fetch("/_AMapService/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: draft.key, securityCode: draft.securityCode }),
      mode: "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status !== 204) throw new Error("高德地图连接失败");
    return;
  }
  const keys = draft ? { amapJsKey: "", geoapifyApiKey: draft.key } : await instanceServiceClient.getMapConfig({});
  const point = provider === "amap" ? { lat: 30.26028, lng: 120.14928 } : { lat: 35.65859, lng: 139.74543 };
  await reversePlace(keys, point, provider);
}
