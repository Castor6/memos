import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromGCJ, inMainland, toGCJ } from "@/components/map/coordinates";
import { providerFor, searchInMainland } from "@/components/map/providers";
import { locate, nearbyPlaces, reversePlace, searchPlaces, useMapMode } from "@/components/map/services";

const hangzhou = { lat: 30.26, lng: 120.13 };
const tokyo = { lat: 35.6586, lng: 139.7454 };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.removeItem("memos-map-mode");
});

describe("service routing", () => {
  it.each([
    [hangzhou, true],
    [{ lat: 22.5431, lng: 114.0579 }, true],
    [{ lat: 22.3193, lng: 114.1694 }, false],
    [{ lat: 22.1987, lng: 113.5439 }, false],
    [{ lat: 25.033, lng: 121.5654 }, false],
    [{ lat: 37.5665, lng: 126.978 }, false],
    [tokyo, false],
  ] as const)("routes %j without an overseas AMap request", (point, domestic) => {
    expect(inMainland(point)).toBe(domestic);
    expect(providerFor("amap", point)).toBe(domestic ? "amap" : "outside");
    expect(providerFor("international", point)).toBe("international");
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

  it("requires explicit operator opt-in in addition to browser keys", async () => {
    vi.stubEnv("VITE_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("VITE_AMAP_JS_KEY", "test");
    vi.stubEnv("VITE_GEOAPIFY_FREE_ONLY", "false");
    vi.stubEnv("VITE_AMAP_FREE_ONLY", "false");
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(searchPlaces("coffee", "东京", "auto")).rejects.toThrow("未启用");
    await expect(nearbyPlaces(hangzhou, "amap")).rejects.toThrow("未启用");
    await expect(reversePlace(tokyo, "international")).rejects.toThrow("未启用");
    expect(request).not.toHaveBeenCalled();
    expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  });

  it("fails closed outside the mainland even when AMap is configured", async () => {
    vi.stubEnv("VITE_AMAP_JS_KEY", "test");
    vi.stubEnv("VITE_AMAP_SERVICE_HOST", "/_AMapService");
    vi.stubEnv("VITE_AMAP_FREE_ONLY", "true");
    expect(searchInMainland("杭州市", "auto")).toBe(true);
    expect(searchInMainland("东京", "auto")).toBe(false);
    expect(providerFor("auto", hangzhou)).toBe("amap");
    expect(providerFor("auto", hangzhou, true)).toBe("international");
    expect(providerFor("auto", hangzhou, false, "HK")).toBe("international");
    await expect(searchPlaces("塔", "东京", "amap")).rejects.toThrow("仅支持中国大陆");
    await expect(nearbyPlaces(tokyo, "amap")).rejects.toThrow("仅支持中国大陆");
    await expect(reversePlace(tokyo, "amap")).rejects.toThrow("仅支持中国大陆");
    expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  });

  it("uses direct device requests without IP bias, preserves the pin and handles quotas", async () => {
    vi.stubEnv("VITE_GEOAPIFY_API_KEY", "test");
    vi.stubEnv("VITE_GEOAPIFY_FREE_ONLY", "true");
    const request = vi.fn().mockImplementation(async () =>
      Response.json({
        features: [{ properties: { name: "东京塔", city: "东京", country_code: "jp", place_id: "tokyo-tower", lat: 35.66, lon: 139.74 } }],
      }),
    );
    vi.stubGlobal("fetch", request);
    const [place] = await searchPlaces("塔", "东京", "auto");
    expect(place).toMatchObject({ name: "东京塔", city: "东京", country: "JP", placeId: "geoapify:tokyo-tower" });
    const url = new URL(request.mock.calls[0][0]);
    expect(url.origin).toBe("https://api.geoapify.com");
    expect(url.searchParams.get("bias")).toBe("countrycode:none");
    expect(url.searchParams.get("text")).toBe("塔, 东京");
    expect(await reversePlace(tokyo, "auto")).toMatchObject(tokyo);
    await nearbyPlaces(tokyo, "auto");
    expect(new URL(request.mock.calls[2][0]).searchParams.get("filter")).toBe("circle:139.7454,35.6586,1000");
    request.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(nearbyPlaces(tokyo, "auto")).rejects.toThrow("额度");
    await expect(reversePlace(tokyo, "auto", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledTimes(4);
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
