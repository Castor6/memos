const preferences = vi.hoisted(() => ({ enterToSave: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: preferences }) }));
vi.mock("@/contexts/MemoFilterContext", () => ({ useContentSearchTerms: () => [] }));
vi.mock("@/contexts/ViewContext", () => ({ useLinkPreviewEnabled: () => false }));
vi.mock("@/components/MemoView/MemoViewContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/MemoView/MemoViewContext")>();
  return {
    ...actual,
    useMemoViewContext: () => ({ memo: undefined }) as ReturnType<typeof actual.useMemoViewContext>,
    useMemoViewDerived: () => ({ readonly: true }) as ReturnType<typeof actual.useMemoViewDerived>,
  };
});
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
  it("prevents native selection only on the second primary press when double-click opens the editor", () => {
    const openEditor = vi.fn();
    const { getByText, rerender } = render(<MemoContent content="Sample text" onDoubleClick={openEditor} />);
    const text = getByText("Sample text");
    expect(fireEvent.mouseDown(text, { button: 0, detail: 1 })).toBe(true);
    expect(fireEvent.mouseDown(text, { button: 2, detail: 2 })).toBe(true);
    expect(fireEvent.mouseDown(text, { button: 0, detail: 2 })).toBe(false);
    expect(openEditor).not.toHaveBeenCalled();
    fireEvent.doubleClick(text);
    expect(openEditor).toHaveBeenCalledOnce();

    rerender(<MemoContent content="Sample text" />);
    expect(fireEvent.mouseDown(text, { button: 0, detail: 2 })).toBe(true);
  });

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

    const unwrapped = unwrapMemosClipboardHTML(externalHTML);
    expect(unwrapped).toContain('data-type="taskList"');
    expect(unwrapped).toContain('data-checked="true"');
    expect(unwrapped).toContain('data-checked="false"');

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

    const internal = unwrapMemosClipboardHTML(html);
    expect(internal).toContain("data-pm-slice");
    expect(internal).toContain('data-type="taskList"');
    expect(Slice).toBeDefined();
  });

  it("omits hidden body of closed details blocks in external copy across both browse and editor views", () => {
    const markdown = "前文\n\n<details>\n<summary>折叠标题</summary>\n\n隐藏机密正文\n\n</details>\n\n后文";

    // 1. Browse view: closed details omits body; open details includes body.
    const { container } = render(<MemoContent content={markdown} />);
    const contentEl = container.querySelector("[data-memo-content]")!;
    selectElementContents(contentEl);
    const closedCopy = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: closedCopy.data });
    expect(closedCopy.store.get("text/plain")).toBe("前文\n折叠标题\n后文");
    expect(closedCopy.store.get("text/html")).not.toContain("隐藏机密正文");

    container.querySelector("details")!.open = true;
    selectElementContents(contentEl);
    const openCopy = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: openCopy.data });
    expect(openCopy.store.get("text/plain")).toBe("前文\n折叠标题\n隐藏机密正文\n后文");

    // 2. Editor view: existing details starts collapsed (data-expanded="false") and omits body externally.
    const ref = createRef<EditorController>();
    const editorView = render(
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
    const editorEl = editorView.container.querySelector(".rich-editor")!;
    act(() => ref.current!.selectAll());
    const editorCopy = createMockClipboardData();
    const copyEvent = new Event("copy", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copyEvent, "clipboardData", { value: editorCopy.data });
    editorEl.dispatchEvent(copyEvent);

    expect(editorCopy.store.get("text/plain")).toBe("前文\n折叠标题\n后文");
    expect(editorCopy.store.get("text/html")!.split(">").slice(1).join(">")).not.toContain("隐藏机密正文");
    // Internal Memos paste still retains the full details slice.
    expect(unwrapMemosClipboardHTML(editorCopy.store.get("text/html")!)).toContain("隐藏机密正文");
  });

  it("preserves preservedContent math formulas when cutting or copying in the editor", () => {
    const ref = createRef<EditorController>();
    const markdown = "前文\n\n$$\nx^2 + y^2 = z^2\n$$\n\n后文";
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
    const cutEvent = new Event("cut", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(cutEvent, "clipboardData", { value: data });
    act(() => {
      editorEl.dispatchEvent(cutEvent);
    });

    expect(cutEvent.defaultPrevented).toBe(true);
    expect(store.get("text/plain")).toBe("前文\n$$\nx^2 + y^2 = z^2\n$$\n后文");
    expect(ref.current!.isEmpty()).toBe(true);
  });

  it("preserves checked task state, ordered list numbering, and link href on partial boundary selections", () => {
    // 1. Partial drag starting mid-text inside a checked task item into the next unchecked task item.
    const taskRender = render(<MemoContent content={"- [x] 已完成任务内容\n- [ ] 未完成任务内容"} />);
    const taskRoot = taskRender.container.querySelector("[data-memo-content]")!;
    const taskItems = taskRoot.querySelectorAll("li.task-list-item");
    const firstTextNode = taskItems[0].querySelector("div")!.firstChild as Text;
    const secondTextNode = taskItems[1].querySelector("div")!.firstChild as Text;
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    const taskRange = document.createRange();
    taskRange.setStart(firstTextNode, 4); // "任务内容" (starts after checkbox)
    taskRange.setEnd(secondTextNode, secondTextNode.length);
    selection.addRange(taskRange);

    const taskClip = createMockClipboardData();
    fireEvent.copy(taskRoot, { clipboardData: taskClip.data });
    const unwrappedTasks = new DOMParser().parseFromString(unwrapMemosClipboardHTML(taskClip.store.get("text/html")!), "text/html");
    const pastedTaskItems = unwrappedTasks.querySelectorAll('li[data-type="taskItem"]');
    expect(pastedTaskItems).toHaveLength(2);
    expect(pastedTaskItems[0].getAttribute("data-checked")).toBe("true");
    expect(pastedTaskItems[1].getAttribute("data-checked")).toBe("false");

    // 2. Partial drag across items 2 and 3 of an ordered list retains <ol start="2">.
    const olRender = render(<MemoContent content={"1. 第一步\n2. 第二步\n3. 第三步"} />);
    const olRoot = olRender.container.querySelector("[data-memo-content]")!;
    const olItems = olRoot.querySelectorAll("ol > li");
    selection.removeAllRanges();
    const olRange = document.createRange();
    olRange.setStart(olItems[1].firstChild!, 0);
    olRange.setEnd(olItems[2].firstChild!, (olItems[2].firstChild as Text).length);
    selection.addRange(olRange);

    const olClip = createMockClipboardData();
    fireEvent.copy(olRoot, { clipboardData: olClip.data });
    const unwrappedOl = new DOMParser().parseFromString(unwrapMemosClipboardHTML(olClip.store.get("text/html")!), "text/html");
    const ol = unwrappedOl.querySelector("ol");
    expect(ol).not.toBeNull();
    expect(ol?.getAttribute("start")).toBe("2");
    expect(unwrappedOl.querySelector("ul")).toBeNull();

    // 3. Partial selection of characters inside a link retains the link href.
    const linkRender = render(<MemoContent content={"[点击访问官网](https://example.com/docs)"} />);
    const linkRoot = linkRender.container.querySelector("[data-memo-content]")!;
    const linkText = linkRoot.querySelector("a")!.firstChild as Text;
    selection.removeAllRanges();
    const linkRange = document.createRange();
    linkRange.setStart(linkText, 2); // "访问"
    linkRange.setEnd(linkText, 4);
    selection.addRange(linkRange);

    const linkClip = createMockClipboardData();
    fireEvent.copy(linkRoot, { clipboardData: linkClip.data });
    expect(linkClip.store.get("text/plain")).toBe("访问");
    expect(linkClip.store.get("text/html")).toContain('<a href="https://example.com/docs">访问</a>');
    expect(unwrapMemosClipboardHTML(linkClip.store.get("text/html")!)).toContain('<a href="https://example.com/docs"');
  });

  it("retains img elements in external HTML and alt text in plain text when copying text with images", () => {
    const markdown = "文字说明\n\n![架构示意图](https://example.com/arch.png)";

    // Browse view
    const browseRender = render(<MemoContent content={markdown} />);
    const browseRoot = browseRender.container.querySelector("[data-memo-content]")!;
    selectElementContents(browseRoot);
    const browseClip = createMockClipboardData();
    fireEvent.copy(browseRoot, { clipboardData: browseClip.data });
    expect(browseClip.store.get("text/plain")).toBe("文字说明\n架构示意图");
    expect(browseClip.store.get("text/html")).toContain('<img src="https://example.com/arch.png" alt="架构示意图">');

    // Editor view
    const ref = createRef<EditorController>();
    const editorRender = render(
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
    const editorEl = editorRender.container.querySelector(".rich-editor")!;
    act(() => ref.current!.selectAll());
    const editorClip = createMockClipboardData();
    const copyEvent = new Event("copy", { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(copyEvent, "clipboardData", { value: editorClip.data });
    editorEl.dispatchEvent(copyEvent);
    expect(editorClip.store.get("text/plain")).toBe("文字说明\n架构示意图");
    expect(editorClip.store.get("text/html")).toContain('<img src="https://example.com/arch.png" alt="架构示意图">');
  });

  it("preserves surrounding external paragraphs when unwrapping mixed-source HTML containing Memos snippets", () => {
    const { container } = render(<MemoContent content={"- [x] 来自 Memos 的已完成事项"} />);
    const contentEl = container.querySelector("[data-memo-content]")!;
    selectElementContents(contentEl);
    const clip = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: clip.data });

    const mixedHTML = `<p>外部前言段落</p><p>内嵌前缀 ${clip.store.get("text/html")!} 内嵌后缀</p><p>外部后记段落</p>`;
    const unwrapped = unwrapMemosClipboardHTML(mixedHTML);
    const doc = new DOMParser().parseFromString(unwrapped, "text/html");

    expect(doc.body.textContent).toContain("外部前言段落");
    expect(doc.body.textContent).toContain("内嵌前缀");
    expect(doc.body.textContent).toContain("来自 Memos 的已完成事项");
    expect(doc.body.textContent).toContain("内嵌后缀");
    expect(doc.body.textContent).toContain("外部后记段落");
    expect(doc.querySelector('li[data-type="taskItem"][data-checked="true"]')).not.toBeNull();
  });

  it("excludes code block language header and Copy button text when copying across a code block", () => {
    const markdown = "前文\n\n```text\nhello\n```\n\n后文";
    const { container } = render(<MemoContent content={markdown} />);
    const contentEl = container.querySelector("[data-memo-content]")!;
    selectElementContents(contentEl);

    const { store, data } = createMockClipboardData();
    fireEvent.copy(contentEl, { clipboardData: data });

    expect(store.get("text/plain")).toBe("前文\nhello\n后文");
    expect(store.get("text/plain")).not.toContain("Copy");
    const unwrapped = unwrapMemosClipboardHTML(store.get("text/html")!);
    expect(unwrapped).not.toContain("Copy");
    const doc = new DOMParser().parseFromString(unwrapped, "text/html");
    expect(doc.querySelector("pre code")?.textContent?.trim()).toBe("hello");
  });
});
