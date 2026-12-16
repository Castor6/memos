import { fromGCJ, inMainland, toGCJ, validPoint } from "./coordinates";
import { amapOutside, notConfigured } from "./providers";
import type { MapPoint, PlaceResult } from "./types";

interface POI {
  location: MapPoint;
  name: string;
  id?: string;
  cityname?: string;
  distance?: number | string;
}
interface Result {
  poiList?: { pois: POI[] };
  regeocode?: { addressComponent: { province: string; city: string }; formattedAddress: string };
}
type Callback = (status: string, result: Result) => void;
type Coordinate = [number, number];

interface MapSDK {
  Map: new (
    el: HTMLElement,
    options: object,
  ) => {
    getCenter(): MapPoint;
    getZoom(): number;
    setZoom(zoom: number, immediately: boolean): void;
    setZoomAndCenter(zoom: number, center: Coordinate, immediately: boolean): void;
    on(event: string, handler: (event: { lnglat: MapPoint }) => void): void;
    destroy(): void;
  };
  Marker: new (
    options: object,
  ) => {
    on(event: string, handler: (event: { lnglat: MapPoint }) => void): void;
    setMap(map: null): void;
    getPosition(): MapPoint;
  };
  Pixel: new (x: number, y: number) => object;
  PlaceSearch: new (
    opts: object,
  ) => {
    search(keyword: string, callback: Callback): void;
    searchNearBy(keyword: string, point: Coordinate, radius: number, callback: Callback): void;
  };
  Geocoder: new (opts: object) => { getAddress(point: Coordinate, callback: Callback): void };
}

export function amapPosition(point: MapPoint): Coordinate {
  const { lat, lng } = toGCJ(point);
  return [lng, lat];
}

let loading: { key: string; script: HTMLScriptElement; promise: Promise<MapSDK> } | undefined;

export function loadAMap(key?: string): Promise<MapSDK> {
  if (!key) return Promise.reject(new Error(notConfigured(true)));
  if (loading?.key === key) return loading.promise;
  const host = window as Window & { AMap?: MapSDK; _AMapSecurityConfig?: { serviceHost: string } };
  // The SDK is a global singleton. Never reuse an instance initialized with a replaced key.
  if (loading) {
    loading.script.remove();
    delete host.AMap;
  }
  host._AMapSecurityConfig = { serviceHost: `${window.location.origin}/_AMapService` };
  const script = document.createElement("script");
  const promise = new Promise<MapSDK>((resolve, reject) => {
    const failed = () => {
      clearTimeout(timer);
      script.remove();
      if (loading?.script === script) loading = undefined;
      reject(new Error("高德地图加载失败，请检查网络或切换服务"));
    };
    const timer = window.setTimeout(failed, 12000);
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(key)}&plugin=AMap.PlaceSearch,AMap.Geocoder`;
    script.onload = () => {
      clearTimeout(timer);
      if (loading?.script === script && host.AMap) resolve(host.AMap);
      else failed();
    };
    script.onerror = failed;
    document.head.append(script);
  });
  loading = { key, script, promise };
  return promise;
}

async function call(key: string | undefined, run: (sdk: MapSDK, callback: Callback) => void, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const sdk = await loadAMap(key);
  signal?.throwIfAborted();
  return new Promise<Result>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      reject(new Error("高德地图请求超时，请重试"));
    }, 10000);
    signal?.addEventListener("abort", abort, { once: true });
    run(sdk, (status, result) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (status === "complete") resolve(result);
      else if (status === "no_data") resolve({});
      else reject(new Error("高德地图请求失败，请检查服务配置与免费额度"));
    });
  });
}

export async function findPlaces(
  key: string | undefined,
  options: { query: string; city: string } | { point: MapPoint },
  signal?: AbortSignal,
): Promise<PlaceResult[]> {
  if ("point" in options && !inMainland(options.point)) throw new Error(amapOutside);
  const result = await call(
    key,
    (sdk, done) => {
      const search = new sdk.PlaceSearch({
        city: ("city" in options && options.city) || "全国",
        citylimit: true,
        pageSize: 12,
        type: "point" in options ? "餐饮服务|购物服务|风景名胜|住宿服务|交通设施服务|体育休闲服务" : "",
      });
      if ("point" in options) search.searchNearBy("", amapPosition(options.point), 1000, done);
      else search.search(options.query, done);
    },
    signal,
  );
  return (result.poiList?.pois ?? []).flatMap((poi) => {
    if (!poi.location || !validPoint(poi.location) || !poi.name) return [];
    const point = fromGCJ(poi.location);
    if (!inMainland(point)) return [];
    const distance = typeof poi.distance === "string" && poi.distance.trim() ? Number(poi.distance) : poi.distance;
    return [
      {
        ...point,
        name: poi.name,
        city: poi.cityname || ("city" in options ? options.city : ""),
        country: "CN",
        placeId: `amap:${poi.id || [point.lat, point.lng].join(",")}`,
        distance: typeof distance === "number" && Number.isFinite(distance) && distance >= 0 ? distance : undefined,
      },
    ];
  });
}

export async function reverse(key: string | undefined, point: MapPoint, signal?: AbortSignal): Promise<PlaceResult> {
  if (!inMainland(point)) throw new Error(amapOutside);
  const { regeocode } = await call(
    key,
    (sdk, done) => new sdk.Geocoder({ extensions: "base" }).getAddress(amapPosition(point), done),
    signal,
  );
  if (!regeocode) throw new Error("未找到地址，可自行填写地点");
  const { city, province } = regeocode.addressComponent;
  return {
    ...point,
    name: regeocode.formattedAddress,
    city: typeof city === "string" && city ? city : province,
    country: "CN",
    placeId: `amap:${point.lat},${point.lng}`,
  };
}
