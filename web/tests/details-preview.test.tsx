import { fireEvent, render, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ClampedSection from "@/components/ClampedSection";
import { MemoMarkdownRenderer } from "@/components/MemoContent/MemoMarkdownRenderer";
import { visibleCharacterCount } from "@/utils/remark-plugins/remark-preview";

vi.mock("@/utils/i18n", () => ({
  findNearestMatchedLanguage: () => "en",
  useTranslate: () => (key: string) => (key === "memo.show-more" ? "展开" : "收起"),
}));
vi.mock("@/components/MemoView/MemoViewContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/MemoView/MemoViewContext")>();
  return {
    ...actual,
    useMemoViewContext: () => ({ memo: undefined }) as ReturnType<typeof actual.useMemoViewContext>,
    useMemoViewDerived: () => ({ readonly: true }) as ReturnType<typeof actual.useMemoViewDerived>,
  };
});
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutate: vi.fn() }) }));

const content = "Intro\n\n<details><summary>Title</summary>\n\n**Body**\n\n</details>\n\nTail";

describe("folded Markdown preview", () => {
  it("reveals the full card when a section opens and keeps it open across the preview rerender", async () => {
    const { container } = render(
      <ClampedSection enabled characterLimit={10} textLength={100}>
        {(collapsed) => <MemoMarkdownRenderer content={content} maxCharacters={collapsed ? 10 : 0} resolvedMentionUsernames={new Set()} />}
      </ClampedSection>,
    );
    const details = container.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(container.querySelector(".overflow-hidden")).not.toBeNull();
    details.open = true;
    fireEvent(details, new Event("toggle"));
    await waitFor(() => expect(container.querySelector(".overflow-hidden")).toBeNull());
    expect(container.querySelector("details")).toBe(details);
    expect(details.open).toBe(true);
    expect(details.querySelector("strong")).toHaveTextContent("Body");
    expect(container).toHaveTextContent("Tail");
    fireEvent.click(details.querySelector("button")!);
    expect(details.open).toBe(false);
    expect(container.firstElementChild?.lastElementChild).toHaveTextContent("收起");
  });

  it("collapses only the selected nested section and retains rich summary formatting", () => {
    const { container } = render(
      <MemoMarkdownRenderer
        content="<details><summary><strong>Outer</strong></summary><details><summary>Inner</summary>Nested body</details></details>"
        resolvedMentionUsernames={new Set()}
      />,
    );
    const [outer, inner] = container.querySelectorAll("details");
    outer.open = inner.open = true;
    expect(outer.querySelector("summary strong")).toHaveTextContent("Outer");
    fireEvent.click(inner.querySelector("button")!);
    expect(inner.open).toBe(false);
    expect(outer.open).toBe(true);
  });

  it("starts expanded when defaultExpanded is set while keeping inner details closed and allowing temporary collapse", () => {
    const { container, rerender } = render(
      <ClampedSection enabled defaultExpanded characterLimit={10} textLength={100}>
        {(collapsed) => <MemoMarkdownRenderer content={content} maxCharacters={collapsed ? 10 : 0} resolvedMentionUsernames={new Set()} />}
      </ClampedSection>,
    );
    const details = container.querySelector("details")!;
    expect(container.querySelector(".overflow-hidden")).toBeNull();
    expect(container).toHaveTextContent("Tail");
    // Inner folding section stays closed even when the card itself defaults to expanded.
    expect(details.open).toBe(false);

    // Long cards still render the bottom collapse button so users can temporarily fold them.
    const toggleBtn = container.querySelector(":scope > button")!;
    expect(toggleBtn).toHaveTextContent("收起");
    fireEvent.click(toggleBtn);
    expect(container.querySelector(".overflow-hidden")).not.toBeNull();
    expect(toggleBtn).toHaveTextContent("展开");

    // Live updates to defaultExpanded sync the card state.
    rerender(
      <ClampedSection enabled defaultExpanded={false} characterLimit={10} textLength={100}>
        {(collapsed) => <MemoMarkdownRenderer content={content} maxCharacters={collapsed ? 10 : 0} resolvedMentionUsernames={new Set()} />}
      </ClampedSection>,
    );
    expect(container.querySelector(".overflow-hidden")).not.toBeNull();
    rerender(
      <ClampedSection enabled defaultExpanded characterLimit={10} textLength={100}>
        {(collapsed) => <MemoMarkdownRenderer content={content} maxCharacters={collapsed ? 10 : 0} resolvedMentionUsernames={new Set()} />}
      </ClampedSection>,
    );
    expect(container.querySelector(".overflow-hidden")).toBeNull();
  });

  it("does not collapse a short card whose only long text is inside a closed details block", () => {
    const longFoldedMemo = [
      "- [ ] 提炼规范 skill",
      "",
      "<details>",
      "<summary>CLI自动构建打包的CI开发规范</summary>",
      "",
      "这是一段很长的折叠正文内容。".repeat(80),
      "",
      "</details>",
    ].join("\n");

    const { container } = render(
      <ClampedSection enabled characterLimit={100} textLength={visibleCharacterCount(longFoldedMemo)}>
        {(collapsed) => (
          <MemoMarkdownRenderer content={longFoldedMemo} maxCharacters={collapsed ? 100 : 0} resolvedMentionUsernames={new Set()} />
        )}
      </ClampedSection>,
    );

    expect(container.querySelector(".overflow-hidden")).toBeNull();
    expect(container.querySelector(":scope > button")).toBeNull();
    expect(container.querySelector("details")).not.toBeNull();
    expect(container.querySelector("details")?.open).toBe(false);
  });
});
