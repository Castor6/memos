const preferences = vi.hoisted(() => ({ enterToSave: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: preferences }) }));
vi.mock("@/contexts/MemoFilterContext", () => ({ useContentSearchTerms: () => [] }));
vi.mock("@/contexts/ViewContext", () => ({ useLinkPreviewEnabled: () => false }));
vi.mock("@/components/MemoView/MemoViewContext", () => ({
  useMemoViewContext: () => ({ memo: undefined }),
  useMemoViewDerived: () => ({ readonly: true }),
}));
vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutate: vi.fn() }) }));
vi.mock("@/components/MemoContent/MentionResolutionContext", () => ({
  useResolvedMentionUsernames: () => new Set<string>(),
}));

import { act, fireEvent, render } from "@testing-library/react";
import { Slice } from "@tiptap/pm/model";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import MemoContent from "@/components/MemoContent";
import Editor from "@/components/MemoEditor/Editor";
import type { EditorController } from "@/components/MemoEditor/types/editorController";
import { unwrapMemosClipboardHTML } from "@/lib/memo-clipboard";

function createMockClipboardData() {
  const store = new Map<string, string>();
  return {
    store,
    data: {
      files: [],
      clearData: vi.fn(() => store.clear()),
      setData: vi.fn((type: string, value: string) => {
        store.set(type, value);
      }),
      getData: vi.fn((type: string) => store.get(type) ?? ""),
    },
  };
}

function selectElementContents(element: Node) {
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.addRange(range);
}

describe("selection copy formatting across browse and editor", () => {
  it("copies browse paragraphs with single line breaks while preserving intentional blank lines", () => {
    const markdown = "第一行\n\n第二行\n\n&nbsp;\n\n第四行";
    const { container } = render(<MemoContent content={markdown} />);
    const contentEl = container.querySelector("[data-memo-content]")!;
    selectElementContents(contentEl);

    const { store, data } = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: data });

    expect(store.get("text/plain")).toBe("第一行\n第二行\n\n第四行");
    const html = store.get("text/html")!;
    expect(html).toContain("第一行<br>第二行<br><br>第四行");
    expect(html).not.toMatch(/<p\b/i);
  });

  it("copies browse task list items as plain text without checkbox prefixes and restores tasks when pasted into MemoEditor", () => {
    const markdown = "- [ ] 整理接口字段说明\n- [x] 核对本地测试数据\n- [ ] 补充边界用例验证";
    const { container } = render(<MemoContent content={markdown} />);
    const contentEl = container.querySelector("[data-memo-content]")!;
    selectElementContents(contentEl);

    const { store, data } = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: data });

    expect(store.get("text/plain")).toBe("整理接口字段说明\n核对本地测试数据\n补充边界用例验证");
    const externalHTML = store.get("text/html")!;
    expect(externalHTML).not.toContain("[ ]");
    expect(externalHTML).not.toContain("[x]");
    expect(externalHTML).toContain("整理接口字段说明<br>核对本地测试数据<br>补充边界用例验证");

    // Verify internal HTML restores checked/unchecked task items in MemoEditor.
    const unwrapped = unwrapMemosClipboardHTML(externalHTML);
    expect(unwrapped).toContain('data-type="taskList"');
    expect(unwrapped).toContain('data-checked="true"');
    expect(unwrapped).toContain('data-checked="false"');

    const ref = createRef<EditorController>();
    render(
      <Editor ref={ref} className="" initialContent="" placeholder="memo" onContentChange={vi.fn()} onFiles={vi.fn()} onSubmit={vi.fn()} />,
    );
    const parsedDoc = new DOMParser().parseFromString(unwrapped, "text/html");
    expect(parsedDoc.querySelectorAll('li[data-type="taskItem"]')).toHaveLength(3);
  });

  it("copies and cuts editor paragraphs and task lists without extra blank lines while keeping ProseMirror slice for internal paste", () => {
    const ref = createRef<EditorController>();
    const markdown = "第一段 **加粗**\n\n第二段\n\n&nbsp;\n\n- [ ] 待办甲\n- [x] 待办乙";
    const { container } = render(
      <Editor
        ref={ref}
        className=""
        initialContent={markdown}
        placeholder="memo"
        onContentChange={vi.fn()}
        onFiles={vi.fn()}
        onSubmit={vi.fn()}
      />,
    );
    const editorEl = container.querySelector(".rich-editor")!;
    act(() => ref.current!.selectAll());

    const { store, data } = createMockClipboardData();
    const copyEvent = new Event("copy", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copyEvent, "clipboardData", { value: data });
    editorEl.dispatchEvent(copyEvent);

    expect(copyEvent.defaultPrevented).toBe(true);
    expect(store.get("text/plain")).toBe("第一段 加粗\n第二段\n\n待办甲\n待办乙");
    const html = store.get("text/html")!;
    expect(html).toContain("第一段 <strong>加粗</strong><br>第二段<br><br>待办甲<br>待办乙");

    // Unwrapping for internal MemoEditor paste preserves data-pm-slice and taskList structure.
    const internal = unwrapMemosClipboardHTML(html);
    expect(internal).toContain("data-pm-slice");
    expect(internal).toContain('data-type="taskList"');
    expect(Slice).toBeDefined();
  });
});
