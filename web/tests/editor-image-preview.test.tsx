import { create } from "@bufbuild/protobuf";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AllSelection, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorContent } from "@/components/MemoEditor/components/EditorContent";
import Editor from "@/components/MemoEditor/Editor";
import { shouldShowSelectionToolbar } from "@/components/MemoEditor/Editor/SelectionToolbar";
import { EditorProvider } from "@/components/MemoEditor/state";
import { createInitialState } from "@/components/MemoEditor/state/types";
import type { EditorController } from "@/components/MemoEditor/types/editorController";
import { unwrapMemosClipboardHTML } from "@/lib/memo-clipboard";
import { AttachmentSchema } from "@/types/proto/api/v1/attachment_service_pb";
import { UserSetting_TagMetadataSchema, UserSetting_TagsSettingSchema } from "@/types/proto/api/v1/user_service_pb";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    userGeneralSetting: { enterToSave: false },
    userTagsSetting: create(UserSetting_TagsSettingSchema, {
      tags: { gallery: create(UserSetting_TagMetadataSchema, { imageGrid: true }) },
    }),
  }),
}));

vi.mock("@/hooks/useUserQueries", () => ({
  useTagCounts: () => ({ data: {} }),
}));

vi.mock("@/hooks/useMediaQuery", () => ({
  __esModule: true,
  default: () => true,
}));

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountImageEditor(readOnly = false, touch = false) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: touch && query === "(pointer: coarse)" }));
  const onImageClick = vi.fn();
  const ref = createRef<EditorController>();
  const { container } = render(
    <Editor
      ref={ref}
      className="x"
      initialContent={'前文\n\n![配图](</file/attachments/1/a.png> "memos:file:image/png")\n\n后文'}
      placeholder="memo"
      onContentChange={vi.fn()}
      onFiles={vi.fn()}
      onSubmit={vi.fn()}
      readOnly={readOnly}
      onImageClick={onImageClick}
    />,
  );
  return { ref, root: container.querySelector(".rich-editor")!, image: screen.getByAltText("配图"), onImageClick };
}

describe("editor image actions", () => {
  it("selects only the clicked image, copies the internal slice, and cuts it for pasting at a new position", async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal(
      "ClipboardItem",
      class {
        constructor(public parts: Record<string, Blob>) {}
      },
    );
    vi.stubGlobal("navigator", { userAgent: navigator.userAgent, platform: navigator.platform, clipboard: { write } });
    const { ref, root, image, onImageClick } = mountImageEditor();
    expect(fireEvent.contextMenu(root.querySelector("p")!)).toBe(true);
    expect(fireEvent.contextMenu(image, { clientX: 55, clientY: 80 })).toBe(false);
    expect(image.parentElement).toHaveClass("ProseMirror-selectednode");
    fireEvent.click(await screen.findByRole("menuitem", { name: "复制" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(image.parentElement).not.toHaveClass("ProseMirror-selectednode");
    fireEvent.contextMenu(image);
    fireEvent.click(await screen.findByRole("menuitem", { name: "剪切" }));
    await waitFor(() => expect(image).not.toBeInTheDocument());
    expect(write).toHaveBeenCalledTimes(2);
    const html = await write.mock.calls[1][0][0].parts["text/html"].text();
    expect(unwrapMemosClipboardHTML(html)).toContain("memos:file:image/png");
    act(() => ref.current!.focus("end"));
    fireEvent.paste(root, {
      clipboardData: { files: [], getData: (type: string) => (type === "text/html" ? html : type === "text/plain" ? "配图" : "") },
    });
    expect(screen.getByAltText("配图")).toHaveAttribute("src", "/file/attachments/1/a.png");
    expect(ref.current!.getMarkdown()).toBe('前文\n\n后文\n\n![配图](</file/attachments/1/a.png> "memos:file:image/png")');
    expect(onImageClick).not.toHaveBeenCalled();
  });

  it("does not delete another selection while a clipboard write is pending", async () => {
    const pending = Promise.withResolvers<void>();
    const write = vi.fn(() => pending.promise);
    vi.stubGlobal("ClipboardItem", class {});
    vi.stubGlobal("navigator", { userAgent: navigator.userAgent, platform: navigator.platform, clipboard: { write } });
    const { ref, image } = mountImageEditor();
    fireEvent.contextMenu(image);
    fireEvent.keyDown(await screen.findByRole("menu"), { key: "x", ctrlKey: true });
    expect(write).toHaveBeenCalledOnce();
    act(() => ref.current!.selectAll());
    await act(async () => pending.resolve());
    expect(image).toBeInTheDocument();
    expect(ref.current!.getMarkdown()).toContain("后文");
  });

  it("keeps the image when clipboard permission is denied and supports explicit deletion", async () => {
    const write = vi.fn().mockRejectedValue(new Error("Denied"));
    vi.stubGlobal("ClipboardItem", class {});
    vi.stubGlobal("navigator", { userAgent: navigator.userAgent, platform: navigator.platform, clipboard: { write } });
    const { image } = mountImageEditor();
    fireEvent.contextMenu(image);
    fireEvent.click(await screen.findByRole("menuitem", { name: "剪切" }));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(write).toHaveBeenCalledOnce();
    expect(image).toBeInTheDocument();
    fireEvent.contextMenu(image);
    fireEvent.click(await screen.findByRole("menuitem", { name: "删除" }));
    expect(image).not.toBeInTheDocument();
  });

  it("opens actions from the touch button without previewing or handling a long press", async () => {
    const { image, onImageClick, ref } = mountImageEditor(false, true);
    const button = screen.getByRole("button", { name: "图片操作" });
    const original = ref.current!.getMarkdown();
    vi.useFakeTimers();
    fireEvent.touchStart(image, { touches: [{ clientX: 30, clientY: 50 }] });
    act(() => vi.advanceTimersByTime(600));
    expect(fireEvent.touchEnd(image, { touches: [] })).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    vi.useRealTimers();
    const longPress = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    Object.defineProperty(longPress, "pointerType", { value: "touch" });
    expect(fireEvent(image, longPress)).toBe(true);
    expect(fireEvent.contextMenu(image)).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(button);
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(image.parentElement).toHaveClass("ProseMirror-selectednode");
    expect(ref.current!.getMarkdown()).toBe(original);
    expect(onImageClick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
    expect(image).not.toBeInTheDocument();
    expect(ref.current!.getMarkdown()).toBe("前文\n\n后文");
  });

  it("ignores the compatibility click after a hold and previews the next tap", () => {
    const { image, onImageClick } = mountImageEditor(false, true);
    const tap = (duration: number) => {
      const down = new MouseEvent("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: "touch" });
      fireEvent(image, down);
      fireEvent.mouseDown(image);
      const click = new MouseEvent("click", { bubbles: true });
      Object.defineProperty(click, "timeStamp", { value: down.timeStamp + duration });
      fireEvent(image, click);
    };
    tap(700);
    expect(onImageClick).not.toHaveBeenCalled();
    tap(90);
    expect(onImageClick).toHaveBeenCalledOnce();
  });

  it("preserves the native context menu in a read-only editor", () => {
    const { image } = mountImageEditor(true);
    expect(fireEvent.contextMenu(image)).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("Editor image preview and hit area", () => {
  it("marks image containers separately from file cards and opens preview only on direct primary image clicks", () => {
    const onImageClick = vi.fn();
    const content = [
      "文字说明",
      '![第一张](</file/attachments/1/a.png> "memos:file:image/png")',
      '![文档](</file/attachments/2/doc.pdf> "memos:file:application/pdf")',
      '![第二张](</file/attachments/3/b.png> "memos:file:image/png")',
    ].join("\n\n");

    const { container } = render(
      <Editor
        className="x"
        initialContent={content}
        placeholder="memo"
        onContentChange={vi.fn()}
        onFiles={vi.fn()}
        onSubmit={vi.fn()}
        onImageClick={onImageClick}
      />,
    );

    const mediaNodes = container.querySelectorAll(".rich-media");
    expect(mediaNodes).toHaveLength(3);
    expect(container.querySelectorAll(".rich-image-actions")).toHaveLength(2);
    expect(mediaNodes[1].querySelector("button")).toBeNull();
    expect(mediaNodes[0]).toHaveAttribute("data-media-kind", "image");
    expect(mediaNodes[1]).toHaveAttribute("data-media-kind", "card");
    expect(mediaNodes[2]).toHaveAttribute("data-media-kind", "image");

    const editorEl = container.querySelector(".rich-editor")!;
    const images = editorEl.querySelectorAll("img");
    expect(images).toHaveLength(2);

    // Clicking non-image areas (wrapper, paragraph, card) does not open image preview.
    fireEvent.mouseDown(editorEl, { button: 0, clientX: 500, clientY: 100 });
    fireEvent.click(editorEl, { button: 0, clientX: 500, clientY: 100 });
    fireEvent.click(mediaNodes[0], { button: 0 });
    fireEvent.click(mediaNodes[1], { button: 0 });
    expect(onImageClick).not.toHaveBeenCalled();

    // Right click, Ctrl+click, and drag release (>6px) on image do not open preview.
    fireEvent.mouseDown(images[0], { button: 2, clientX: 50, clientY: 50 });
    fireEvent.click(images[0], { button: 2, clientX: 50, clientY: 50 });
    fireEvent.mouseDown(images[0], { button: 0, ctrlKey: true, clientX: 50, clientY: 50 });
    fireEvent.click(images[0], { button: 0, ctrlKey: true, clientX: 50, clientY: 50 });
    fireEvent.mouseDown(images[0], { button: 0, clientX: 50, clientY: 50 });
    fireEvent.click(images[0], { button: 0, clientX: 80, clientY: 50 });
    expect(onImageClick).not.toHaveBeenCalled();

    // Plain primary click on image opens preview without marking the node selected.
    fireEvent.mouseDown(images[1], { button: 0, clientX: 50, clientY: 50 });
    fireEvent.click(images[1], { button: 0, clientX: 52, clientY: 51 });
    expect(onImageClick).toHaveBeenCalledTimes(1);
    expect(onImageClick).toHaveBeenCalledWith(images[1], editorEl);
    expect(container.querySelector(".ProseMirror-selectednode")).toBeNull();
  });

  it("opens preview across body images (including details) and bottom grid images, while remove button stays remove-only", async () => {
    const gridPhoto = create(AttachmentSchema, { name: "attachments/g1", filename: "grid-one.png", type: "image/png" });
    const initialState = createInitialState();
    initialState.content = [
      '![正文图](</file/attachments/1/body.png> "memos:file:image/png")',
      "<details>\n<summary>折叠区</summary>\n\n![折叠图](/file/attachments/2/fold.png)\n\n</details>",
    ].join("\n\n");
    initialState.metadata.tags = ["gallery"];
    initialState.metadata.attachments = [gridPhoto];
    initialState.metadata.gridAttachments = [gridPhoto.name];

    const { container } = render(
      <EditorProvider initialEditorState={initialState}>
        <EditorContent placeholder="memo" onSubmit={vi.fn()} />
      </EditorProvider>,
    );

    const editorImages = container.querySelectorAll(".rich-editor img");
    expect(editorImages).toHaveLength(2);

    // Click the first body image -> gallery should include body + details + bottom grid (3 total).
    fireEvent.mouseDown(editorImages[0], { button: 0, clientX: 20, clientY: 20 });
    fireEvent.click(editorImages[0], { button: 0, clientX: 20, clientY: 20 });

    expect(await screen.findByAltText("Preview image 1 of 3")).toBeInTheDocument();
    expect(screen.getByText("1 / 3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next item" }));
    expect(screen.getByAltText("Preview image 2 of 3")).toHaveAttribute("src", "/file/attachments/2/fold.png");

    fireEvent.click(screen.getByRole("button", { name: "Next item" }));
    expect(screen.getByAltText("Preview image 3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "grid-one.png" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Clicking the bottom grid tile opens at index 2 (3 / 3).
    fireEvent.click(screen.getByRole("button", { name: "查看图片 grid-one.png" }));
    expect(await screen.findByAltText("Preview image 3 of 3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Clicking the remove (×) button removes the grid tile without opening preview.
    fireEvent.click(screen.getByRole("button", { name: "移除图片 grid-one.png" }));
    expect(screen.queryByRole("button", { name: "查看图片 grid-one.png" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("hides the selection formatting toolbar for image NodeSelections and empty selections, and shows it for real text", async () => {
    const { Editor: TiptapEditor } = await import("@tiptap/core");
    const { InlineMedia } = await import("@/components/MemoEditor/Editor/media");
    const { MemoStarterKit } = await import("@/components/MemoEditor/Editor/starter-kit");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const editor = new TiptapEditor({
      element: host,
      extensions: [MemoStarterKit, InlineMedia],
      content: '<p>正文文字</p><img src="/file/attachments/1/a.png" alt="示意图" />',
    });

    try {
      vi.spyOn(editor.view, "hasFocus").mockReturnValue(true);

      let imagePos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "image") imagePos = pos;
      });
      expect(imagePos).toBeGreaterThan(0);

      // NodeSelection on image must NOT show formatting toolbar.
      editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, imagePos)));
      expect(
        shouldShowSelectionToolbar({
          editor,
          view: editor.view,
          state: editor.state,
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        }),
      ).toBe(false);

      // Collapsed caret must NOT show formatting toolbar.
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1)));
      expect(
        shouldShowSelectionToolbar({
          editor,
          view: editor.view,
          state: editor.state,
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        }),
      ).toBe(false);

      // Non-empty text selection MUST show formatting toolbar.
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 1, 5)));
      expect(
        shouldShowSelectionToolbar({
          editor,
          view: editor.view,
          state: editor.state,
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        }),
      ).toBe(true);

      // AllSelection over text MUST still show formatting toolbar.
      editor.view.dispatch(editor.state.tr.setSelection(new AllSelection(editor.state.doc)));
      expect(
        shouldShowSelectionToolbar({
          editor,
          view: editor.view,
          state: editor.state,
          from: editor.state.selection.from,
          to: editor.state.selection.to,
        }),
      ).toBe(true);
    } finally {
      editor.destroy();
      host.remove();
    }
  });
});
