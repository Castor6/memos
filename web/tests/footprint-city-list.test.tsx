import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import CityList from "@/components/Footprints/CityList";
import { type FootprintCity, UNASSIGNED, WORLD } from "@/lib/footprints";

const mocks = vi.hoisted(() => ({ save: vi.fn(), refetch: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentUser: { name: "users/test" },
    userGeneralSetting: { defaultFootprintCity: "CN:杭州" },
    refetchSettings: mocks.refetch,
  }),
}));
vi.mock("@/hooks/useUserQueries", () => ({ useUpdateUserGeneralSetting: () => ({ mutateAsync: mocks.save }) }));
vi.mock("react-hot-toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const cities: FootprintCity[] = [
  { key: "CN:杭州", name: "杭州", country: "CN", places: [], memoCount: 12 },
  { key: "JP:东京", name: "东京", country: "JP", places: [], memoCount: 2 },
  { key: UNASSIGNED, name: "待补充城市", country: "", places: [], memoCount: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
});

it("keeps the default badge on the preferred city while navigating cities and the world map", () => {
  const choose = vi.fn();
  render(<CityList cities={cities} active="JP:东京" onChoose={choose} />);
  const preferred = screen.getByRole("button", { name: /^杭州/, pressed: false });
  expect(within(preferred).getByText("默认")).toBeVisible();
  expect(screen.getAllByText("默认")).toHaveLength(1);
  expect(screen.getByRole("button", { name: /^东京/, pressed: true })).toBeVisible();
  fireEvent.click(preferred);
  expect(choose).toHaveBeenLastCalledWith("CN:杭州");
  fireEvent.click(screen.getByRole("button", { name: "足迹版图" }));
  expect(choose).toHaveBeenLastCalledWith(WORLD);
  expect(mocks.save).not.toHaveBeenCalled();
});

it.each([
  ["东京", "设为默认城市", "JP:东京"],
  ["杭州", "取消默认城市", ""],
])("updates the default through the %s menu without navigating", async (city, action, value) => {
  const choose = vi.fn();
  render(<CityList cities={cities} active="JP:东京" onChoose={choose} />);
  fireEvent.click(screen.getByRole("button", { name: `${city}更多操作` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
  await waitFor(() => expect(mocks.refetch).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith({ generalSetting: { defaultFootprintCity: value }, updateMask: ["default_footprint_city"] });
  expect(choose).not.toHaveBeenCalled();
});

function rightClick(target: HTMLElement, clientY: number) {
  const event = createEvent.contextMenu(target, { button: 2, clientX: 100, clientY });
  fireEvent(target, event);
  return event.defaultPrevented;
}

it.each([
  { first: "杭州", initialAction: "取消默认城市", stats: /· 2 篇笔记/, action: "设为默认城市", value: "JP:东京" },
  { first: "东京", initialAction: "设为默认城市", stats: /· 12 篇笔记/, action: "取消默认城市", value: "" },
])("retargets the context menu from $first without navigating", async ({ first, initialAction, stats, action, value }) => {
  const choose = vi.fn();
  render(<CityList cities={cities} active={WORLD} onChoose={choose} />);
  expect(rightClick(screen.getByText(first), 100)).toBe(true);
  expect(await screen.findByRole("menuitem", { name: initialAction })).toBeVisible();
  expect(rightClick(screen.getByText(stats), 160)).toBe(true);
  const item = await screen.findByRole("menuitem", { name: action });
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: initialAction })).toBeNull());
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(item);
  await waitFor(() => expect(mocks.refetch).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith({ generalSetting: { defaultFootprintCity: value }, updateMask: ["default_footprint_city"] });
  expect(choose).not.toHaveBeenCalled();
});

it("filters city actions together with their rows and excludes unassigned places from defaults", () => {
  render(<CityList cities={cities} active={UNASSIGNED} onChoose={vi.fn()} />);
  expect(rightClick(screen.getByText("待补充城市"), 200)).toBe(false);
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("button", { name: /待补充城市更多操作/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "搜索城市" }), { target: { value: " 京 " } });
  expect(screen.queryByText("杭州")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "杭州更多操作" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "东京更多操作" })).toBeInTheDocument();
});
