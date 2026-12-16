import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromGCJ, inMainland, toGCJ } from "@/components/map/coordinates";
import { providerFor, searchInMainland } from "@/components/map/providers";
import { locate, nearbyPlaces, reversePlace, searchPlaces, testMapConnection, useMapMode } from "@/components/map/services";

const { getMapConfig } = vi.hoisted(() => ({ getMapConfig: vi.fn() }));
vi.mock("@/connect", () => ({ instanceServiceClient: { getMapConfig } }));

const hangzhou = { lat: 30.26, lng: 120.13 };
const tokyo = { lat: 35.6586, lng: 139.7454 };
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem("memos-map-mode");
});

describe("service routing", () => {
  it.each([
    [hangzhou, true],
    [{ lat: 40, lng: 116.3 }, true], // Beijing, exactly on a latitude band boundary
    [{ lat: 19, lng: 110.3 }, true], // Hainan
    [{ lat: 22.5431, lng: 114.0579 }, true],
    // Opposite sides of the Shenzhen River and the Gongbei crossing.
    [{ lat: 22.5182, lng: 114.065 }, true], // Futian Checkpoint station
    [{ lat: 22.5144, lng: 114.0657 }, false], // Lok Ma Chau station
    [{ lat: 22.52083, lng: 113.94583 }, true], // Shenzhen Bay Sports Center
    [{ lat: 22.498, lng: 113.946 }, false], // Interior exclusion at Shenzhen Bay Port
    [{ lat: 22.21833, lng: 113.545 }, true], // Zhuhai railway station
    [{ lat: 22.2147, lng: 113.5488 }, false], // Portas do Cerco
    [{ lat: 22.3193, lng: 114.1694 }, false],
    [{ lat: 22.1987, lng: 113.5439 }, false],
    [{ lat: 25.033, lng: 121.5654 }, false],
    [{ lat: 37.5665, lng: 126.978 }, false],
    [tokyo, false],
  ] as const)("routes %j without an overseas AMap request", (point, domestic) => {
    expect(inMainland(point)).toBe(domestic);
    expect(providerFor("auto", point, true)).toBe(domestic ? "amap" : "international");
    expect(providerFor("auto", point, false)).toBe("international");
    expect(providerFor("amap", point, true)).toBe(domestic ? "amap" : "outside");
    expect(providerFor("amap", point, false)).toBe(domestic ? "amap" : "outside");
    expect(providerFor("international", point, false)).toBe("international");
  });

  it("keeps WGS84 stable over repeated domestic map switches", () => {
    const gps = { lat: 39.908823, lng: 116.39747 };
    const projected = toGCJ(gps);
    expect(projected.lat).toBeCloseTo(39.910226, 5);
    expect(projected.lng).toBeCloseTo(116.403714, 5);
    let result = gps;
    for (let i = 0; i < 30; i++) result = fromGCJ(toGCJ(result));
    expect(result.lat).toBeCloseTo(gps.lat, 7);
    expect(result.lng).toBeCloseTo(gps.lng, 7);
  });

  it("makes no online queries when the server has not enabled a provider", async () => {
    const keys = { amapJsKey: "", geoapifyApiKey: "" };
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(searchPlaces(keys, "coffee", "东京", "auto")).rejects.toThrow("未启用");
    await expect(nearbyPlaces(keys, hangzhou, "amap")).rejects.toThrow("未启用");
    await expect(reversePlace(keys, tokyo, "international")).rejects.toThrow("未启用");
    expect(request).not.toHaveBeenCalled();
    expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  });

  it("fails closed outside the mainland even when AMap is configured", async () => {
    const keys = { amapJsKey: "test", geoapifyApiKey: "" };
    expect(searchInMainland("杭州市", "auto", true)).toBe(true);
    expect(searchInMainland("东京", "auto", true)).toBe(false);
    expect(providerFor("auto", hangzhou, true)).toBe("amap");
    expect(providerFor("auto", hangzhou, true, "HK")).toBe("international");
    await expect(searchPlaces(keys, "塔", "东京", "amap")).rejects.toThrow("仅支持中国大陆");
    await expect(nearbyPlaces(keys, tokyo, "amap")).rejects.toThrow("仅支持中国大陆");
    await expect(reversePlace(keys, tokyo, "amap")).rejects.toThrow("仅支持中国大陆");
    expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  });

  it("uses direct device requests without IP bias, preserves the pin and handles quotas", async () => {
    const keys = { amapJsKey: "", geoapifyApiKey: "test" };
    const request = vi.fn().mockImplementation(async () =>
      Response.json({
        features: [{ properties: { name: "东京塔", city: "东京", country_code: "jp", place_id: "tokyo-tower", lat: 35.66, lon: 139.74 } }],
      }),
    );
    vi.stubGlobal("fetch", request);
    const [place] = await searchPlaces(keys, "塔", "东京", "auto");
    expect(place).toMatchObject({ name: "东京塔", city: "东京", country: "JP", placeId: "geoapify:tokyo-tower" });
    const url = new URL(request.mock.calls[0][0]);
    expect(url.searchParams.get("apiKey")).toBe("test");
    expect(url.origin).toBe("https://api.geoapify.com");
    expect(url.searchParams.get("bias")).toBe("countrycode:none");
    expect(url.searchParams.get("text")).toBe("塔, 东京");
    expect(await reversePlace(keys, tokyo, "auto")).toMatchObject(tokyo);
    await nearbyPlaces(keys, tokyo, "auto");
    expect(new URL(request.mock.calls[2][0]).searchParams.get("filter")).toBe("circle:139.7454,35.6586,1000");
    request.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(nearbyPlaces(keys, tokyo, "auto")).rejects.toThrow("额度");
    await expect(reversePlace(keys, tokyo, "auto", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("tests a saved service with a public landmark and does not reuse a disabled key", async () => {
    getMapConfig.mockResolvedValueOnce({ geoapifyApiKey: "browser-key" }).mockResolvedValueOnce({});
    const request = vi.fn().mockResolvedValue(Response.json({ features: [{ properties: { name: "东京塔", lat: 35.66, lon: 139.74 } }] }));
    vi.stubGlobal("fetch", request);
    await testMapConnection("international");
    const url = new URL(request.mock.calls[0][0]);
    expect(url.pathname).toBe("/v1/geocode/reverse");
    expect(url.searchParams.get("apiKey")).toBe("browser-key");
    expect(url.searchParams.get("lat")).toBe("35.65859");
    await expect(testMapConnection("international")).rejects.toThrow("未启用");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("checks a draft Geoapify key directly without loading the saved config", async () => {
    getMapConfig.mockClear();
    const request = vi.fn().mockResolvedValue(Response.json({ features: [{ properties: { name: "东京塔", lat: 35.66, lon: 139.74 } }] }));
    vi.stubGlobal("fetch", request);
    await testMapConnection("international", { key: "draft-key" });
    const url = new URL(request.mock.calls[0][0]);
    expect(url.origin).toBe("https://api.geoapify.com");
    expect(url.searchParams.get("apiKey")).toBe("draft-key");
    expect(url.searchParams.get("lat")).toBe("35.65859");
    expect(getMapConfig).not.toHaveBeenCalled();
  });

  it("sends AMap drafts only in a same-origin POST and requires a successful probe", async () => {
    getMapConfig.mockClear();
    const request = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response("error"));
    vi.stubGlobal("fetch", request);
    const draft = { key: "draft-key", securityCode: "draft-code" };
    await testMapConnection("amap", draft);
    expect(request).toHaveBeenCalledWith(
      "/_AMapService/test",
      expect.objectContaining({ method: "POST", mode: "same-origin", redirect: "error", body: JSON.stringify(draft) }),
    );
    await expect(testMapConnection("amap", draft)).rejects.toThrow();
    await expect(testMapConnection("amap", { key: "new" })).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
    expect(getMapConfig).not.toHaveBeenCalled();
    expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  });

  it("shares the preference between selector and footprint views", () => {
    const editor = renderHook(useMapMode);
    const map = renderHook(useMapMode);
    expect(editor.result.current[0]).toBe("auto");
    act(() => editor.result.current[1]("international"));
    expect(map.result.current[0]).toBe("international");
    act(() => map.result.current[1]("auto"));
    expect(editor.result.current[0]).toBe("auto");
  });

  it("only asks for device location on demand and exposes permission denial", async () => {
    const getCurrentPosition = vi
      .fn()
      .mockImplementationOnce((accept) => accept({ coords: { latitude: 0, longitude: 0 } }))
      .mockImplementationOnce((_, reject) => reject({ code: 1 }));
    vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await expect(locate()).resolves.toEqual({ lat: 0, lng: 0 });
    await expect(locate()).rejects.toThrow("未获定位授权");
  });
});

it("accepts numeric AMap distances without turning empty values into zero", async () => {
  const { loadAMap } = await import("@/components/map/amap");
  const keys = { amapJsKey: "nearby", geoapifyApiKey: "" };
  const loading = loadAMap(keys.amapJsKey);
  const pois = ["125", 0, " ", [], null, "NaN", -1].map((distance) => ({ location: toGCJ(hangzhou), name: "西湖", distance }));
  vi.stubGlobal("AMap", {
    PlaceSearch: class {
      searchNearBy = vi.fn((_keyword, _point, _radius, done) => done("complete", { poiList: { pois } }));
    },
  });
  const script = document.querySelector("script[src*='webapi.amap.com']")!;
  script.dispatchEvent(new Event("load"));
  await loading;
  script.remove();
  const places = await nearbyPlaces(keys, hangzhou, "auto");
  expect(places.map((place) => place.distance)).toEqual([125, 0, undefined, undefined, undefined, undefined, undefined]);
});

it("loads the current AMap key through the same-origin proxy and tests a public address", async () => {
  const { loadAMap } = await import("@/components/map/amap");
  const getAddress = vi.fn((_point, done) =>
    done("complete", { regeocode: { addressComponent: { city: "杭州" }, formattedAddress: "断桥" } }),
  );
  for (const key of ["first", "second"]) {
    const pending = loadAMap(key);
    const scripts = document.querySelectorAll<HTMLScriptElement>("script[src*='webapi.amap.com']");
    expect(scripts).toHaveLength(1);
    expect(new URL(scripts[0].src).searchParams.get("key")).toBe(key);
    expect(Reflect.get(window, "_AMapSecurityConfig")).toEqual({ serviceHost: window.location.origin + "/_AMapService" });
    vi.stubGlobal("AMap", {
      Geocoder: class {
        getAddress = getAddress;
      },
    });
    scripts[0].dispatchEvent(new Event("load"));
    await pending;
    getMapConfig.mockResolvedValueOnce({ amapJsKey: key });
    await testMapConnection("amap");
  }
  expect(getAddress).toHaveBeenCalledTimes(2);
  document.querySelector("script[src*='webapi.amap.com']")?.remove();
});
