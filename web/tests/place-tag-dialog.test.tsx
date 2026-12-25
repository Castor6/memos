import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { PlaceTagDialog } from "@/components/Footprints/PlaceTagDialog";
import { placeAnchor } from "@/lib/footprints";
import { LocationSchema } from "@/types/proto/api/v1/memo_service_pb";
import { UserSettingSchema } from "@/types/proto/api/v1/user_service_pb";

const api = vi.hoisted(() => ({ getUserSetting: vi.fn(), updateUserSetting: vi.fn(), getTagImage: vi.fn() }));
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

const crop = "data:image/png;base64,iVBORw0KGgo=";
vi.mock("@/components/TagImagePicker", () => ({
  TagImagePicker: ({ image, onChange }: { image?: string; onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange(crop)}>
      {image ? "更换图片" : "确认裁剪"}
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
  api.getTagImage.mockReset().mockResolvedValue({ content: new Uint8Array([1, 2, 3]) });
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
const selectedIcons = () => within(screen.getByRole("group", { name: "图标" })).queryAllByRole("button", { pressed: true });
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

it("keeps a saved emoji in the preview and patch when browsing the library and renaming the tag", async () => {
  const tree = { ...scenery, icon: "emoji:🌳" };
  api.getUserSetting.mockResolvedValueOnce(setting([food, tree, coffee]));
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 风景" }));
  expect(screen.getByRole("tab", { name: "Emoji", selected: true })).toBeVisible();
  tab("图标库");
  expect(button("图钉")).toHaveAttribute("aria-pressed", "false");
  expect(selectedIcons()).toHaveLength(0);
  expect(screen.getByText("🌳")).toBeVisible();
  changeName("林间");
  click("应用");
  expect(button("林间")).toHaveTextContent("🌳");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value.tags).toMatchObject([{ ...tree, name: "林间" }]);
});

it("retains a library selection while browsing emoji and discards a replacement on return", async () => {
  open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 美食" }));
  tab("Emoji");
  expect(button("应用")).toBeEnabled();
  click("应用");
  expect(button("保存")).toBeDisabled();
  click("编辑标签 美食");
  tab("Emoji");
  fireEvent.click(await screen.findByRole("button", { name: "选择树木" }));
  tab("图标库");
  expect(selectedIcons()).toHaveLength(0);
  expect(screen.getByText("🌳")).toBeVisible();
  click("返回");
  click("编辑标签 美食");
  expect(button("餐具")).toHaveAttribute("aria-pressed", "true");
  expect(api.updateUserSetting).not.toHaveBeenCalled();
});

it("keeps a retired character tag's identity and requires an explicit replacement when editing", async () => {
  api.getUserSetting.mockResolvedValueOnce(setting([{ ...food, icon: "char:食" }, scenery, coffee]));
  const onClose = open();
  const row = await screen.findByRole("button", { name: "美食" });
  expect(row.querySelector("svg.lucide-map-pin")).not.toBeNull();
  expect(button("设为主标签 美食")).toHaveAttribute("aria-pressed", "true");
  click("编辑标签 美食");
  expect(selectedIcons()).toHaveLength(0);
  expect(button("应用")).toBeDisabled();
  click("餐具");
  click("应用");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value).toMatchObject({ tags: [food], places: [] });
});

it("only replaces the current icon on explicit selection or valid emoji input", async () => {
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 风景" }));
  tab("Emoji");
  fireEvent.click(await screen.findByRole("button", { name: "选择树木" }));
  tab("图标库");
  click("图钉");
  expect(button("图钉")).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("🌳")).toBeNull();
  tab("Emoji");
  const emoji = screen.getByLabelText("输入或粘贴一个 Emoji");
  fireEvent.change(emoji, { target: { value: "🍜🍜" } });
  expect(button("应用")).toBeDisabled();
  tab("图标库");
  expect(button("图钉")).toHaveAttribute("aria-pressed", "true");
  expect(button("应用")).toBeEnabled();
  tab("Emoji");
  fireEvent.change(screen.getByLabelText("输入或粘贴一个 Emoji"), { target: { value: "👩🏽‍💻" } });
  tab("图标库");
  expect(selectedIcons()).toHaveLength(0);
  tab("Emoji");
  expect(screen.getByLabelText("输入或粘贴一个 Emoji")).toHaveValue("👩🏽‍💻");
  click("应用");
  expect(button("风景")).toHaveTextContent("👩🏽‍💻");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value.tags).toMatchObject([{ id: scenery.id, icon: "emoji:👩🏽‍💻" }]);
});

it("rejects invalid names and retries a new primary tag with its original ID and chosen color", async () => {
  api.updateUserSetting.mockRejectedValueOnce(new Error("offline"));
  const onClose = open();
  await screen.findByRole("button", { name: "美食" });
  click("新建标签");
  expect(screen.getAllByRole("tab")).toHaveLength(3);
  expect(button("应用")).toBeDisabled();
  changeName(" cAfE ");
  expect(screen.getByRole("alert")).toHaveTextContent("标签名称已存在");
  expect(button("应用")).toBeDisabled();
  changeName("山".repeat(25));
  expect(screen.getByRole("alert")).toHaveTextContent("名称最多 24 个字");
  expect(button("应用")).toBeDisabled();
  changeName(" 湖畔 ");
  expect(selectedIcons()).toHaveLength(0);
  expect(button("应用")).toBeDisabled();
  tab("Emoji");
  tab("图标库");
  expect(button("应用")).toBeDisabled();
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

it("stages a crop independent of color and persists it only on the outer save", async () => {
  const onClose = open();
  fireEvent.click(await screen.findByRole("button", { name: "编辑标签 风景" }));
  tab("图片");
  fireEvent.click(await screen.findByRole("button", { name: "确认裁剪" }));
  const picker = button("更换图片");
  click("颜色 #3578D6");
  tab("图标库");
  expect(picker).not.toBeVisible();
  expect(selectedIcons()).toHaveLength(0);
  tab("图片");
  expect(button("更换图片")).toBe(picker);
  click("应用");
  expect(api.updateUserSetting).not.toHaveBeenCalled();
  const icon = button("风景").querySelector<HTMLElement>("[aria-hidden=true]")!;
  expect(icon.style.backgroundImage).toContain(crop);
  expect(icon.style.backgroundColor).toBe("");
  expect(icon.style.width).toBe("32px");
  expect(icon.parentElement).toBe(button("风景"));
  expect(api.getTagImage).not.toHaveBeenCalled();
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value.tags).toMatchObject([{ ...scenery, color: "#3578D6", icon: crop }]);
});

it("loads a saved image once and keeps its private reference when changing only the color", async () => {
  const id = "ab".repeat(16);
  const tag = { ...scenery, icon: `image:${id}` };
  api.getUserSetting.mockResolvedValueOnce(setting([food, tag, coffee]));
  const onClose = open();
  const row = await screen.findByRole("button", { name: "风景" });
  await waitFor(() =>
    expect(row.querySelector<HTMLElement>("[aria-hidden=true]")!.style.backgroundImage).toContain("data:image/png;base64,AQID"),
  );
  click("编辑标签 风景");
  expect(screen.getByRole("tab", { name: "图片", selected: true })).toBeVisible();
  expect(await screen.findByRole("button", { name: "更换图片" })).toBeVisible();
  tab("Emoji");
  click("颜色 #3578D6");
  click("应用");
  click("保存");
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(api.getTagImage).toHaveBeenCalledExactlyOnceWith({ id }, expect.objectContaining({ headers: { "X-Memos-Space": "work" } }));
  expect(api.updateUserSetting.mock.calls[0][0].setting.value.value.tags).toMatchObject([{ ...tag, color: "#3578D6" }]);
});
