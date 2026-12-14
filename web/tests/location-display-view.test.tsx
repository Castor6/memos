import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import LocationDisplayView from "@/components/MemoMetadata/Location/LocationDisplayView";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";

vi.mock("@/components/map/PlaceMap", () => ({
  PlaceMap: () => <div data-testid="location-picker" />,
}));

vi.mock("@/components/map/services", () => ({ useMapMode: () => ["auto", vi.fn()] }));

describe("LocationDisplayView", () => {
  it.each([true, false])("links only the owner's private collection (owner=%s)", async (owner) => {
    const location = { latitude: 35, longitude: 139, placeholder: "东京塔", placeId: "my-place" } as Location;
    render(
      <MemoryRouter>
        <LocationDisplayView location={location} canViewFootprints={owner} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "东京塔" }));
    expect(await screen.findByTestId("location-picker")).toBeInTheDocument();
    const link = screen.queryByRole("link", { name: "查看同地点的笔记" });
    if (owner) expect(link?.getAttribute("href")).toMatch(/^\/footprints#[a-z0-9]+$/);
    else expect(link).toBeNull();
  });

  it("truncates the visible address while preserving the full value as a title", () => {
    const placeholder = "A very long street address that should not force the memo metadata row wider than its container";
    const location = { latitude: 1.3521, longitude: 103.8198, placeholder } as Location;

    render(<LocationDisplayView location={location} />);

    const trigger = screen.getByRole("button", { name: new RegExp(placeholder) });
    const visibleAddress = screen.getByText(placeholder);
    expect(trigger).toHaveAttribute("title", placeholder);
    expect(trigger).toHaveClass("max-w-full", "min-w-0");
    expect(visibleAddress).toHaveClass("min-w-0", "truncate");
  });
});
