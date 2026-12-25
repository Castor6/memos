import { create } from "@bufbuild/protobuf";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import TagActionDialog from "@/components/TagActionDialog";
import { UserSetting_TagsSettingSchema } from "@/types/proto/api/v1/user_service_pb";

const image = "image:0123456789abcdef0123456789abcdef";
const crop = "data:image/png;base64,iVBORw0KGgo=";
const mocks = vi.hoisted(() => ({ update: vi.fn(), refetch: vi.fn(), invalidate: vi.fn(), error: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock("@/hooks/useMemoQueries", () => ({ memoKeys: { all: ["memos"] } }));
vi.mock("@/lib/rename-tag", () => ({ renamedTag: vi.fn(), renameTagInMemos: vi.fn() }));
vi.mock("@/lib/error", () => ({ handleError: mocks.error }));
vi.mock("@/hooks/useUserQueries", () => ({
  useTagCounts: () => ({ data: {} }),
  userKeys: { all: ["users"] },
  useUpdateUserSetting: () => ({ mutateAsync: mocks.update }),
}));
vi.mock("@/contexts/MemoFilterContext", () => ({ useMemoFilterContext: () => ({ filters: [], setFilters: vi.fn() }) }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentUser: { name: "users/1" },
    refetchSettings: mocks.refetch,
    userTagsSetting: create(UserSetting_TagsSettingSchema, {
      tags: { "work/.*": { emoji: "📁", blurContent: true }, other: { emoji: "⭐" }, photo: { emoji: image, imageGrid: true } },
    }),
  }),
}));
vi.mock("@/components/TagImage", () => ({
  TagImage: ({ value }: { value: string }) => <span data-testid="picture" data-icon={value} />,
  TagImageInput: ({ onChange }: { onChange: (value: string) => void }) => (
    <button type="button" onClick={() => onChange(crop)}>
      确认裁剪
    </button>
  ),
}));
vi.mock("@/components/TagEmojiPicker", () => ({
  default: ({ onSelect, disabled }: { onSelect: (emoji: string) => void; disabled: boolean }) => (
    <button type="button" disabled={disabled} onClick={() => onSelect("📚")}>
      选择图标 📚
    </button>
  ),
}));
beforeEach(() => vi.clearAllMocks());
it("offers common icons and preserves inherited metadata and unrelated rules", async () => {
  const close = vi.fn();
  render(<TagActionDialog tag="work/a" action="icon" onClose={close} />);
  fireEvent.click(await screen.findByRole("button", { name: "选择图标 📚" }));
  fireEvent.click(screen.getByRole("button", { name: "保存", exact: true }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  const tags = mocks.update.mock.calls[0][0].setting.value.value.tags;
  expect(tags["work/a"]).toMatchObject({ emoji: "📚", blurContent: true });
  expect(tags.other.emoji).toBe("⭐");
});
it("keeps the selection on save failure", async () => {
  mocks.update.mockRejectedValueOnce(new Error("offline"));
  const close = vi.fn();
  render(<TagActionDialog tag="work/a" action="icon" onClose={close} />);
  fireEvent.click(await screen.findByRole("button", { name: "选择图标 📚" }));
  fireEvent.click(screen.getByRole("button", { name: "保存", exact: true }));
  await waitFor(() => expect(mocks.error).toHaveBeenCalled());
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText("自定义图标")).toHaveValue("📚");
});

it("restores the default icon without removing other metadata", async () => {
  render(<TagActionDialog tag="work/a" action="icon" onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
  fireEvent.click(screen.getByRole("button", { name: "保存", exact: true }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalled());
  expect(mocks.update.mock.calls[0][0].setting.value.value.tags["work/a"]).toMatchObject({ emoji: "", blurContent: true });
});

it("previews a confirmed crop and keeps it across tabs and failed saves", async () => {
  mocks.update.mockRejectedValueOnce(new Error("offline"));
  const close = vi.fn();
  render(<TagActionDialog tag="work/a" action="icon" onClose={close} />);
  fireEvent.click(screen.getByRole("tab", { name: "图片" }));
  expect(screen.getByText("📁")).toBeVisible();
  const picker = screen.getByRole("button", { name: "确认裁剪" });
  fireEvent.click(picker);
  expect(mocks.update).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Emoji" }));
  expect(screen.getByLabelText("自定义图标")).toHaveValue("");
  expect(picker).not.toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "图片" }));
  expect(screen.getByRole("button", { name: "确认裁剪" })).toBe(picker);
  expect(screen.getByTestId("picture")).toHaveAttribute("data-icon", crop);
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(mocks.error).toHaveBeenCalled());
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByTestId("picture")).toHaveAttribute("data-icon", crop);
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const tags = mocks.update.mock.calls[1][0].setting.value.value.tags;
  expect(tags["work/a"]).toMatchObject({ emoji: crop, blurContent: true });
  expect(tags["work/.*"].emoji).toBe("📁");
  expect(tags.photo.emoji).toBe(image);
});

it("opens a stored image without exposing its reference and cancels replacement without saving", () => {
  const close = vi.fn();
  render(<TagActionDialog tag="photo" action="icon" onClose={close} />);
  expect(screen.getByRole("tab", { name: "图片", selected: true })).toBeVisible();
  expect(screen.getByTestId("picture")).toHaveAttribute("data-icon", image);
  expect(screen.queryByText(image)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "确认裁剪" }));
  fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(close).toHaveBeenCalledOnce();
  expect(mocks.update).not.toHaveBeenCalled();
});

it.each([
  ["browse", image],
  ["replace", "📚"],
  ["reset", ""],
])("preserves image-grid metadata after %s", async (action, expected) => {
  render(<TagActionDialog tag="photo" action="icon" onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole("tab", { name: "Emoji" }));
  expect(screen.getByLabelText("自定义图标")).toHaveValue("");
  if (action === "replace") fireEvent.click(await screen.findByRole("button", { name: "选择图标 📚" }));
  if (action === "reset") fireEvent.click(screen.getByRole("button", { name: "恢复默认" }));
  fireEvent.click(screen.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(mocks.update).toHaveBeenCalledOnce());
  expect(mocks.update.mock.calls[0][0].setting.value.value.tags.photo).toMatchObject({ emoji: expected, imageGrid: true });
});
