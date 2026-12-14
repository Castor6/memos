import { fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MapCanvas from "@/components/map/MapCanvas";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("preserves the picker viewport until the selected coordinates change", () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubEnv("VITE_GEOAPIFY_FREE_ONLY", "false");
  const onViewChange = vi.fn();
  const picker = (lat: number, lng: number) => (
    <MapCanvas
      mode="international"
      onModeChange={vi.fn()}
      onChange={vi.fn()}
      center={{ lat, lng }}
      marker={{ lat, lng }}
      onViewChange={onViewChange}
      compact={false}
    />
  );
  const { getByLabelText, rerender } = render(picker(1, 2));
  fireEvent.click(getByLabelText("放大地图"));
  expect(onViewChange).toHaveBeenCalledTimes(1);
  expect(onViewChange).toHaveBeenLastCalledWith({ lat: 1, lng: 2 }, 16);
  rerender(picker(1, 2));
  expect(onViewChange).toHaveBeenCalledTimes(1);
  rerender(picker(3, 4));
  expect(onViewChange).toHaveBeenCalledTimes(2);
  expect(onViewChange).toHaveBeenLastCalledWith({ lat: 3, lng: 4 }, 15);
});
