import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PlaceTagDialog } from "@/components/Footprints/PlaceTagDialog";
import { placeAnchor } from "@/lib/footprints";
import { LocationSchema } from "@/types/proto/api/v1/memo_service_pb";
import { UserSettingSchema } from "@/types/proto/api/v1/user_service_pb";

const api = vi.hoisted(() => ({ getUserSetting: vi.fn(), updateUserSetting: vi.fn() }));
vi.mock("@/connect", () => ({ userServiceClient: api }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ currentUser: { name: "users/me" } }) }));
vi.mock("@/lib/personal-space", () => ({ getActiveSpace: () => "work" }));
vi.mock("@/components/TagEmojiPicker", () => ({
  default: ({ onSelect }: { onSelect: (value: string) => void }) => (
    <button type="button" onClick={() => onSelect("🌳")}>
      选择树木
    </button>
  ),
}));

const location = create(LocationSchema, { placeholder: "湖边餐厅", latitude: 30.25, longitude: 120.14, placeId: "poi:restaurant" });
const legacy = create(LocationSchema, { placeholder: "旧地点", latitude: 30.25, longitude: 120.14 });
const food = { id: "food", name: "美食", icon: "utensils", color: "#EA7624" };
const scenery = { id: "scenery", name: "风景", icon: "mountain", color: "#15966E" };
const coffee = { id: "coffee", name: "Cafe", icon: "coffee", color: "#8857CD" };
const name = "users/me/settings/PLACE_TAGS";

function setting(tags = [food, scenery, coffee]) {
  const places = [
    { placeKey: placeAnchor(location), tagIds: [food.id] },
    { placeKey: placeAnchor(legacy), tagIds: [scenery.id] },
  ];
  return create(UserSettingSchema, { name, value: { case: "placeTagsSetting", value: { tags, places } } });
}

beforeEach(() => {
  localStorage.clear();
  api.getUserSetting.mockReset().mockResolvedValue(setting());
  api.updateUserSetting.mockReset().mockResolvedValue(setting());
});

function open(place = location) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <PlaceTagDialog location={place} onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const tab = (name: string) => fireEvent.click(screen.getByRole("tab", { name }));
const changeName = (value: string) => fireEvent.change(screen.getByRole("textbox", { name: "标签名称" }), { target: { value } });

it("edits a default tag in place and refreshes the cache using the server response without rewriting assignments", async () => {
  const renamed = { ...food, name: "午餐", icon: "camera", color: "#3578D6" };
  api.updateUserSetting.mockResolvedValueOnce(setting([renamed, scenery, { ...coffee, name: "另一端更新的标签" }]));
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 美食" }));
  expect(api.getUserSetting).toHaveBeenCalledWith({ name }, expect.objectContaining({ signal: expect.anything() }));
  changeName("  午餐  ");
  const search = screen.getByRole("searchbox", { name: "搜索图标" });
  fireEvent.change(search, { target: { value: "不存在的图标" } });
  expect(screen.getByText("没有找到匹配的图标")).toBeVisible();
  fireEvent.change(search, { target: { value: "摄影" } });
  click("相机");
  click("颜色 #3578D6");
  click("应用");
  expect(button("设为主标签 午餐")).toHaveAttribute("aria-pressed", "true");
  expect(api.updateUserSetting).not.toHaveBeenCalled();
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting).toHaveBeenCalledExactlyOnceWith({
    setting: { name, value: { case: "placeTagsSetting", value: { tags: [expect.objectContaining(renamed)], places: [] } } },
    updateMask: { paths: ["tags"] },
  });
  expect(await screen.findByRole("button", { name: "另一端更新的标签" })).toBeVisible();
  click("编辑标签 午餐");
  expect(button("最近使用 相机")).toHaveAttribute("aria-pressed", "true");
});

it("switches icon types without losing input and saves a single character or a compound emoji", async () => {
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 美食" }));
  tab("单字");
  const character = screen.getByLabelText("输入一个汉字、字母或数字");
  expect(button("应用")).toBeDisabled();
  fireEvent.change(character, { target: { value: "茶馆" } });
  expect(screen.getByRole("alert")).toBeVisible();
  expect(button("应用")).toBeDisabled();
  fireEvent.change(character, { target: { value: "茶" } });
  tab("图标库");
  expect(button("餐具")).toHaveAttribute("aria-pressed", "true");
  tab("单字");
  expect(screen.getByLabelText("输入一个汉字、字母或数字")).toHaveValue("茶");
  click("应用");
  expect(button("美食")).toHaveTextContent("茶");
  click("编辑标签 风景");
  tab("Emoji");
  fireEvent.click(await screen.findByRole("button", { name: "选择树木" }));
  const emoji = screen.getByLabelText("输入或粘贴一个 Emoji");
  expect(emoji).toHaveValue("🌳");
  fireEvent.change(emoji, { target: { value: "🍜🍜" } });
  expect(button("应用")).toBeDisabled();
  fireEvent.change(emoji, { target: { value: "👩🏽‍💻" } });
  click("应用");
  expect(button("风景")).toHaveTextContent("👩🏽‍💻");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value.tags).toMatchObject([
    { id: food.id, icon: "char:茶" },
    { id: scenery.id, icon: "emoji:👩🏽‍💻" },
  ]);
});

it("rejects invalid names and retries a new primary tag with its original ID and chosen color", async () => {
  api.updateUserSetting.mockRejectedValueOnce(new Error("offline"));
  const onClose = open();
  await screen.findByRole("button", { name: "美食" });
  click("新建标签");
  expect(button("应用")).toBeDisabled();
  changeName(" cAfE ");
  expect(screen.getByRole("alert")).toHaveTextContent("标签名称已存在");
  expect(button("应用")).toBeDisabled();
  changeName("山".repeat(25));
  expect(screen.getByRole("alert")).toHaveTextContent("名称最多 24 个字");
  expect(button("应用")).toBeDisabled();
  changeName(" 湖畔 ");
  click("波浪");
  fireEvent.change(screen.getByLabelText("自定义颜色"), { target: { value: "#abc123" } });
  click("应用");
  expect(button("湖畔")).toHaveAttribute("aria-pressed", "true");
  click("设为主标签 湖畔");
  click("保存");
  expect(await screen.findByRole("alert")).toHaveTextContent("标签保存失败");
  expect(onClose).not.toHaveBeenCalled();
  expect(button("设为主标签 湖畔")).toHaveAttribute("aria-pressed", "true");
  expect(button("设为主标签 美食")).toHaveAttribute("aria-pressed", "false");
  const first = api.updateUserSetting.mock.calls[0][0];
  const id = first.setting.value.value.tags[0].id;
  expect(id).toBeTruthy();
  expect(first).toEqual({
    setting: {
      name,
      value: {
        case: "placeTagsSetting",
        value: {
          tags: [{ id, name: "湖畔", icon: "waves", color: "#abc123" }],
          places: [{ placeKey: placeAnchor(location), tagIds: [id, food.id] }],
        },
      },
    },
    updateMask: { paths: ["tags", "places"] },
  });
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting).toHaveBeenNthCalledWith(2, first);
});

it("retrieves legacy assignments by anchor and clears only that place after removing the last tag", async () => {
  api.getUserSetting.mockRejectedValueOnce(new Error("offline"));
  const onClose = open(legacy);
  fireEvent.click(await screen.findByRole("button", { name: "标签加载失败，重试" }));
  expect(await screen.findByRole("button", { name: "风景", pressed: true })).toBeVisible();
  expect(button("美食")).toHaveAttribute("aria-pressed", "false");
  click("风景");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting).toHaveBeenCalledExactlyOnceWith({
    setting: { name, value: { case: "placeTagsSetting", value: { tags: [], places: [{ placeKey: placeAnchor(legacy), tagIds: [] }] } } },
    updateMask: { paths: ["places"] },
  });
});

it("discards form edits on return and closes without saving staged changes on cancel", async () => {
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 风景" }));
  changeName("湖光山色");
  click("返回");
  expect(button("保存")).toBeDisabled();
  click("风景");
  click("设为主标签 风景");
  click("风景");
  expect(button("设为主标签 美食")).toHaveAttribute("aria-pressed", "true");
  click("美食");
  click("取消");
  expect(onClose).toHaveBeenCalledOnce();
  expect(api.updateUserSetting).not.toHaveBeenCalled();
});

it("omits reverted edits and selections from the final patch", async () => {
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "设为主标签 美食" }));
  expect(button("保存")).toBeDisabled();
  click("风景");
  click("风景");
  expect(button("保存")).toBeDisabled();
  click("编辑标签 美食");
  changeName("早餐");
  click("应用");
  expect(button("保存")).toBeEnabled();
  click("编辑标签 早餐");
  changeName(food.name);
  click("应用");
  expect(button("保存")).toBeDisabled();
  click("风景");
  click("设为主标签 风景");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting).toHaveBeenCalledExactlyOnceWith({
    setting: {
      name,
      value: {
        case: "placeTagsSetting",
        value: { tags: [], places: [{ placeKey: placeAnchor(location), tagIds: [scenery.id, food.id] }] },
      },
    },
    updateMask: { paths: ["places"] },
  });
});
