import type { Editor } from "@tiptap/core";
import { GapCursor } from "@tiptap/pm/gapcursor";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { CopyIcon, ScissorsIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { serializeEditorSelectionForClipboard } from "@/lib/memo-clipboard";

type ImageAction = "copy" | "cut" | "delete";
type ImageTarget = { selection: NodeSelection; touch: boolean; anchor: { getBoundingClientRect: () => DOMRect } };

function isEditorImage(target: EventTarget | null): target is HTMLImageElement {
  return target instanceof HTMLImageElement && target.matches('.rich-media[data-media-kind="image"] > img[src]') && !target.closest("a");
}

function bindImageMenu(editor: Editor, setTarget: (target: ImageTarget | null) => void) {
  if (editor.isDestroyed) return;
  const { view } = editor;
  const root = view.dom;
  let press: { x: number; y: number; timer: number; opened: boolean } | undefined;

  const open = (image: HTMLImageElement, x: number, y: number) => {
    if (!editor.isEditable || !root.contains(image)) return;
    const pos = view.posAtDOM(image, 0);
    if (view.state.doc.nodeAt(pos)?.type.name !== "image") return;
    const selection = NodeSelection.create(view.state.doc, pos);
    view.dispatch(view.state.tr.setSelection(selection));
    setTarget({ selection, touch: Boolean(press), anchor: { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) } });
  };
  const contextMenu = (event: MouseEvent) => {
    if (!isEditorImage(event.target) || !editor.isEditable) return;
    event.preventDefault();
    // Some touch browsers also dispatch a native contextmenu during the press.
    if (!press) open(event.target, event.clientX, event.clientY);
  };
  const cancel = () => {
    if (press) window.clearTimeout(press.timer);
    press = undefined;
  };
  const touchStart = (event: TouchEvent) => {
    cancel();
    const image = event.target;
    if (event.touches.length !== 1 || !isEditorImage(image)) return;
    const { clientX: x, clientY: y } = event.touches[0];
    const timer = window.setTimeout(() => {
      if (!press) return;
      press.opened = true;
      open(image, x, y);
    }, 450);
    press = { x, y, timer, opened: false };
  };
  const touchMove = (event: TouchEvent) => {
    if (!press || press.opened) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > 10) cancel();
  };
  const touchEnd = (event: TouchEvent) => {
    // Suppress the compatibility click that would also open the image preview.
    if (press?.opened && event.cancelable) event.preventDefault();
    cancel();
  };

  root.addEventListener("contextmenu", contextMenu);
  root.addEventListener("touchstart", touchStart, { passive: true });
  root.addEventListener("touchmove", touchMove, { passive: true });
  root.addEventListener("touchend", touchEnd, { passive: false });
  root.addEventListener("touchcancel", cancel);
  return () => {
    cancel();
    root.removeEventListener("contextmenu", contextMenu);
    root.removeEventListener("touchstart", touchStart);
    root.removeEventListener("touchmove", touchMove);
    root.removeEventListener("touchend", touchEnd);
    root.removeEventListener("touchcancel", cancel);
  };
}

export default function ImageMenu({ editor }: { editor: Editor }) {
  const [target, setTarget] = useState<ImageTarget | null>(null);
  useEffect(() => bindImageMenu(editor, setTarget), [editor]);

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
    if (action && !target.touch) view.focus();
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
        align="start"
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
