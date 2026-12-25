import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import L from "leaflet";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { amapPosition } from "@/components/map/amap";
import { inMainland } from "@/components/map/coordinates";
import MapCanvas from "@/components/map/MapCanvas";
import { fit, project } from "@/components/map/surface";
import type { PlaceMapProps } from "@/components/map/types";

const center = { lat: 30.26, lng: 120.13 };
const props: PlaceMapProps = { center, onModeChange: vi.fn(), mode: "auto" };
const city = { ...center, id: "hz", count: 3, name: "杭州" };
const food = { id: "food", name: "美食", icon: "utensils", color: "#9b3232" };

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it("renders a credited keyless map and selectable city labels without changing zoom on a rerender", () => {
  const onSelect = vi.fn();
  const onViewChange = vi.fn();
  const pins = [city];
  const options = { ...props, pins, global: true, fitPoints: pins, onSelect, onViewChange };
  const { container, rerender } = render(<MapCanvas {...options} />);
  expect(screen.getByText("© OpenStreetMap")).toHaveAttribute("href", "https://www.openstreetmap.org/copyright");
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("https://tile.openstreetmap.org/"));
  fireEvent.click(screen.getByText("杭州"));
  expect(onSelect).toHaveBeenCalledWith("hz");
  expect(onViewChange).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "放大地图" }));
  expect(onViewChange).toHaveBeenLastCalledWith(expect.anything(), 7);
  rerender(<MapCanvas {...options} mode="international" center={{ ...center }} />);
  expect(onViewChange).toHaveBeenCalledTimes(2);
});

it("restores a reselected center after panning without recreating the map", () => {
  const leaflet = vi.spyOn(L, "map");
  const { rerender } = render(<MapCanvas {...props} recenterKey={0} />);
  const map = leaflet.mock.results[0].value as L.Map;
  const away = { lat: 30.3, lng: 120.2 };
  act(() => {
    map.panTo(away, { animate: false });
  });
  rerender(<MapCanvas {...props} center={{ ...center }} recenterKey={0} />);
  expect(map.getCenter().equals(away)).toBe(true);
  rerender(<MapCanvas {...props} recenterKey={1} />);
  expect(map.getCenter().equals(center)).toBe(true);
  expect(leaflet).toHaveBeenCalledOnce();
});

it("does not select points in a read-only map", () => {
  const onChange = vi.fn();
  const { container, rerender } = render(<MapCanvas {...props} marker={center} />);
  fireEvent.click(container.querySelector(".leaflet-container")!);
  expect(onChange).not.toHaveBeenCalled();
  rerender(<MapCanvas {...props} marker={center} onChange={onChange} />);
  fireEvent.click(container.querySelector(".leaflet-container")!);
  expect(onChange).toHaveBeenCalledOnce();
});

it("refreshes a selected preview marker when its tag loads or is removed, without adding a note count", () => {
  const { container, rerender } = render(<MapCanvas {...props} marker={center} />);
  expect(container.querySelector(".place-picked")).not.toBeNull();
  rerender(<MapCanvas {...props} marker={center} markerTag={{ ...food, icon: "emoji:🍜" }} />);
  expect(container.querySelector(".place-selected .place-tag-emoji")).toHaveTextContent("🍜");
  expect(container.querySelector(".place-picked, .place-count")).toBeNull();
  rerender(<MapCanvas {...props} marker={center} />);
  expect(container.querySelector(".place-tagged")).toBeNull();
  expect(container.querySelector(".place-picked")).not.toBeNull();
});

it("separates collocated places at maximum zoom and treats labels as plain text", () => {
  const onSelect = vi.fn();
  const pins = [city, { ...city, id: "other", name: "<img src=x>" }];
  const { container } = render(<MapCanvas {...props} pins={pins} zoom={19} onSelect={onSelect} />);
  const markers = container.querySelectorAll(".place-symbol");
  expect(markers).toHaveLength(2);
  expect(markers[0].querySelector("img")).toBeNull();
  fireEvent.click(markers[1]);
  expect(onSelect).toHaveBeenCalledWith("other");
});

it("renders the primary tag, note count and selected place name without changing the click target", () => {
  const onSelect = vi.fn();
  const pins = [{ ...city, tag: food }];
  const { container, rerender } = render(<MapCanvas {...props} pins={pins} onSelect={onSelect} />);
  const pin = container.querySelector<HTMLElement>(".place-tagged")!;
  expect(pin.style.getPropertyValue("--pin-color")).toBe(food.color);
  expect(pin.style.color).toBe("");
  expect(pin.querySelector(".place-count")).toHaveTextContent("3");
  expect(pin.querySelector(".place-label")).toBeNull();
  expect(pin.title).toContain("美食");
  fireEvent.click(pin.querySelector("svg.lucide-utensils")!);
  expect(onSelect).toHaveBeenCalledWith(city.id);

  rerender(<MapCanvas {...props} pins={pins} selectedId={city.id} onSelect={onSelect} />);
  const selected = container.querySelector(".place-tagged.place-selected")!;
  expect(selected.querySelector(".place-label")).toHaveTextContent(city.name);
  expect(selected.querySelector(".place-count")).toHaveTextContent("3");
  expect(selected.querySelector("svg.lucide-utensils")).not.toBeNull();
});

it.each([
  ["emoji:🍜", "🍜"],
  ["emoji:👩🏽‍💻", "👩🏽‍💻"],
])("renders %s as text with the original pin, badge and selection behavior", (icon, text) => {
  const onSelect = vi.fn();
  const pins = [{ ...city, tag: { ...food, icon, color: "#ffffaa" } }];
  const { container, rerender } = render(<MapCanvas {...props} pins={pins} onSelect={onSelect} />);
  const pin = container.querySelector<HTMLElement>(".place-tagged")!;
  const glyph = pin.querySelector(".place-tag-emoji")!;
  expect(glyph).toHaveTextContent(text);
  expect(glyph).toHaveAttribute("aria-hidden", "true");
  expect(pin.style.getPropertyValue("--pin-color")).toBe("#ffffaa");
  expect(pin.style.color).toBe("rgb(23, 32, 51)");
  expect(pin.querySelector(".place-count")).toHaveTextContent("3");
  expect(pin.querySelector("svg")).toBeNull();
  fireEvent.click(glyph);
  expect(onSelect).toHaveBeenCalledWith(city.id);
  rerender(<MapCanvas {...props} pins={pins} selectedId={city.id} onSelect={onSelect} />);
  const selected = container.querySelector(".place-tagged.place-selected")!;
  expect(selected.querySelector(".place-tag-emoji")).toHaveTextContent(text);
  expect(selected.querySelector(".place-label")).toHaveTextContent(city.name);
  expect(selected.querySelector(".place-count")).toHaveTextContent("3");
});

it.each(["char:茶", "emoji:<img src=x>"])("falls back to the built-in pin for obsolete or invalid icons (%s)", (icon) => {
  const pins = [{ ...city, tag: { ...food, icon } }];
  const { container } = render(<MapCanvas {...props} pins={pins} />);
  const pin = container.querySelector(".place-tagged")!;
  expect(pin.querySelector("svg.lucide-map-pin")).not.toBeNull();
  expect(pin.querySelector("img, .place-tag-emoji")).toBeNull();
});

it.each(["utensils", "emoji:🍜"])("keeps %s out of overview dots and clusters", (icon) => {
  const tagged = { ...city, tag: { ...food, icon } };
  const { container, rerender } = render(<MapCanvas {...props} pins={[tagged]} zoom={8} />);
  const dot = container.querySelector<HTMLElement>(".place-dot")!;
  expect(dot.style.getPropertyValue("--pin-color")).toBe(food.color);
  expect(dot.querySelector("svg, .place-tag-emoji")).toBeNull();
  rerender(<MapCanvas {...props} pins={[tagged, { ...city, id: "other" }]} zoom={8} />);
  const group = container.querySelector(".place-group")!;
  expect(group).not.toHaveClass("place-tagged");
  expect(group.querySelector("svg, .place-tag-emoji, .place-count")).toBeNull();
});

it("fans out tagged markers with separate icons and safely handles custom colors and names", () => {
  const bright = { ...food, name: "<img src=x>", color: "#ffffaa" };
  const pins = [
    { ...city, tag: bright },
    { ...city, id: "other", tag: food },
    { ...city, id: "invalid", tag: { ...food, color: "url(https://example.org/)" } },
  ];
  const { container } = render(<MapCanvas {...props} pins={pins} zoom={19} />);
  const markers = container.querySelectorAll<HTMLElement>(".place-symbol");
  expect(markers).toHaveLength(3);
  expect(markers[0].style.translate).not.toBe(markers[1].style.translate);
  expect(markers[0].style.color).toBe("rgb(23, 32, 51)");
  expect(markers[0].querySelector("img")).toBeNull();
  expect(container.querySelectorAll(".place-tagged svg.lucide-utensils")).toHaveLength(2);
  expect(markers[2].style.getPropertyValue("--pin-color")).toBe("");
  expect(markers[2]).not.toHaveClass("place-tagged");
});

it("refits the same data after a desktop-to-mobile width change", () => {
  let resize = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  let width = 1100;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(650);
  const pins = [city, { id: "tyo", lng: 139.7454, lat: 35.66, name: "东京" }];
  const onViewChange = vi.fn();
  render(<MapCanvas {...props} global internationalOnly fitPoints={pins} pins={pins} onViewChange={onViewChange} />);
  const desktop = onViewChange.mock.calls.at(-1)![1];
  width = 430;
  act(() => resize());
  expect(onViewChange.mock.calls.at(-1)![1]).toBeLessThan(desktop);
});

it("keeps mainland overviews onshore and fits both sides of a bay", () => {
  const shanghai = { lat: 31.23, lng: 121.47 };
  const dalian = { lat: 38.91, lng: 121.61 };
  const el = document.createElement("div");
  Object.defineProperties(el, { clientWidth: { value: 430 }, clientHeight: { value: 600 } });
  for (const points of [[shanghai], [shanghai, dalian]]) {
    const view = fit(points, el, 0, 0, { global: true, mainland: true })!;
    expect(inMainland(view.center)).toBe(true);
    for (const point of points) {
      const offset = project(point, view.zoom).subtract(project(view.center, view.zoom));
      expect(Math.abs(offset.x)).toBeLessThan(el.clientWidth / 2);
      expect(Math.abs(offset.y)).toBeLessThan(el.clientHeight / 2);
    }
  }
});

it("does not give an overseas destination or unrelated history to the domestic SDK", async () => {
  const setZoomAndCenter = vi.fn();
  const addMarker = vi.fn();
  const initialize = vi.fn();
  vi.stubGlobal("AMap", {
    Map: class {
      constructor(_: HTMLElement, options: object) {
        initialize(options);
      }
      setZoomAndCenter = setZoomAndCenter;
      on() {}
      destroy() {}
    },
    Pixel: class {},
    Marker: class {
      constructor(options: object) {
        addMarker(options);
      }
      setMap() {}
      on() {}
    },
  });
  const tokyo = { id: "tyo", lng: 139.7454, lat: 35.66, name: "东京" };
  const shanghai = { id: "sh", lat: 31.23, lng: 121.47, name: "上海" };
  const keys = { amapJsKey: "test", geoapifyApiKey: "" };
  const { rerender } = render(<MapCanvas {...props} keys={keys} pins={[city, shanghai, tokyo]} />);
  const script = document.querySelector("script[src*='amap.com']")!;
  await act(async () => {
    fireEvent.load(script);
  });
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ showOversea: false }));
  expect(addMarker).toHaveBeenCalledTimes(1);
  expect(addMarker.mock.calls[0][0].content.title).toContain("杭州");
  rerender(<MapCanvas {...props} keys={keys} center={tokyo} pins={[tokyo]} />);
  expect(setZoomAndCenter).not.toHaveBeenCalled();
  expect(screen.getByText("© OpenStreetMap")).toBeInTheDocument();
  script.remove();
});

it.each(["auto", "amap"] as const)("keeps AMap during offshore pans and zooms in %s mode until the user switches", async (mode) => {
  const keys = { amapJsKey: `pan-${mode}`, geoapifyApiKey: "international-test" };
  const onModeChange = vi.fn();
  const onViewChange = vi.fn();
  const options = { ...props, keys, mode, onModeChange, onViewChange };
  const { container, rerender } = render(<MapCanvas {...options} />);
  const script = document.querySelector("script[src*='amap.com']")!;
  const tokyo = { lat: 35.66, lng: 139.7454 };
  const initialize = vi.fn();
  const destroy = vi.fn();
  const setZoomAndCenter = vi.fn();
  let moveEnd = () => {};
  let zoomEnd = () => {};
  let zoom = 6;
  const setZoom = vi.fn((value: number) => {
    zoom = value;
    zoomEnd();
  });
  vi.stubGlobal("AMap", {
    Map: class {
      constructor(_: HTMLElement, options: object) {
        initialize(options);
      }
      on(event: string, handler: () => void) {
        if (event === "moveend") moveEnd = handler;
        if (event === "zoomend") zoomEnd = handler;
      }
      getCenter = () => tokyo;
      getZoom = () => zoom;
      setZoom = setZoom;
      setZoomAndCenter = setZoomAndCenter;
      destroy = destroy;
    },
  });
  await act(async () => {
    fireEvent.load(script);
  });
  act(() => moveEnd());
  expect(onViewChange).toHaveBeenCalledWith(expect.anything(), 6);
  expect(inMainland(onViewChange.mock.calls.at(-1)![0])).toBe(false);
  expect(destroy).not.toHaveBeenCalled();
  expect(container.querySelector(".leaflet-container")).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "放大地图" }));
  expect(onViewChange).toHaveBeenLastCalledWith(expect.anything(), 7);
  fireEvent.click(screen.getByRole("button", { name: "缩小地图" }));
  expect(onViewChange).toHaveBeenLastCalledWith(expect.anything(), 6);
  expect(destroy).not.toHaveBeenCalled();
  expect(setZoomAndCenter).not.toHaveBeenCalled();
  expect(onModeChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "地图服务" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "国际地图" }));
  expect(onModeChange).toHaveBeenCalledWith("international");
  rerender(<MapCanvas {...options} mode="international" />);
  expect(destroy).toHaveBeenCalledOnce();
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("maps.geoapify.com"));

  await act(async () => rerender(<MapCanvas {...options} />));
  expect(initialize).toHaveBeenCalledTimes(2);
  expect(initialize.mock.calls[1][0].center).toEqual(initialize.mock.calls[0][0].center);
  rerender(<MapCanvas {...options} center={tokyo} internationalOnly />);
  expect(destroy).toHaveBeenCalledTimes(2);
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("maps.geoapify.com"));
  script.remove();
});

it("keeps an international location on the same map after panning back to the mainland", () => {
  const keys = { amapJsKey: "domestic", geoapifyApiKey: "international" };
  const leaflet = vi.spyOn(L, "map");
  const onViewChange = vi.fn();
  const { container } = render(<MapCanvas {...props} keys={keys} center={{ lat: 35.66, lng: 139.74 }} onViewChange={onViewChange} />);
  const map = leaflet.mock.results[0].value as L.Map;
  leaflet.mockRestore();
  act(() => {
    map.panTo(center, { animate: false });
  });
  expect(onViewChange).toHaveBeenCalledWith(expect.objectContaining(center), 15);
  expect(container.querySelector(".leaflet-container")).toBe(map.getContainer());
  expect(document.querySelector("script[src*='amap.com']")).toBeNull();
});

it("reveals a mainland place from the list after panning offshore", async () => {
  const keys = { amapJsKey: "reveal-after-pan", geoapifyApiKey: "" };
  const shanghai = { id: "sh", lat: 31.23, lng: 121.47, name: "上海" };
  const options = { ...props, keys, zoom: 8, center: shanghai, pins: [shanghai] };
  const { container, rerender } = render(<MapCanvas {...options} />);
  const script = document.querySelector("script[src*='amap.com']")!;
  let moveEnd = () => {};
  const setZoomAndCenter = vi.fn();
  vi.stubGlobal("AMap", {
    Map: class {
      constructor(el: HTMLElement) {
        Object.defineProperties(el, { clientWidth: { value: 1100 }, clientHeight: { value: 800 } });
      }
      on(event: string, handler: () => void) {
        if (event === "moveend") moveEnd = handler;
      }
      getCenter = () => ({ lat: 31.23, lng: 125 });
      getZoom = () => 8;
      setZoomAndCenter = setZoomAndCenter;
      destroy() {}
    },
    Pixel: class {},
    Marker: class {
      setMap() {}
      on() {}
    },
  });
  await act(async () => {
    fireEvent.load(script);
  });
  act(() => moveEnd());
  expect(setZoomAndCenter).not.toHaveBeenCalled();
  rerender(<MapCanvas {...options} selectedId="sh" />);
  expect(setZoomAndCenter).toHaveBeenCalledWith(8, amapPosition(shanghai), true);
  expect(container.querySelector(".leaflet-container")).toBeNull();
  script.remove();
});

it("keeps AMap's relative positioning off the viewport and the next international map", async () => {
  const keys = { amapJsKey: "layout-test", geoapifyApiKey: "international-test" };
  const { container, rerender } = render(<MapCanvas {...props} keys={keys} bottomInset={120} />);
  vi.stubGlobal("AMap", {
    Map: class {
      constructor(el: HTMLElement) {
        el.classList.add("amap-container");
        el.style.position = "relative";
      }
      on() {}
      destroy() {}
    },
  });
  const script = document.querySelector("script[src*='amap.com']")!;
  await act(async () => {
    fireEvent.load(script);
  });
  const domestic = container.querySelector(".amap-container")!;
  expect(domestic).toHaveClass("size-full");
  expect(domestic.parentElement).toHaveClass("absolute", "inset-0");
  expect(domestic.parentElement).toHaveStyle({ bottom: "120px" });

  rerender(<MapCanvas {...props} keys={keys} center={{ lat: 35.66, lng: 139.7454 }} />);
  expect(domestic).not.toBeInTheDocument();
  expect(container.querySelector(".leaflet-container")).toHaveClass("size-full");
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("maps.geoapify.com"));
  script.remove();
});

it("keeps the whole mixed overview international and restores AMap for mainland-only footprints", async () => {
  const keys = { amapJsKey: "overview-test", geoapifyApiKey: "carto-test" };
  const onModeChange = vi.fn();
  const options = { ...props, keys, global: true, onModeChange, pins: [city] };
  const { container, rerender } = render(<MapCanvas {...options} internationalOnly />);
  const selector = screen.getByRole("button", { name: "地图服务" });
  expect(selector).toHaveAttribute("title", "自动选择");
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("/tile/osm-carto/"));
  rerender(<MapCanvas {...options} internationalOnly mode="amap" />);
  expect(selector).toHaveAttribute("title", "国际地图");
  expect(screen.queryByText(/仅支持中国大陆/)).toBeNull();
  expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  expect(container.querySelector(".leaflet-tile")).toHaveAttribute("src", expect.stringContaining("/tile/osm-carto/"));

  rerender(<MapCanvas {...options} mode="international" />);
  expect(document.querySelector("script[src*='amap.com']")).toBeNull();
  rerender(<MapCanvas {...options} />);
  const script = document.querySelector("script[src*='amap.com']")!;
  const initialize = vi.fn();
  vi.stubGlobal("AMap", {
    Map: class {
      constructor(_: HTMLElement, options: object) {
        initialize(options);
      }
      on() {}
      destroy() {}
    },
    Pixel: class {},
    Marker: class {
      setMap() {}
      on() {}
    },
  });
  await act(async () => {
    fireEvent.load(script);
  });
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ showOversea: false }));
  expect(container.querySelector(".leaflet-container")).toBeNull();
  rerender(<MapCanvas {...options} mode="amap" />);
  expect(selector).toHaveAttribute("title", "高德地图");
  expect(onModeChange).not.toHaveBeenCalled();
  script.remove();
});

it("preserves the explicit viewport on return and reveals the next selected place", () => {
  const onViewChange = vi.fn();
  const pins = [city, { ...city, id: "another", lng: center.lng + 0.1 }];
  const options = { ...props, zoom: 15, center: { ...center, lat: center.lat + 0.05 }, pins, onViewChange };
  const { rerender } = render(<MapCanvas {...options} selectedId={city.id} />);
  expect(onViewChange).not.toHaveBeenCalled();
  rerender(<MapCanvas {...options} selectedId="another" />);
  expect(onViewChange).toHaveBeenCalledWith(expect.anything(), 15);
});

it("replaces and removes the international tile key when runtime settings change", () => {
  const map = (key: string) => <MapCanvas {...props} mode="international" keys={{ amapJsKey: "", geoapifyApiKey: key }} />;
  const { container, rerender } = render(map("first"));
  const tiles = () => container.querySelector(".leaflet-tile");
  expect(tiles()).toHaveAttribute("src", expect.stringContaining("https://maps.geoapify.com/v1/tile/osm-carto/"));
  expect(tiles()).toHaveAttribute("src", expect.stringContaining("apiKey=first"));
  expect(container.querySelector(".place-tiles")).toBeInTheDocument();
  rerender(map("second"));
  expect(tiles()).toHaveAttribute("src", expect.stringContaining("apiKey=second"));
  rerender(map(""));
  expect(tiles()).toHaveAttribute("src", expect.stringContaining("https://tile.openstreetmap.org/"));
  expect(container.querySelector(".place-tiles")).toBeInTheDocument();
  expect(container.querySelector('[src*="apiKey"]')).toBeNull();
});

it("loads private pictures only for visible place markers and keeps counts and selections", async () => {
  const id = "a3".repeat(16);
  const tag = { ...food, icon: `image:${id}` };
  const pin = { ...city, tag };
  const src = "data:image/png;base64,AQID";
  const loadTagImage = vi.fn().mockResolvedValue(src);
  const onSelect = vi.fn();
  const options = { ...props, onSelect, loadTagImage };
  const { container, rerender } = render(<MapCanvas {...options} pins={[pin]} zoom={8} />);
  expect(loadTagImage).not.toHaveBeenCalled();
  rerender(<MapCanvas {...options} pins={[pin, { ...pin, id: "second" }]} zoom={14} />);
  expect(loadTagImage).not.toHaveBeenCalled();
  rerender(<MapCanvas {...options} pins={[pin]} selectedId={pin.id} zoom={15} />);
  await waitFor(() => expect(container.querySelector(".place-image img")).toHaveAttribute("src", src));
  expect(loadTagImage).toHaveBeenCalledWith(id);
  const selected = container.querySelector(".place-selected")!;
  expect(selected.querySelector(".place-count")).toHaveTextContent("3");
  expect(selected.querySelector(".place-label")).toHaveTextContent(city.name);
  fireEvent.click(selected);
  expect(onSelect).toHaveBeenCalledWith(city.id);
  loadTagImage.mockRejectedValueOnce(new Error("missing"));
  await act(async () => rerender(<MapCanvas {...options} marker={center} markerTag={tag} />));
  expect(container.querySelector(".place-selected svg.lucide-map-pin")).not.toBeNull();
  expect(container.querySelector(".place-image")).toBeNull();
});

it("defers offscreen marker images until they enter the map and stops observing on removal", async () => {
  const observe = vi.fn();
  const disconnect = vi.fn();
  const unobserve = vi.fn();
  let intersect!: (isIntersecting: boolean) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = observe;
      disconnect = disconnect;
      unobserve = unobserve;
      constructor(callback: IntersectionObserverCallback) {
        intersect = (isIntersecting) =>
          callback(
            [{ target: observe.mock.calls[0][0], isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      }
    },
  );
  const id = "a3".repeat(16);
  const loadTagImage = vi.fn().mockResolvedValue("data:image/png;base64,AQID");
  const pin = { ...city, tag: { ...food, icon: `image:${id}` } };
  const { container, unmount } = render(<MapCanvas {...props} pins={[pin]} zoom={15} loadTagImage={loadTagImage} />);
  expect(observe).toHaveBeenCalledOnce();
  intersect(false);
  expect(loadTagImage).not.toHaveBeenCalled();
  intersect(true);
  await waitFor(() => expect(container.querySelector(".place-image img")).not.toBeNull());
  expect(loadTagImage).toHaveBeenCalledExactlyOnceWith(id);
  expect(unobserve).toHaveBeenCalledOnce();
  unmount();
  expect(disconnect).toHaveBeenCalledOnce();
});
