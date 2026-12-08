import { useCallback } from "react";
import { useInstance } from "@/contexts/InstanceContext";
import { resolveClickedImagePreview } from "@/lib/memo-preview-images";
import type { Attachment } from "@/types/proto/api/v1/attachment_service_pb";
import type { PreviewMediaItem } from "@/utils/media-item";

interface UseMemoHandlersOptions {
  readonly: boolean;
  openEditor: () => void;
  openPreview: (items: string | string[] | PreviewMediaItem[], index?: number) => void;
  getPreviewImages?: () => PreviewMediaItem[];
  attachments?: readonly Attachment[];
}

export const useMemoHandlers = (options: UseMemoHandlersOptions) => {
  const { readonly, openEditor, openPreview, getPreviewImages, attachments } = options;
  const { memoRelatedSetting } = useInstance();

  const handleMemoContentClick = useCallback(
    (e: React.MouseEvent) => {
      // MemoContent reports this on mouseup: ignore secondary buttons, macOS Ctrl+click menus and drag-selection releases.
      if (e.button !== 0 || e.ctrlKey) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) return;
      const targetEl = e.target;
      if (targetEl instanceof HTMLImageElement) {
        const linkElement = targetEl.closest("a");
        if (linkElement) return; // If image is inside a link, don't show preview
        const container = e.currentTarget instanceof Element ? e.currentTarget : targetEl.closest("[data-memo-content]");
        const resolved = resolveClickedImagePreview(targetEl, container, getPreviewImages?.(), attachments);
        if (resolved) openPreview(resolved.items, resolved.index);
      }
    },
    [attachments, getPreviewImages, openPreview],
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
