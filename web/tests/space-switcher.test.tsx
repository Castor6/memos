import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { version } from "uuid";
import { expect, it, vi } from "vitest";
import SpaceSwitcher from "@/components/SpaceSwitcher";

const mocks = vi.hoisted(() => ({
  active: vi.fn(() => ""),
  spaces: vi.fn((): Record<string, string> => ({ work: "工作" })),
  latest: vi.fn<() => Promise<Record<string, string>>>(),
  refetchSettings: vi.fn(),
  save: vi.fn(),
  switchSpace: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentUser: { name: "users/test" },
    isInitialized: true,
    userGeneralSetting: { spaces: mocks.spaces() },
    refetchSettings: mocks.refetchSettings,
  }),
}));
vi.mock("@/hooks/useUserQueries", () => ({
  fetchUserSpaces: () => mocks.latest() ?? Promise.resolve(mocks.spaces()),
  useUpdateUserGeneralSetting: () => ({ mutateAsync: mocks.save }),
}));
vi.mock("@/lib/personal-space", () => ({ getActiveSpace: mocks.active, switchSpace: mocks.switchSpace }));
vi.mock("react-hot-toast", () => ({ toast: { error: mocks.error } }));

function openMenu(title = "个人") {
  const view = render(<SpaceSwitcher />);
  fireEvent.click(screen.getByRole("button", { name: `切换空间，当前为${title}` }));
  return view;
}

async function openCreation() {
  openMenu();
  fireEvent.click(await screen.findByRole("button", { name: "新建空间" }));
  const input = await screen.findByRole("textbox", { name: "空间名称" });
  const submit = screen.getByRole("button", { name: "创建" });
  return { input, submit };
}

async function startRename() {
  fireEvent.click(await screen.findByRole("menuitem", { name: "重命名" }));
  const input = await screen.findByRole("textbox", { name: "空间名称" });
  await waitFor(() => expect(input).toHaveFocus());
  return { input, submit: screen.getByRole("button", { name: "保存" }) };
}

it.each([
  ["", "个人", "工作", "work"],
  ["work", "工作", "个人", ""],
])("marks the active space %s and switches by ID without editing the list", async (id, current, next, target) => {
  mocks.active.mockReturnValue(id);
  openMenu(current);
  expect(await screen.findByRole("button", { name: current, pressed: true })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: next, pressed: false }));
  expect(mocks.switchSpace).toHaveBeenCalledExactlyOnceWith(target);
  expect(mocks.save).not.toHaveBeenCalled();
});

it("closes the menu without navigating when the active space is selected", async () => {
  openMenu();
  fireEvent.click(await screen.findByRole("button", { name: "个人", pressed: true }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "新建空间" })).toBeNull());
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("keeps the default first, then legacy IDs and new spaces in creation order even after a shuffled rename response", async () => {
  const first = "019b1080-3470-7549-b23e-09277ed06f66";
  const second = "019b1080-3471-7021-bc80-6691a365efb1";
  const legacy = "a15170a3-58c1-4fc5-9e40-31afced0277e";
  mocks.spaces.mockReturnValue({ [second]: "A", [legacy]: "旧空间", [first]: "Z", "42": "导入" });
  const { rerender } = openMenu();
  const list = () =>
    screen
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-pressed"))
      .map((button) => button.textContent);
  await screen.findByRole("button", { name: "新建空间" });
  expect(list()).toEqual(["个人", "导入", "旧空间", "Z", "A"]);
  mocks.spaces.mockReturnValue({ [first]: "改名", [second]: "A", "": "日常", "42": "导入", [legacy]: "旧空间" });
  rerender(<SpaceSwitcher />);
  expect(list()).toEqual(["日常", "导入", "旧空间", "改名", "A"]);
});

it.each(["取消", "Escape"])("discards the inline draft on %s while keeping the space list open", async (action) => {
  const { input, submit } = await openCreation();
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.getByRole("button", { name: "工作" })).toBeVisible();
  fireEvent.change(input, { target: { value: "   " } });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "旅行" } });
  if (action === "Escape") fireEvent.keyDown(input, { key: "Escape" });
  else fireEvent.click(screen.getByRole("button", { name: "取消" }));
  const add = await screen.findByRole("button", { name: "新建空间" });
  await waitFor(() => expect(add).toHaveFocus());
  fireEvent.click(add);
  expect(screen.getByRole("textbox", { name: "空间名称" })).toHaveValue("");
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("keeps the inline draft while the IME handles Enter and Escape", async () => {
  const { input } = await openCreation();
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "旅行" } });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  fireEvent.keyDown(input, { key: "Escape", isComposing: true });
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: "Escape", keyCode: 229 });
  expect(screen.getByRole("textbox", { name: "空间名称" })).toHaveValue("旅行");
  expect(mocks.save).not.toHaveBeenCalled();
});

it("closes the whole popover on an outside click without creating a space", async () => {
  const { input } = await openCreation();
  fireEvent.change(input, { target: { value: "旅行" } });
  fireEvent.mouseDown(document.body);
  fireEvent.mouseUp(document.body);
  fireEvent.click(document.body);
  await waitFor(() => expect(screen.queryByRole("button", { name: "工作" })).toBeNull());
  expect(input).not.toBeInTheDocument();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("preserves existing spaces and switches to the newly saved ID", async () => {
  const { input, submit } = await openCreation();
  fireEvent.change(input, { target: { value: "  个人  " } });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "  旅行  " } });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.switchSpace).toHaveBeenCalledOnce());
  const [id] = mocks.switchSpace.mock.calls[0];
  expect(version(id)).toBe(7);
  expect(mocks.save).toHaveBeenCalledWith({ generalSetting: { spaces: { work: "工作", [id]: "旅行" } }, updateMask: ["spaces"] });
});

it("renames the default space via its actions without changing its empty ID or switching", async () => {
  openMenu();
  fireEvent.click(await screen.findByRole("button", { name: "空间 个人 的更多操作" }));
  const { input, submit } = await startRename();
  expect(input).toHaveValue("个人");
  expect(input).toHaveProperty("selectionStart", 2);
  expect(input).toHaveProperty("selectionEnd", 2);
  expect(submit).toBeDisabled();
  for (const value of ["   ", " 工作 ", " 个人 "]) {
    fireEvent.change(input, { target: { value } });
    expect(submit).toBeDisabled();
  }
  fireEvent.change(input, { target: { value: " 生活 " } });
  fireEvent.click(submit);
  expect(await screen.findByRole("button", { name: "新建空间" })).toBeVisible();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith({ generalSetting: { spaces: { "": "生活", work: "工作" } }, updateMask: ["spaces"] });
  expect(mocks.refetchSettings).toHaveBeenCalledOnce();
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("anchors the action menu at the right-click position and dismisses it separately from the list", async () => {
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1024);
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(768);
  openMenu();
  const row = await screen.findByRole("button", { name: "工作" });
  expect(fireEvent.contextMenu(row, { clientX: 180, clientY: 120 })).toBe(false);
  const menu = await screen.findByRole("menu");
  await waitFor(() => expect(menu).not.toHaveAttribute("data-starting-style"));
  const initialPosition = menu.parentElement?.style.transform;
  fireEvent.keyDown(menu, { key: "Escape" });
  await waitFor(() => expect(menu).not.toBeInTheDocument());
  expect(row).toBeVisible();
  fireEvent.contextMenu(row, { clientX: 260, clientY: 160 });
  const reopened = await screen.findByRole("menu");
  await waitFor(() => expect(reopened).not.toHaveAttribute("data-starting-style"));
  expect(reopened.parentElement?.style.transform).not.toBe(initialPosition);
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("retries renaming an inactive space without losing the custom default name", async () => {
  mocks.spaces.mockReturnValue({ "": "生活", work: "工作" });
  mocks.save.mockRejectedValueOnce(new Error("offline"));
  openMenu("生活");
  const row = await screen.findByRole("button", { name: "工作", pressed: false });
  fireEvent.contextMenu(row, { clientX: 180, clientY: 120 });
  const { input, submit } = await startRename();
  expect(input).toHaveValue("工作");
  fireEvent.change(input, { target: { value: "生活" } });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "项目" } });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
  expect(input).toHaveValue("项目");
  fireEvent.click(submit);
  expect(await screen.findByRole("button", { name: "新建空间" })).toBeVisible();
  expect(mocks.save).toHaveBeenLastCalledWith({ generalSetting: { spaces: { "": "生活", work: "项目" } }, updateMask: ["spaces"] });
  expect(screen.getByRole("button", { name: "生活", pressed: true })).toBeVisible();
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it.each(["Escape", "取消"])("cancels a rename on %s and restores focus to the original action button", async (action) => {
  openMenu();
  const actions = await screen.findByRole("button", { name: "空间 工作 的更多操作" });
  fireEvent.click(actions);
  const { input } = await startRename();
  fireEvent.change(input, { target: { value: "项目" } });
  if (action === "Escape") fireEvent.keyDown(input, { key: "Escape" });
  else fireEvent.click(screen.getByRole("button", { name: "取消" }));
  await waitFor(() => expect(actions).toHaveFocus());
  fireEvent.click(await screen.findByRole("button", { name: "新建空间" }));
  expect(screen.getByRole("textbox", { name: "空间名称" })).toHaveValue("");
  expect(screen.getByRole("button", { name: "工作" })).toBeVisible();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("preserves other tabs' changes and closes the editor if refreshing after a successful save fails", async () => {
  openMenu();
  fireEvent.click(await screen.findByRole("button", { name: "空间 工作 的更多操作" }));
  const { input, submit } = await startRename();
  mocks.latest.mockResolvedValueOnce({ "": "日常", work: "工作", travel: "旅行" });
  mocks.refetchSettings.mockRejectedValueOnce(new Error("offline"));
  fireEvent.change(input, { target: { value: "项目" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("button", { name: "新建空间" })).toBeVisible();
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith({
    generalSetting: { spaces: { "": "日常", work: "项目", travel: "旅行" } },
    updateMask: ["spaces"],
  });
  expect(mocks.error).toHaveBeenCalledExactlyOnceWith("名称已保存，请刷新页面查看");
  expect(mocks.switchSpace).not.toHaveBeenCalled();
});

it("keeps the draft when a name was taken after the space menu opened", async () => {
  const { input, submit } = await openCreation();
  mocks.latest.mockResolvedValueOnce({ work: "工作", travel: "旅行" });
  fireEvent.change(input, { target: { value: "旅行" } });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("空间名称已存在"));
  expect(mocks.save).not.toHaveBeenCalled();
  expect(input).toHaveValue("旅行");
});

it("keeps the entered name available for retry when saving fails", async () => {
  mocks.save.mockRejectedValueOnce(new Error("offline"));
  const { input, submit } = await openCreation();
  fireEvent.change(input, { target: { value: "旅行" } });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.error).toHaveBeenCalledOnce());
  expect(mocks.switchSpace).not.toHaveBeenCalled();
  expect(input).toHaveValue("旅行");
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.switchSpace).toHaveBeenCalledOnce());
});
