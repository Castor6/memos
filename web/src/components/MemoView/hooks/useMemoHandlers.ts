import { useCallback } from "react";
import { useInstance } from "@/contexts/InstanceContext";
import type { PreviewMediaItem } from "@/utils/media-item";

interface UseMemoHandlersOptions {
  readonly: boolean;
  openEditor: () => void;
  openPreview: (items: string | string[] | PreviewMediaItem[], index?: number) => void;
}

export const useMemoHandlers = (options: UseMemoHandlersOptions) => {
  const { readonly, openEditor, openPreview } = options;
  const { memoRelatedSetting } = useInstance();

  const handleMemoContentClick = useCallback(
    (e: React.MouseEvent) => {
      // MemoContent reports this on mouseup: ignore secondary buttons, macOS Ctrl+click menus and drag-selection releases.
      if (e.button !== 0 || e.ctrlKey) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const targetEl = e.target as HTMLElement;
      if (targetEl.tagName === "IMG") {
        const linkElement = targetEl.closest("a");
        if (linkElement) return; // If image is inside a link, don't show preview
        const imgUrl = targetEl.getAttribute("src");
        if (imgUrl) openPreview(imgUrl);
      }
    },
    [openPreview],
  );

  const handleMemoContentDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      openEditor();
    },
    [openEditor],
  );

  return {
    handleMemoContentClick,
    handleMemoContentDoubleClick: !readonly && memoRelatedSetting.enableDoubleClickEdit ? handleMemoContentDoubleClick : undefined,
  };
};
