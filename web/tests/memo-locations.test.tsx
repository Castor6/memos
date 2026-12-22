import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EditorMetadata } from "@/components/MemoEditor/components/EditorMetadata";
import { cacheService } from "@/components/MemoEditor/services/cacheService";
import { memoService } from "@/components/MemoEditor/services/memoService";
import { createInitialState, EditorProvider } from "@/components/MemoEditor/state";
import { LocationDialog } from "@/components/MemoMetadata/Location/LocationDialog";
import type { MapPoint, PlaceMapProps, PlaceResult } from "@/components/map/types";
import { placeAnchor } from "@/lib/footprints";
import { type Location, LocationSchema, MemoSchema, Visibility } from "@/types/proto/api/v1/memo_service_pb";

const clients = vi.hoisted(() => ({ getMemo: vi.fn(), updateMemo: vi.fn(), createMemo: vi.fn() }));
const map = vi.hoisted(() => ({
  locate: vi.fn(),
  reversePlace: vi.fn(),
  nearbyPlaces: vi.fn(),
  searchPlaces: vi.fn(),
  useMapMode: () => ["auto", vi.fn()],
}));
vi.mock("@/connect", () => ({ memoServiceClient: clients }));
const config = vi.hoisted(() => ({ isError: false, isLoading: false, refetch: vi.fn() }));
vi.mock("@/hooks/useMapConfig", () => ({ useMapConfig: () => config }));
vi.mock("@/components/map/services", () => map);
vi.mock("@/components/map/PlaceMap", () => ({
  PlaceMap: ({ onChange, center, recenterKey, markerTag }: PlaceMapProps) => (
    <button
      type="button"
      data-center={`${center.lat},${center.lng}`}
      data-recenter={recenterKey}
      data-icon={markerTag?.icon}
      onClick={() => onChange?.({ lat: 0, lng: 0 })}
    >
      地图选点
    </button>
  ),
}));
vi.mock("@/hooks/useFootprints", () => ({ useFootprints: () => ({ places: [{ key: tower.placeId, location: tower, memos: [] }] }) }));
vi.mock("@/hooks/usePlaceTags", () => ({ usePlaceTagQuery: () => ({ data: { byPlace: placeTags } }) }));

const tower = create(LocationSchema, {
  placeholder: "东京塔",
  city: "东京",
  country: "JP",
  latitude: 35.6586,
  longitude: 139.7454,
  placeId: "tower",
});
const bridge = create(LocationSchema, { placeholder: "断桥", latitude: 30.26, longitude: 120.15 });
const memo = create(MemoSchema, { name: "memos/1", content: "游记", explicitTags: true, location: bridge });
const placeTags = new Map([
  [
    placeAnchor(tower),
    [
      { id: "night", name: "夜景", icon: "emoji:🌃", color: "#3578D6" },
      { id: "culture", name: "人文", icon: "landmark", color: "#8857CD" },
    ],
  ],
]);

describe("memo locations", () => {
  beforeEach(() => {
    clients.getMemo.mockResolvedValue(memo);
    clients.updateMemo.mockImplementation(async ({ memo }) => memo);
    clients.createMemo.mockImplementation(async ({ memo }) => memo);
  });

  it("shows only the primary icon beside an editable place and a pin for an untagged place", () => {
    const state = createInitialState();
    state.metadata.locations = [tower, bridge];
    render(
      <EditorProvider initialEditorState={state}>
        <EditorMetadata />
      </EditorProvider>,
    );
    const tagged = screen.getByRole("button", { name: "编辑地点 东京塔" });
    expect(tagged).toHaveTextContent("🌃");
    expect(tagged.querySelector("svg")).toBeNull();
    expect(screen.getByRole("button", { name: "编辑地点 断桥" }).querySelector("svg.lucide-map-pin")).not.toBeNull();
    expect(screen.getByRole("button", { name: "编辑地点标签 东京塔" })).toBeEnabled();
  });

  it.each([
    Visibility.PRIVATE,
    Visibility.PROTECTED,
    Visibility.PUBLIC,
  ])("warns about the parent visibility for comments even when the editor defaults to %s", (visibility) => {
    const state = createInitialState();
    state.metadata = { ...state.metadata, locations: [tower], visibility };
    render(
      <EditorProvider initialEditorState={state}>
        <EditorMetadata isComment />
      </EditorProvider>,
    );
    expect(screen.getByText(/评论跟随原笔记的可见范围，.*第一个地点「东京塔」的名称和坐标/)).toBeInTheDocument();
    expect(screen.queryByText(/公开笔记|站内可见笔记/)).toBeNull();
  });

  it("shows which place is public and updates the warning when removing it", () => {
    const state = createInitialState();
    state.metadata = { ...state.metadata, locations: [bridge, tower], visibility: Visibility.PUBLIC };
    render(
      <EditorProvider initialEditorState={state}>
        <EditorMetadata />
      </EditorProvider>,
    );
    expect(screen.getByText(/第一个地点「断桥」/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "移除地点 断桥" }));
    expect(screen.getByText(/第一个地点「东京塔」/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "移除地点 东京塔" }));
    expect(screen.queryByText(/第一个地点/)).toBeNull();
  });

  it("retains both locations in a draft even before typing and creates the memo in order", async () => {
    const state = createInitialState();
    const locations = [bridge, tower];
    cacheService.saveNow("places", "", { ...state.metadata, locations });
    const draft = cacheService.loadMetadata("places");
    expect(draft?.locations).toEqual(locations);
    state.metadata = { ...state.metadata, ...draft };
    state.content = memo.content;
    await memoService.save(state, {});
    expect(clients.createMemo.mock.calls[0][0].memo.locations).toEqual(locations);
    cacheService.saveNow("places", "", { ...state.metadata, locations: [] });
    expect(cacheService.loadMetadata("places")).toBeUndefined();
  });

  it("edits a legacy place, appends another, then explicitly removes all", async () => {
    const state = { ...createInitialState(), ...memoService.fromMemo(memo) };
    expect(state.metadata.locations).toEqual([bridge]);
    const options = { memoName: memo.name };
    expect((await memoService.save(state, options)).hasChanges).toBe(false);
    state.metadata.locations = [bridge, tower];
    await memoService.save(state, options);
    expect(clients.updateMemo.mock.calls[0][0]).toMatchObject({
      memo: { locations: [bridge, tower] },
      updateMask: { paths: ["locations", "update_time"] },
    });
    const updated = create(MemoSchema, { ...memo, locations: [bridge, tower] });
    clients.getMemo.mockResolvedValue(updated);
    const cleared = { ...createInitialState(), ...memoService.fromMemo(updated) };
    cleared.metadata.locations = [];
    await memoService.save(cleared, options);
    expect(clients.updateMemo.mock.calls[1][0]).toMatchObject({
      memo: { locations: [] },
      updateMask: { paths: ["locations", "update_time"] },
    });
  });

  it("does not overwrite a newer list while only changing content", async () => {
    const state = { ...createInitialState(), ...memoService.fromMemo(memo), content: "改正文" };
    clients.getMemo.mockResolvedValue({ ...memo, locations: [bridge, tower] });
    await memoService.save(state, { memoName: memo.name });
    expect(clients.updateMemo.mock.calls[0][0].updateMask.paths).toEqual(["content", "update_time"]);
  });
});

function openPicker(initial?: Location, locations: Location[] = initial ? [initial] : []) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocationDialog locations={locations} initial={initial} onClose={onClose} onConfirm={onConfirm} />
    </QueryClientProvider>,
  );
  return { onConfirm, onClose };
}

describe("place picker", () => {
  it("keeps the primary icon when selecting a historical place and confirms its original identity", () => {
    const { onConfirm } = openPicker(bridge);
    fireEvent.click(screen.getByText("历史地点"));
    const history = screen.getByRole("button", { name: /^东京塔\s*东京$/ });
    expect(history).toHaveTextContent("🌃");
    fireEvent.click(history);
    expect(screen.getByRole("button", { name: /^东京塔\s*编辑地点信息$/ })).toHaveTextContent("🌃");
    expect(screen.getByText("地图选点")).toHaveAttribute("data-icon", "emoji:🌃");
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm).toHaveBeenCalledWith(tower);
  });

  it("submits the latest keyword immediately and blurs without repeating a pending or completed search", async () => {
    const request = Promise.withResolvers<PlaceResult[]>();
    map.searchPlaces.mockReturnValue(request.promise);
    const { onConfirm, onClose } = openPicker(tower);
    const input = screen.getByRole("searchbox");
    input.focus();
    fireEvent.change(input, { target: { value: "芝" } });
    fireEvent.change(input, { target: { value: " 芝公园 " } });
    expect(map.searchPlaces).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).not.toHaveFocus();
    expect(input).toHaveAttribute("enterkeyhint", "search");
    expect(map.searchPlaces).toHaveBeenCalledWith(undefined, "芝公园", "东京", "auto", expect.anything());
    expect(screen.getByText("附近地点")).not.toBeVisible();
    input.focus();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).not.toHaveFocus();
    request.resolve([{ name: "芝公园", city: "东京", country: "JP", lat: 35.65, lng: 139.74, placeId: "park", distance: NaN }]);
    expect((await screen.findByText("芝公园")).closest("button")).toHaveTextContent("东京");
    input.focus();
    fireEvent.submit(input.closest("form")!);
    expect(input).not.toHaveFocus();
    expect(map.searchPlaces).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByText("附近地点")).toBeInTheDocument();
    expect(screen.queryByText("加载中…")).not.toBeInTheDocument();
  });

  it("hides the map and controls only while typing and restores the previous place and nearby results on clear", async () => {
    map.nearbyPlaces.mockResolvedValue([{ name: "赤羽桥", city: "东京", lat: 35.655, lng: 139.745, placeId: "station", distance: 420 }]);
    map.searchPlaces.mockResolvedValue([]);
    openPicker(tower);
    fireEvent.click(screen.getByText("附近地点"));
    await screen.findByText("赤羽桥");
    const input = screen.getByRole("searchbox");
    const canvas = screen.getByRole("button", { name: "地图选点" });
    input.focus();
    expect(screen.getByText("当前位置")).toBeVisible();
    expect(screen.queryByLabelText("清空搜索")).toBeNull();
    fireEvent.change(input, { target: { value: "公园" } });
    expect(screen.queryByRole("button", { name: "地图选点" })).toBeNull();
    expect(screen.getByText("当前位置")).not.toBeVisible();
    expect(screen.getByText("历史地点")).not.toBeVisible();
    expect(screen.queryByText("编辑地点信息")).toBeNull();
    expect(screen.getByText("确定")).toBeDisabled();
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByText("未找到地点，请更换关键词或城市");
    fireEvent.click(screen.getByLabelText("清空搜索"));
    expect(screen.getByRole("button", { name: "地图选点" })).toBe(canvas);
    expect(canvas).toHaveAttribute("data-recenter", "0");
    expect(screen.getByText("东京塔")).toBeVisible();
    expect(screen.getByText("确定")).toBeEnabled();
    expect(screen.getByText("赤羽桥")).toBeVisible();
    fireEvent.click(screen.getByText("历史地点"));
    fireEvent.click(screen.getByText("附近地点"));
    expect(input).toHaveValue("");
    expect(screen.getByText("赤羽桥").closest("button")).toHaveTextContent("420 米");
    expect(map.nearbyPlaces).toHaveBeenCalledOnce();
  });

  it("keeps focus while composing and during auto-search, then blurs without searching again", async () => {
    vi.useFakeTimers();
    try {
      map.searchPlaces.mockResolvedValue([]);
      openPicker(tower);
      const input = screen.getByRole("searchbox");
      input.focus();
      fireEvent.compositionStart(input);
      fireEvent.change(input, { target: { value: "zhi" } });
      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(input).toHaveFocus();
      expect(map.searchPlaces).not.toHaveBeenCalled();
      fireEvent.change(input, { target: { value: "芝" } });
      fireEvent.compositionEnd(input);
      fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
      await act(() => vi.advanceTimersByTimeAsync(449));
      expect(map.searchPlaces).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(input).toHaveFocus();
      expect(map.searchPlaces).toHaveBeenCalledWith(undefined, "芝", "东京", "auto", expect.anything());
      fireEvent.keyDown(input, { key: "Enter" });
      expect(input).not.toHaveFocus();
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(map.searchPlaces).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps history filtering local and dismisses the keyboard even without a keyword", () => {
    openPicker(tower);
    const input = screen.getByRole("searchbox");
    input.focus();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).not.toHaveFocus();
    fireEvent.click(screen.getByText("历史地点"));
    input.focus();
    fireEvent.change(input, { target: { value: "东京" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).not.toHaveFocus();
    expect(input).toHaveValue("东京");
    expect(screen.getByText("历史地点")).not.toBeVisible();
    expect(screen.queryByText("编辑地点信息")).toBeNull();
    fireEvent.click(screen.getByText("东京塔"));
    expect(screen.getByRole("button", { name: "地图选点" })).toHaveAttribute("data-recenter", "1");
    expect(input).toHaveValue("");
    expect(screen.getByText("历史地点")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("编辑地点信息")).toBeInTheDocument();
    expect(map.searchPlaces).not.toHaveBeenCalled();
  });

  it("shows keyword distances from the device even after choosing another point on the map", async () => {
    map.locate.mockResolvedValue({ lat: 30.26, lng: 120.13 });
    map.reversePlace.mockResolvedValue({ name: "断桥", city: "杭州", country: "CN" });
    map.nearbyPlaces.mockResolvedValue([]);
    map.searchPlaces.mockResolvedValue([{ name: "咖啡店", city: "杭州", lat: 30.261, lng: 120.13, placeId: "coffee", distance: NaN }]);
    openPicker();
    await screen.findByText("断桥");
    fireEvent.click(screen.getByText("地图选点"));
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "咖啡" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect((await screen.findByText("咖啡店")).closest("button")).toHaveTextContent("111 米");
  });

  it("retries the map configuration after a transient error without losing the selection", () => {
    config.isError = true;
    try {
      const { onConfirm } = openPicker(tower);
      expect(screen.getByText("地图服务配置加载失败")).toBeInTheDocument();
      fireEvent.click(screen.getByText("重试"));
      expect(config.refetch).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByText("确定"));
      expect(onConfirm).toHaveBeenCalledWith(tower);
    } finally {
      config.isError = false;
    }
  });

  it("prevents a duplicate from history and cancels without changing the memo", () => {
    const { onConfirm, onClose } = openPicker(bridge, [bridge, tower]);
    fireEvent.click(screen.getByText("历史地点"));
    fireEvent.click(screen.getByText("东京塔"));
    expect(screen.getByText("确定")).toBeDisabled();
    fireEvent.click(screen.getByText("取消"));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("preserves the exact GPS fix while applying a nearby address", async () => {
    map.locate.mockResolvedValue({ lat: 30.12345, lng: 120.98765 });
    map.reversePlace.mockResolvedValue({ lat: 30.123, lng: 120.987, name: "小路", city: "杭州", country: "CN" });
    map.nearbyPlaces.mockResolvedValue([]);
    const { onConfirm } = openPicker();
    await screen.findByText("小路");
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ latitude: 30.12345, longitude: 120.98765, placeholder: "小路", city: "杭州" });
  });

  it("keeps a historical choice when the device fix arrives late", async () => {
    const fix = Promise.withResolvers<MapPoint>();
    map.locate.mockReturnValue(fix.promise);
    const { onConfirm } = openPicker();
    fireEvent.click(screen.getByText("历史地点"));
    fireEvent.click(screen.getByText("东京塔"));
    await act(async () => fix.resolve({ lat: 30, lng: 120 }));
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm).toHaveBeenCalledWith(tower);
  });

  it("allows an overseas search after permission denial without using a provider ID as the personal ID", async () => {
    map.locate.mockRejectedValue(new Error("未获定位授权"));
    map.nearbyPlaces.mockResolvedValue([]);
    map.searchPlaces.mockResolvedValue([{ name: "芝公园", city: "东京", country: "JP", lat: 35.65, lng: 139.74, placeId: "provider:1" }]);
    const { onConfirm } = openPicker();
    await screen.findByText("未获定位授权");
    fireEvent.click(screen.getByText("城市"));
    fireEvent.change(screen.getByLabelText("搜索城市"), { target: { value: "东京" } });
    fireEvent.click(screen.getByText("应用"));
    const input = screen.getByLabelText("搜索地点");
    input.focus();
    fireEvent.change(input, { target: { value: "芝公园" } });
    fireEvent.click(await screen.findByText("芝公园"));
    expect(input).toHaveValue("");
    expect(input).not.toHaveFocus();
    expect(screen.getByRole("button", { name: "地图选点" })).toHaveAttribute("data-center", "35.65,139.74");
    expect(screen.getByText("附近地点")).toBeVisible();
    expect(map.nearbyPlaces).toHaveBeenCalledWith(undefined, { lat: 35.65, lng: 139.74 }, "auto", expect.anything());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(map.searchPlaces).toHaveBeenCalledWith(undefined, "芝公园", "东京", "auto", expect.anything());
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({
      placeholder: "芝公园",
      country: "JP",
      placeId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
  });

  it("edits just a label and city without geolocating or replacing the place ID", () => {
    const { onConfirm } = openPicker(tower);
    expect(map.locate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("编辑地点信息"));
    fireEvent.change(screen.getByLabelText("地点名称"), { target: { value: "夜景" } });
    fireEvent.change(screen.getByLabelText("城市"), { target: { value: "东京都" } });
    fireEvent.click(screen.getByText("应用"));
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm).toHaveBeenCalledWith({ ...tower, placeholder: "夜景", city: "东京都" });
  });

  it("allows manual precise map points even when network services fail", async () => {
    map.locate.mockRejectedValue(new Error("无法定位"));
    map.nearbyPlaces.mockRejectedValue(new Error("附近查询失败"));
    map.reversePlace.mockRejectedValue(new Error("地址解析失败"));
    const { onConfirm } = openPicker();
    fireEvent.click(screen.getByText("地图选点"));
    await screen.findByText("附近查询失败");
    fireEvent.click(screen.getByText("确定"));
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ latitude: 0, longitude: 0 });
  });
});
