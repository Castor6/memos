import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import MapCanvas from "@/components/map/MapCanvas";
import type { PlaceMapProps } from "@/components/map/types";

const center = { lat: 30.26, lng: 120.13 };
const props: PlaceMapProps = { center, onModeChange: vi.fn(), mode: "auto" };
const city = { ...center, id: "hz", count: 3, name: "杭州" };

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubEnv("VITE_GEOAPIFY_FREE_ONLY", "false");
  vi.stubEnv("VITE_AMAP_FREE_ONLY", "false");
});
afterEach(() => {
  vi.unstubAllEnvs();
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

it("does not select points in a read-only map", () => {
  const onChange = vi.fn();
  const { container, rerender } = render(<MapCanvas {...props} marker={center} />);
  fireEvent.click(container.querySelector(".leaflet-container")!);
  expect(onChange).not.toHaveBeenCalled();
  rerender(<MapCanvas {...props} marker={center} onChange={onChange} />);
  fireEvent.click(container.querySelector(".leaflet-container")!);
  expect(onChange).toHaveBeenCalledOnce();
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
  render(<MapCanvas {...props} global fitPoints={pins} pins={pins} onViewChange={onViewChange} />);
  const desktop = onViewChange.mock.calls.at(-1)![1];
  width = 430;
  act(() => resize());
  expect(onViewChange.mock.calls.at(-1)![1]).toBeLessThan(desktop);
});

it("does not give an overseas destination or unrelated history to the domestic SDK", async () => {
  vi.stubEnv("VITE_AMAP_JS_KEY", "test");
  vi.stubEnv("VITE_AMAP_SERVICE_HOST", "/_AMapService");
  vi.stubEnv("VITE_AMAP_FREE_ONLY", "true");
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
  const { rerender } = render(<MapCanvas {...props} pins={[city, shanghai, tokyo]} />);
  const script = document.querySelector("script[src*='amap.com']")!;
  await act(async () => {
    fireEvent.load(script);
  });
  expect(initialize).toHaveBeenCalledWith(expect.objectContaining({ showOversea: false }));
  expect(addMarker).toHaveBeenCalledTimes(1);
  expect(addMarker.mock.calls[0][0].content.title).toContain("杭州");
  rerender(<MapCanvas {...props} center={tokyo} pins={[tokyo]} />);
  expect(setZoomAndCenter).not.toHaveBeenCalled();
  expect(screen.getByText("© OpenStreetMap")).toBeInTheDocument();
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
