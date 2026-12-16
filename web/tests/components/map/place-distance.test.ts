import { describe, expect, it } from "vitest";
import { getPlaceDetail } from "@/components/MemoMetadata/Location/locationHelpers";

const result = { name: "西湖", lat: 30.26, lng: 120.13, placeId: "lake", country: "CN", city: "杭州" };

describe("place distances", () => {
  it("uses the device fix for keyword results regardless of the provider's distance", () => {
    const current = { lat: 30.261, lng: 120.13 };
    expect(getPlaceDetail({ ...result, distance: NaN }, true, current)).toBe("111 米");
    expect(getPlaceDetail({ ...result, distance: 15 }, true, { lat: 30.26, lng: 120.15 })).toBe("1.9 公里");
    expect(getPlaceDetail({ ...result, distance: 15 }, true)).toBe("杭州");
  });

  it("measures the shorter arc across the international date line", () => {
    const destination = { ...result, lat: 0, lng: -179.99 };
    expect(getPlaceDetail(destination, true, { lat: 0, lng: 179.99 })).toBe("2.2 公里");
  });

  it("keeps nearby distances relative to the chosen point and hides invalid values", () => {
    expect(getPlaceDetail({ ...result, distance: 0 }, false)).toBe("0 米");
    expect(getPlaceDetail({ ...result, distance: 345.6 }, false, result)).toBe("346 米");
    expect(getPlaceDetail({ ...result, distance: 1000 }, false)).toBe("1.0 公里");
    for (const distance of [undefined, NaN, Infinity, -1]) expect(getPlaceDetail({ ...result, distance }, false)).toBe("杭州");
  });
});
