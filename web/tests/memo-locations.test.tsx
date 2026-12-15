import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EditorMetadata } from "@/components/MemoEditor/components/EditorMetadata";
import { cacheService } from "@/components/MemoEditor/services/cacheService";
import { memoService } from "@/components/MemoEditor/services/memoService";
import { createInitialState, EditorProvider } from "@/components/MemoEditor/state";
import { LocationDialog } from "@/components/MemoMetadata/Location/LocationDialog";
import type { MapPoint } from "@/components/map/types";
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
  PlaceMap: ({ onChange }: { onChange: (p: MapPoint) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 0, lng: 0 })}>
      地图选点
    </button>
  ),
}));
vi.mock("@/hooks/useFootprints", () => ({ useFootprints: () => ({ places: [{ key: tower.placeId, location: tower, memos: [] }] }) }));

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

describe("memo locations", () => {
  beforeEach(() => {
    clients.getMemo.mockResolvedValue(memo);
    clients.updateMemo.mockImplementation(async ({ memo }) => memo);
    clients.createMemo.mockImplementation(async ({ memo }) => memo);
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
    map.searchPlaces.mockResolvedValue([{ name: "芝公园", city: "东京", country: "JP", lat: 35.65, lng: 139.74, placeId: "provider:1" }]);
    const { onConfirm } = openPicker();
    await screen.findByText("未获定位授权");
    fireEvent.click(screen.getByText("城市"));
    fireEvent.change(screen.getByLabelText("搜索城市"), { target: { value: "东京" } });
    fireEvent.click(screen.getByText("应用"));
    fireEvent.change(screen.getByLabelText("搜索地点"), { target: { value: "芝公园" } });
    fireEvent.click(await screen.findByText("芝公园"));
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
