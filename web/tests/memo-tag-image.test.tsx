import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { Tag } from "@/components/MemoContent/Tag";
import EditorTags from "@/components/MemoEditor/components/EditorTags";
import { EditorProvider } from "@/components/MemoEditor/state";
import TagsSection from "@/components/MemoExplorer/TagsSection";
import MemoFilters from "@/components/MemoFilters";
import { MemoTagIcon } from "@/components/MemoTagIcon";
import { MemoFilterProvider } from "@/contexts/MemoFilterContext";

const id = "0123456789abcdef0123456789abcdef";
const api = vi.hoisted(() => ({ getTagImage: vi.fn(), tree: false }));
vi.mock("@/connect", () => ({ userServiceClient: api }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentUser: { name: "users/test" },
    userTagsSetting: { tags: { "trip/photos": { emoji: `image:${id}` } } },
  }),
}));
vi.mock("@/components/TagSettingsMenu", () => ({
  default: ({ children }: { children: React.ReactNode }) => children,
  TagSettingsDialog: () => null,
}));
vi.mock("@/components/MemoView/MemoViewContext", () => ({ useMemoViewContext: () => ({ memo: {} }) }));
vi.mock("@/hooks", () => ({ useLocalStorage: () => [api.tree, vi.fn()] }));
vi.mock("@/hooks/useUserQueries", () => ({ useTagCounts: () => ({ data: {} }) }));
vi.mock("@/hooks/useNavigateTo", () => ({ default: () => vi.fn() }));
vi.mock("@/router", () => ({ Routes: { HOME: "/" } }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));

it("keeps short legacy text that resembles a PNG data URL as text", () => {
  const value = "data:image/png;base64,abc";
  render(<MemoTagIcon value={value} />);
  expect(screen.getByText(value)).toBeVisible();
});

it.each([false, true])("shares a saved image across sidebar, note, editor and filter (tree=%s)", async (tree) => {
  api.tree = tree;
  api.getTagImage.mockClear().mockResolvedValue({ content: Uint8Array.of(1, 2, 3) });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MemoFilterProvider>
          <TagsSection tagCount={{ "trip/photos": 1 }} />
          <Tag data-tag="trip/photos">trip/photos</Tag>
          <EditorProvider>
            <EditorTags editing={false} />
          </EditorProvider>
          <MemoFilters />
        </MemoFilterProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const sidebar = await screen.findByRole("button", { name: tree ? "photos" : "trip/photos" });
  const hasIcon = (el: Element) =>
    expect(el.querySelector('[aria-hidden="true"][style]')).toHaveStyle({ backgroundImage: 'url("data:image/png;base64,AQID")' });
  await waitFor(() => hasIcon(sidebar));
  fireEvent.click(screen.getByText("＋ 添加标签"));
  hasIcon(await screen.findByRole("option", { name: "trip/photos" }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "搜索或新建标签" }), { key: "Escape" });
  fireEvent.click(sidebar);
  await screen.findByRole("button", { name: "移除标签 trip/photos" });
  const chips = container.querySelectorAll('[data-tag="trip/photos"]');
  expect(chips).toHaveLength(3);
  for (const chip of chips) hasIcon(chip);
  expect(api.getTagImage).toHaveBeenCalledExactlyOnceWith({ id }, expect.anything());
  expect(container).not.toHaveTextContent(id);
  expect(container.querySelector("img")).toBeNull();
});
