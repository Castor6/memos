import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import {
  cityKey,
  cityPin,
  collectFootprints,
  countMemos,
  filterFootprints,
  footprintPath,
  initialCity,
  memoLocations,
  placeKey,
  requiresInternationalMap,
  UNASSIGNED,
} from "@/lib/footprints";
import { type Location, LocationSchema, MemoSchema } from "@/types/proto/api/v1/memo_service_pb";

const tokyo = create(LocationSchema, {
  placeholder: "东京塔",
  city: "东京",
  country: "JP",
  latitude: 35.658,
  longitude: 139.745,
  placeId: "tower",
});
const park = { ...tokyo, placeholder: "芝公园", latitude: 35.654, placeId: "park" };
const lake = create(LocationSchema, {
  placeholder: "西湖",
  city: "杭州",
  country: "CN",
  latitude: 30.24,
  longitude: 120.14,
  placeId: "lake",
});
const legacy = create(LocationSchema, { placeholder: "旧地点", latitude: 30.21, longitude: 120.13 });
const note = (name: string, ...locations: Location[]) => create(MemoSchema, { name, locations, location: locations[0] });

describe("footprint map coverage", () => {
  const needsInternational = (...locations: Location[]) =>
    requiresInternationalMap(collectFootprints([note("memos/trip", ...locations)]).places);

  it("allows the domestic map only for a nonempty set of mainland places", () => {
    expect(requiresInternationalMap([])).toBe(true);
    expect(needsInternational(lake, legacy)).toBe(false);
    expect(needsInternational(tokyo)).toBe(true);
    expect(needsInternational({ ...lake, country: "JP" })).toBe(true);
  });

  it("checks secondary locations even when the midpoint is on the mainland", () => {
    const hongKong = create(LocationSchema, { latitude: 22.28, longitude: 114.16 });
    expect(needsInternational(lake, hongKong)).toBe(true);
  });

  it("keeps a coastal city visible when its average falls outside domestic coverage", () => {
    const chongming = create(LocationSchema, { country: "CN", city: "上海", latitude: 31.62, longitude: 121.4 });
    const pudong = create(LocationSchema, { country: "CN", city: "上海", latitude: 31.23, longitude: 121.55 });
    const { cities } = collectFootprints([note("memos/sh", chongming, pudong)]);
    expect(cityPin(cities[0])).toMatchObject({ name: "上海", lat: 31.62, lng: 121.4, count: 1 });
  });

  it.each([
    ["Hong Kong", 22.28, 114.16],
    ["Macao", 22.19, 113.54],
    ["Taipei", 25.03, 121.56],
  ] as const)("uses the international map for %s even without country metadata", (_, latitude, longitude) => {
    expect(needsInternational(create(LocationSchema, { latitude, longitude }))).toBe(true);
  });
});

describe("personal footprints", () => {
  it("matches any assigned tag, keeps empty cities and counts distinct notes", () => {
    const trip = note("memos/trip", tokyo, park, lake);
    const { cities, places } = collectFootprints([trip, note("memos/revisit", tokyo)]);
    const scenic = { id: "scenery", name: "风景", icon: "mountain", color: "#15966E" };
    const culture = { id: "culture", name: "人文", icon: "landmark", color: "#8857CD" };
    const tags = new Map([
      ["tower", [culture, scenic]],
      ["park", [scenic]],
    ]);
    const byTag = (...ids: string[]) => filterFootprints(cities, places, tags, ids);
    expect(byTag("scenery").places.map((place) => place.key)).toEqual(["tower", "park"]);
    expect(byTag("culture").places.map((place) => place.key)).toEqual(["tower"]);
    expect(byTag("scenery", "culture").cities.map((city) => [city.name, city.places.length, city.memoCount])).toEqual([
      ["东京", 2, 2],
      ["杭州", 0, 0],
    ]);
    expect(byTag("food").places).toHaveLength(0);
    expect(byTag().places).toHaveLength(3);
  });
  it("counts a multi-place note once for the city and once for each place", () => {
    const trip = note("memos/trip", tokyo, park);
    const { places, cities, countryCount, cityCount } = collectFootprints([trip, note("memos/revisit", tokyo), trip]);
    expect(places.map((place) => place.memos.length)).toEqual([2, 1]);
    expect(cities[0].memoCount).toBe(2);
    expect([countryCount, cityCount]).toEqual([1, 1]);
  });
  it("deduplicates notes across cities but keeps each city's total", () => {
    const { places, cities, countryCount, cityCount } = collectFootprints([note("memos/trip", tokyo, lake)]);
    expect(countMemos(places)).toBe(1);
    expect(cities.map((city) => city.memoCount)).toEqual([1, 1]);
    expect([countryCount, cityCount]).toEqual([2, 2]);
  });
  it("uses the latest alias without merging distinct nearby locations", () => {
    const alias = { ...tokyo, placeholder: "我的东京塔" };
    const other = { ...tokyo, placeId: "shop", latitude: 35.6580001 };
    const { places } = collectFootprints([note("memos/new", alias, alias), note("memos/old", tokyo, other)]);
    expect(places.map((item) => [item.location.placeholder, item.memos.length])).toEqual([
      ["我的东京塔", 2],
      ["东京塔", 1],
    ]);
    expect(footprintPath(alias)).toBe(footprintPath(tokyo));
    expect(footprintPath(alias)).not.toContain("tower");
  });
  it("retains legacy coordinates, excludes unknown cities from counts and ignores invalid points", () => {
    const old = create(MemoSchema, { name: "memos/old", location: legacy });
    const bad = { ...legacy, latitude: Number.NaN };
    const { places, cities, countryCount, cityCount } = collectFootprints([old, note("memos/new", bad)]);
    expect(memoLocations(old)).toEqual([legacy]);
    expect(places).toHaveLength(1);
    expect(cities[0].key).toBe(UNASSIGNED);
    expect([countryCount, cityCount]).toEqual([0, 0]);
    expect(footprintPath(legacy)).toMatch(/^\/footprints#[a-z0-9]+$/);
    expect(placeKey(legacy)).not.toEqual(placeKey({ ...legacy, longitude: 120.14 }));
  });
  it("normalizes domestic city suffixes without conflating countries", () => {
    expect(cityKey({ ...lake, city: " 杭州市 ", country: "中国" })).toBe(cityKey(lake));
    expect(cityKey({ ...lake, country: "OTHER" })).not.toBe(cityKey(lake));
    expect(cityKey({ ...tokyo, city: "八王子市" })).toBe("JP:八王子市");
  });
  it("honors the account preference until that city disappears and then selects the newest known city", () => {
    const { cities } = collectFootprints([note("memos/new", legacy, tokyo), note("memos/old", lake)]);
    expect(initialCity(cities, cityKey(lake)).name).toBe("杭州");
    expect(initialCity(cities, "deleted").name).toBe("东京");
    expect(initialCity(cities.slice(0, 1)).key).toBe(UNASSIGNED);
  });
});
