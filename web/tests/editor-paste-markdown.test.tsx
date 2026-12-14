const preferences = vi.hoisted(() => ({ enterToSave: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ userGeneralSetting: preferences }) }));
vi.mock("@/hooks/useUserQueries", () => ({
  useTagCounts: () => ({ data: {} }),
}));

import type { Editor as TiptapEditor } from "@tiptap/core";
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import Editor from "@/components/MemoEditor/Editor";
import type { EditorController } from "@/components/MemoEditor/types/editorController";
import { MEMOS_CLIPBOARD_HTML_ATTR } from "@/lib/memo-clipboard";

function mountEditor(initialContent = "") {
  const ref = createRef<EditorController>();
  const onContentChange = vi.fn();
  const view = render(
    <Editor
      ref={ref}
      className="x"
      initialContent={initialContent}
      placeholder="memo"
      onContentChange={onContentChange}
      onFiles={vi.fn()}
      onSubmit={vi.fn()}
    />,
  );
  const editorEl = view.container.querySelector<HTMLElement & { editor: TiptapEditor }>(".rich-editor")!;
  return { ref, editorEl, onContentChange, ...view };
}

function pasteClipboard(editorEl: Element, plain: string, html = "") {
  const types = [html ? "text/html" : "", plain ? "text/plain" : ""].filter(Boolean);
  fireEvent.paste(editorEl, {
    clipboardData: {
      files: [],
      items: [],
      types,
      getData: (type: string) => (type === "text/html" ? html : type === "text/plain" ? plain : ""),
    },
  });
}

describe("inline formatting boundaries", () => {
  const formats = [
    ["code", "`正文`", "code"],
    ["bold", "**正文**", "strong"],
    ["italic", "*正文*", "em"],
    ["underline", "<u>正文</u>", "u"],
    ["strikethrough", "~~正文~~", "s"],
    ["highlight", "==正文==", "mark"],
  ] as const;

  it.each(formats)("keeps %s only inside existing and pasted text", (_, markdown, selector) => {
    const { ref, editorEl } = mountEditor(markdown);
    const editor = ref.current!;
    act(() => editor.focus("end"));
    act(() => editor.insertText!("后"));
    act(() => editor.focus("start"));
    act(() => editor.insertText!("前"));
    act(() => {
      editorEl.editor.commands.setTextSelection(3);
    });
    act(() => editor.insertText!("中"));
    expect(editorEl.textContent).toBe("前正中文后");
    expect(editorEl.querySelector(selector)?.textContent).toBe("正中文");

    act(() => editor.setMarkdown(""));
    pasteClipboard(editorEl, markdown);
    act(() => editor.insertText!("，后续"));
    expect(editorEl.querySelector(selector)?.textContent).toBe("正文");
  });

  it.each(formats)("keeps explicitly enabled %s until toggled off or the caret moves", (command, _, selector) => {
    const { ref, editorEl } = mountEditor();
    const editor = ref.current!;
    act(() => editor.formatting!.run(command));
    for (const character of "连续输入") act(() => editor.insertText!(character));
    act(() => editor.formatting!.run(command));
    act(() => editor.insertText!("，"));
    act(() => editor.formatting!.run(command));
    act(() => editor.insertText!("继续"));
    act(() => editor.focus("start"));
    act(() => editor.focus("end"));
    act(() => editor.insertText!("结束"));
    expect([...editorEl.querySelectorAll(selector)].map((element) => element.textContent)).toEqual(["连续输入", "继续"]);
    expect(editorEl.textContent).toBe("连续输入，继续结束");
  });

  it("does not carry an applied style beyond a previously selected range", () => {
    const { ref, editorEl } = mountEditor("已有文字");
    act(() => ref.current!.selectAll());
    act(() => ref.current!.formatting!.run("code"));
    act(() => ref.current!.focus("end"));
    act(() => ref.current!.insertText!("后续"));
    expect(editorEl.querySelector("code")?.textContent).toBe("已有文字");
    expect(editorEl.textContent).toBe("已有文字后续");
  });

  it("waits for IME replacement before restoring an explicit format and preserves it on backspace", async () => {
    const { ref, editorEl } = mountEditor();
    const { view } = editorEl.editor;
    act(() => ref.current!.formatting!.run("code"));
    fireEvent.compositionStart(editorEl);
    act(() => view.dispatch(view.state.tr.insertText("zh").setMeta("composition", 1)));
    expect(view.state.storedMarks).toBeNull();
    act(() => view.dispatch(view.state.tr.insertText("中文", 1, 3).setMeta("composition", 1)));
    fireEvent.compositionEnd(editorEl, { data: "中文" });
    await waitFor(() => expect(editorEl.querySelector("code")?.textContent).toBe("中文"));
    act(() => view.dispatch(view.state.tr.delete(2, 3)));
    act(() => ref.current!.insertText!("国"));
    expect(ref.current!.getMarkdown()).toBe("`中国`");
  });
});

describe("non-inclusive link boundary typing", () => {
  it("does not extend link text when typing after or before a link, while keeping mid-link editing", () => {
    const { ref, editorEl } = mountEditor("[官网](https://example.com)");

    act(() => ref.current!.focus("end"));
    act(() => ref.current!.insertText!(" 后续说明"));
    expect(ref.current!.getMarkdown()).toBe("[官网](https://example.com) 后续说明");
    expect(editorEl.querySelector("a")).toHaveTextContent("官网");

    act(() => ref.current!.focus("start"));
    act(() => ref.current!.insertText!("前缀 "));
    expect(ref.current!.getMarkdown()).toBe("前缀 [官网](https://example.com) 后续说明");
    expect(editorEl.querySelector("a")).toHaveTextContent("官网");

    // Editing inside an existing link keeps the link mark on inserted characters.
    const anchor = editorEl.querySelector("a")!;
    const textNode = anchor.firstChild as Text;
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    const range = document.createRange();
    range.setStart(textNode, 1);
    range.setEnd(textNode, 1);
    selection.addRange(range);
    fireEvent(document, new Event("selectionchange"));
    act(() => ref.current!.focus(5));
    act(() => ref.current!.insertText!("测试"));
    expect(ref.current!.getMarkdown()).toBe("前缀 [官测试网](https://example.com) 后续说明");
    expect(editorEl.querySelector("a")).toHaveTextContent("官测试网");
  });

  it("keeps typing plain text right after inserting a link via formatting controller", () => {
    const { ref, editorEl } = mountEditor("");
    act(() => ref.current!.formatting?.run("link", { url: "https://example.com" }));
    act(() => ref.current!.insertText!("说明文字"));
    expect(ref.current!.getMarkdown()).toBe("[https://example.com](https://example.com)说明文字");
    expect(editorEl.querySelector("a")).toHaveTextContent("https://example.com");
  });

  it("keeps typing plain text right after pasting a Markdown link", () => {
    const { ref, editorEl } = mountEditor("");
    pasteClipboard(editorEl, "[文档](https://example.com/docs)");
    act(() => ref.current!.insertText!("继续输入"));
    expect(ref.current!.getMarkdown()).toBe("[文档](https://example.com/docs)继续输入");
    expect(editorEl.querySelector("a")).toHaveTextContent("文档");
  });
});

describe("pasted Markdown auto-conversion", () => {
  it("renders pasted unordered lists (including nested items and *, + markers)", () => {
    const { ref, editorEl } = mountEditor("");
    pasteClipboard(editorEl, "- 第一项\n- 第二项\n  - 子项 A\n  - 子项 B");
    expect(editorEl.querySelectorAll("ul > li")).toHaveLength(4);
    expect(editorEl.querySelectorAll("ul ul > li")).toHaveLength(2);
    expect(ref.current!.getMarkdown()).toContain("- 第一项");
    expect(ref.current!.getMarkdown()).toContain("  - 子项 A");

    act(() => ref.current!.setMarkdown(""));
    pasteClipboard(editorEl, "* 星号项\n+ 加号项");
    expect(editorEl.querySelectorAll("ul > li")).toHaveLength(2);
    expect(editorEl.textContent).not.toContain("* ");
    expect(editorEl.textContent).not.toContain("+ ");
  });

  it("renders pasted ordered lists, task lists, mixed lists, headings, quotes, code blocks, tables, and hr", () => {
    const { ref, editorEl } = mountEditor("");
    pasteClipboard(
      editorEl,
      [
        "## 标题",
        "",
        "1. 第一步",
        "2. 第二步",
        "",
        "- 普通项",
        "- [ ] 待办甲",
        "- [x] 已完成乙",
        "",
        "> 引用内容",
        "",
        "```ts",
        "const x = 1;",
        "```",
        "",
        "| 列一 | 列二 |",
        "| --- | --- |",
        "| 值1 | 值2 |",
        "",
        "---",
      ].join("\n"),
    );

    expect(editorEl.querySelector("h2")).toHaveTextContent("标题");
    expect(editorEl.querySelectorAll("ol > li")).toHaveLength(2);
    expect(editorEl.querySelectorAll('ul:not([data-type="taskList"]) > li')).toHaveLength(1);
    expect(editorEl.querySelectorAll('ul[data-type="taskList"] > li')).toHaveLength(2);
    expect(editorEl.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
    expect(editorEl.querySelector("blockquote")).toHaveTextContent("引用内容");
    expect(editorEl.querySelector("pre code")).toHaveTextContent("const x = 1;");
    expect(editorEl.querySelectorAll("table tr")).toHaveLength(2);
    expect(editorEl.querySelector("hr")).not.toBeNull();
    expect(ref.current!.getMarkdown()).toContain("## 标题");
    expect(ref.current!.getMarkdown()).toContain("- [x] 已完成乙");
  });

  it("converts inline Markdown pastes without splitting the current paragraph", () => {
    const { ref, editorEl } = mountEditor("前半段");
    act(() => ref.current!.focus("end"));
    pasteClipboard(editorEl, " **加粗** 和 [链接](https://example.com) 与 ==高亮== <u>下划线</u>");
    expect(editorEl.querySelectorAll("p")).toHaveLength(1);
    expect(editorEl.querySelector("strong")).toHaveTextContent("加粗");
    expect(editorEl.querySelector("a")).toHaveAttribute("href", "https://example.com");
    expect(editorEl.querySelector("mark")).toHaveTextContent("高亮");
    expect(editorEl.querySelector("u")).toHaveTextContent("下划线");
  });

  it("converts explicit Markdown link even when label matches URL and angle-bracket autolinks", () => {
    const { ref, editorEl } = mountEditor("");
    pasteClipboard(editorEl, "[https://example.com](https://example.com) 和 <https://a.com>");
    const links = editorEl.querySelectorAll("a");
    expect(links).toHaveLength(2);
    expect(editorEl.textContent).not.toContain("](");
    expect(editorEl.textContent).not.toContain("<https://");
    expect(ref.current!.getMarkdown()).toContain("[https://example.com](https://example.com)");
    expect(ref.current!.getMarkdown()).toContain("[https://a.com](https://a.com)");
  });

  it("converts editable details and preserves math while keeping generics like List<string> editable", async () => {
    const { ref, editorEl } = mountEditor("");
    pasteClipboard(editorEl, "- 支持 List<string> 类型\n- 价格 $20 和 $30");
    expect(editorEl.querySelectorAll("ul > li")).toHaveLength(2);
    expect(editorEl.querySelector("[data-node-view-wrapper]")).toBeNull();
    expect(editorEl.textContent).toContain("List<string>");
    expect(editorEl.textContent).toContain("$20");

    act(() => ref.current!.setMarkdown(""));
    pasteClipboard(editorEl, "<details>\n<summary>折叠标题</summary>\n\n- 子项一\n- 子项二\n\n</details>");
    expect(editorEl.querySelector(".editable-details summary")).toHaveTextContent("折叠标题");
    expect(editorEl.querySelectorAll(".editable-details [data-details-body] ul > li")).toHaveLength(2);
    expect(ref.current!.getMarkdown()).toContain("<summary>折叠标题</summary>");

    act(() => ref.current!.setMarkdown(""));
    pasteClipboard(editorEl, "公式 $x^2 + y^2$");
    await waitFor(() => expect(editorEl.querySelector(".katex")).not.toBeNull());
  });

  it("converts Markdown from plain-wrapper HTML such as VS Code or chat copies", () => {
    const { editorEl } = mountEditor("");
    const vsCodeHtml =
      '<meta charset="utf-8"><div style="font-family: Menlo"><div><span>- 第一项</span></div><div><span>- 第二项</span></div></div>';
    pasteClipboard(editorEl, "- 第一项\n- 第二项", vsCodeHtml);
    expect(editorEl.querySelectorAll("ul > li")).toHaveLength(2);
    expect(editorEl.textContent).not.toContain("- 第一项");
  });

  it("merges a pasted bullet list when cursor is inside an empty bullet list item", () => {
    const { ref, editorEl } = mountEditor("- 已有项");
    act(() => ref.current!.focus("end"));
    fireEvent.keyDown(editorEl, { key: "Enter", code: "Enter" });
    pasteClipboard(editorEl, "- 粘贴甲\n- 粘贴乙");
    expect(editorEl.querySelectorAll("ul")).toHaveLength(1);
    expect(editorEl.querySelectorAll("ul > li")).toHaveLength(3);
    expect(ref.current!.getMarkdown()).toBe("- 已有项\n- 粘贴甲\n- 粘贴乙");
  });

  it("does not convert Markdown when pasting inside a code block", () => {
    const { ref, editorEl } = mountEditor("```text\ninitial\n```");
    act(() => ref.current!.focus("end"));
    pasteClipboard(editorEl, "\n- not a list\n# not a heading");
    expect(editorEl.querySelector("ul")).toBeNull();
    expect(editorEl.querySelector("h1")).toBeNull();
    expect(editorEl.querySelector("pre code")?.textContent).toContain("- not a list");
    expect(ref.current!.getMarkdown()).toContain("- not a list");
  });

  it("does not convert Markdown on Shift plain-text paste", () => {
    const { editorEl } = mountEditor("");
    fireEvent.keyDown(editorEl, { key: "Shift", code: "ShiftLeft", keyCode: 16, shiftKey: true });
    pasteClipboard(editorEl, "- 保持纯文本\n- 第二行");
    fireEvent.keyUp(editorEl, { key: "Shift", code: "ShiftLeft", keyCode: 16, shiftKey: false });
    expect(editorEl.querySelector("ul")).toBeNull();
    expect(editorEl.textContent).toContain("- 保持纯文本");
  });

  it("preserves linkOnPaste when pasting a single URL over selected text", () => {
    const { ref, editorEl } = mountEditor("点击这里");
    act(() => ref.current!.selectAll());
    pasteClipboard(editorEl, "https://example.com");
    expect(editorEl.querySelector("a")).toHaveAttribute("href", "https://example.com");
    expect(editorEl.querySelector("a")).toHaveTextContent("点击这里");
    expect(ref.current!.getMarkdown()).toBe("[点击这里](https://example.com)");
  });

  it("does not hijack Memos internal clipboard HTML or rich semantic HTML", () => {
    const { ref, editorEl } = mountEditor("");
    const internalHtml = encodeURIComponent('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>已完成</p></li></ul>');
    pasteClipboard(editorEl, "- 已完成", `<span ${MEMOS_CLIPBOARD_HTML_ATTR}="${internalHtml}">- 已完成</span>`);
    expect(editorEl.querySelector('ul[data-type="taskList"] > li[data-checked="true"]')).not.toBeNull();

    act(() => ref.current!.setMarkdown(""));
    pasteClipboard(editorEl, "- [假的](https://ignored.com)", '<p>保留 <a href="https://real.com">真实链接</a></p>');
    expect(editorEl.querySelector("a")).toHaveAttribute("href", "https://real.com");
    expect(editorEl.querySelector("a")).toHaveTextContent("真实链接");
    expect(editorEl.querySelector("ul")).toBeNull();
  });

  it("keeps multi-line plain text without Markdown syntax as separate paragraphs", () => {
    const { editorEl } = mountEditor("");
    pasteClipboard(editorEl, "普通第一行\n普通第二行");
    expect(editorEl.querySelectorAll("p")).toHaveLength(2);
    expect(editorEl.querySelector("br")).toBeNull();
  });

  it("keeps block Markdown out of detailsSummary while allowing inline Markdown", () => {
    const { ref, editorEl } = mountEditor("<details>\n<summary>原标题</summary>\n\n正文\n\n</details>");
    act(() => ref.current!.focus(5));
    pasteClipboard(editorEl, " **加粗**");
    expect(editorEl.querySelector(".editable-details summary strong")).toHaveTextContent("加粗");

    pasteClipboard(editorEl, "- 不应拆出列表\n- 第二项");
    expect(editorEl.querySelector(".editable-details summary ul")).toBeNull();
  });
});
