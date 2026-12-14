import type { Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { CopyIcon, ScissorsIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { serializeEditorSelectionForClipboard } from "@/lib/memo-clipboard";

type ImageAction = "copy" | "cut" | "delete";
type ImageTarget = { selection: NodeSelection; anchor: { getBoundingClientRect: () => DOMRect } };

function isEditorImage(target: EventTarget | null): target is HTMLImageElement {
  return target instanceof HTMLImageElement && target.matches('.rich-media[data-media-kind="image"] > img[src]') && !target.closest("a");
}

function bindImageMenu(editor: Editor, setTarget: (target: ImageTarget | null) => void) {
  if (editor.isDestroyed) return;
  const { view } = editor;
  const root = view.dom;
  const open = (image: HTMLImageElement, anchor: ImageTarget["anchor"]) => {
    if (!editor.isEditable || !root.contains(image)) return;
    const pos = view.posAtDOM(image, 0);
    if (view.state.doc.nodeAt(pos)?.type.name !== "image") return;
    const selection = NodeSelection.create(view.state.doc, pos);
    view.dispatch(view.state.tr.setSelection(selection));
    setTarget({ selection, anchor });
  };
  const contextMenu = (event: MouseEvent) => {
    if (!isEditorImage(event.target) || !editor.isEditable) return;
    // A native long press may also emit contextmenu, sometimes without a pointer type.
    const pointer = "pointerType" in event && event.pointerType;
    if (pointer === "touch" || (!pointer && window.matchMedia("(pointer: coarse)").matches)) return;
    event.preventDefault();
    const { clientX: x, clientY: y } = event;
    open(event.target, { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) });
  };
  // Moving focus back to the trigger dismisses the menu before click fires.
  let dismissing: HTMLButtonElement | null = null;
  const pointerDown = (event: PointerEvent) => {
    const button = event.target;
    dismissing = button instanceof HTMLButtonElement && button.matches('.rich-image-actions[aria-expanded="true"]') ? button : null;
  };
  const click = (event: MouseEvent) => {
    const button = event.target;
    if (!(button instanceof HTMLButtonElement) || !button.matches(".rich-image-actions")) return;
    if (button === dismissing && event.detail > 0) return;
    const image = button.previousElementSibling;
    if (isEditorImage(image)) open(image, button);
  };

  root.addEventListener("contextmenu", contextMenu);
  root.addEventListener("pointerdown", pointerDown);
  root.addEventListener("click", click);
  return () => {
    root.removeEventListener("contextmenu", contextMenu);
    root.removeEventListener("pointerdown", pointerDown);
    root.removeEventListener("click", click);
  };
}

export default function ImageMenu({ editor }: { editor: Editor }) {
  const [target, setTarget] = useState<ImageTarget | null>(null);
  useEffect(() => bindImageMenu(editor, setTarget), [editor]);

  const button = target?.anchor instanceof HTMLButtonElement ? target.anchor : null;
  useEffect(() => {
    if (!button) return;
    button.setAttribute("aria-expanded", "true");
    return () => button.setAttribute("aria-expanded", "false");
  }, [button]);

  if (!target) return null;
  const { selection, anchor } = target;
  const isCurrent = () => !editor.isDestroyed && editor.isEditable && editor.state.selection === selection;
  const close = (action?: ImageAction) => {
    setTarget((current) => (current === target ? null : current));
    if (!isCurrent()) return;
    const { view } = editor;
    if (action === "cut" || action === "delete") {
      view.dispatch(view.state.tr.deleteSelection().setMeta("uiEvent", action));
    } else {
      const caret =
        Selection.findFrom(selection.$to, 1, true) ?? Selection.findFrom(selection.$from, -1, true) ?? new GapCursor(selection.$to);
      view.dispatch(view.state.tr.setSelection(caret));
    }
    // Keep desktop undo/paste available without summoning the mobile keyboard on dismissal.
    if (action && !button) view.focus();
  };
  const run = async (action: ImageAction) => {
    if (!isCurrent()) return close();
    if (action !== "delete") {
      if (selection.node.attrs.src.startsWith("blob:")) {
        toast.error("请等待图片上传完成");
        return close();
      }
      const payload = serializeEditorSelectionForClipboard(editor.view);
      if (!payload) return close();
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([payload.html], { type: "text/html" }),
            "text/plain": new Blob([payload.text], { type: "text/plain" }),
          }),
        ]);
      } catch {
        toast.error("写入剪贴板失败，原图已保留");
        return close();
      }
    }
    // The user may have dismissed the menu or moved the caret during a permission prompt.
    close(action);
  };

  return (
    <DropdownMenu open onOpenChange={(open) => !open && close()}>
      <DropdownMenuContent
        aria-label="图片操作"
        anchor={anchor}
        align={button ? "end" : "start"}
        arrowPadding={0}
        side="bottom"
        sideOffset={0}
        finalFocus={false}
        className="pointer-coarse:[&_[role=menuitem]]:min-h-11"
        onKeyDown={(event) => {
          const key = event.key.toLowerCase();
          if ((event.metaKey || event.ctrlKey) && (key === "c" || key === "x")) {
            event.preventDefault();
            void run(key === "c" ? "copy" : "cut");
          } else if (key === "delete" || key === "backspace") {
            event.preventDefault();
            void run("delete");
          }
        }}
      >
        <DropdownMenuItem closeOnClick={false} onClick={() => void run("copy")}>
          <CopyIcon /> 复制
        </DropdownMenuItem>
        <DropdownMenuItem closeOnClick={false} onClick={() => void run("cut")}>
          <ScissorsIcon /> 剪切
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" closeOnClick={false} onClick={() => void run("delete")}>
          <Trash2Icon /> 删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
