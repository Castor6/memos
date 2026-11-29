import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BookmarkMinusIcon,
  BookmarkPlusIcon,
  CheckCheckIcon,
  CopyIcon,
  DownloadIcon,
  Edit3Icon,
  FileTextIcon,
  FoldVerticalIcon,
  LinkIcon,
  ListChecksIcon,
  ListRestartIcon,
  MoreVerticalIcon,
  ShieldOffIcon,
  TrashIcon,
  UnfoldVerticalIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadMemoMarkdown, exportMemoMarkdown, memoExportFilename } from "@/lib/memo-export";
import { State } from "@/types/proto/api/v1/common_pb";
import { useTranslate } from "@/utils/i18n";
import { useMemoActionHandlers } from "./hooks";
import type { MemoActionMenuProps } from "./types";

import { useMemoPdfExport } from "./useMemoPdfExport";

const MemoActionMenu = (props: MemoActionMenuProps) => {
  const { memo, readonly, contextMenuPosition, onContextMenuClose } = props;
  const t = useTranslate();

  // Dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const { exporting, download } = useMemoPdfExport(memo);
  const [menuOpen, setMenuOpen] = useState(false);
  const [closingContextMenuPosition, setClosingContextMenuPosition] = useState<MemoActionMenuProps["contextMenuPosition"]>(null);
  const anchorPosition = contextMenuPosition ?? closingContextMenuPosition;
  const contextAnchor = useMemo(
    () =>
      anchorPosition
        ? {
            getBoundingClientRect: () => DOMRect.fromRect({ x: anchorPosition.x, y: anchorPosition.y, width: 0, height: 0 }),
          }
        : undefined,
    [anchorPosition],
  );

  // Derived state
  const isComment = Boolean(memo.parent);
  const isArchived = memo.state === State.ARCHIVED;
  const canMutateTasks = !readonly && !isArchived && Boolean(memo.property?.hasTaskList);
  const hasOpenTasks = Boolean(memo.property?.hasIncompleteTasks);

  // Action handlers
  const {
    handleTogglePinMemoBtnClick,
    handleToggleMcpHidden,
    handleToggleDefaultExpanded,
    handleEditMemoClick,
    handleToggleMemoStatusClick,
    handleCopyLink,
    handleCopyContent,
    handleCheckAllTaskListItemsClick,
    handleUncheckAllTaskListItemsClick,
    handleDeleteMemoClick,
    confirmDeleteMemo,
  } = useMemoActionHandlers({
    memo,
    onEdit: props.onEdit,
    setDeleteDialogOpen,
  });

  return (
    <DropdownMenu
      open={Boolean(contextMenuPosition) || menuOpen}
      onOpenChange={(open) => {
        setMenuOpen(open);
        // Keep the pointer anchor while the closed popup finishes its exit animation.
        if (open) setClosingContextMenuPosition(null);
        else if (contextMenuPosition) setClosingContextMenuPosition(contextMenuPosition);
        if (!open) onContextMenuClose?.();
      }}
      onOpenChangeComplete={(open) => {
        if (!open) setClosingContextMenuPosition(null);
      }}
    >
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-4" aria-label="笔记操作" />}>
        <MoreVerticalIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent anchor={contextAnchor} align={contextAnchor ? "start" : "end"} sideOffset={2}>
        {/* Edit actions (non-readonly, non-archived) */}
        {!readonly && !isArchived && (
          <>
            {!isComment && (
              <DropdownMenuItem onClick={handleTogglePinMemoBtnClick}>
                {memo.pinned ? <BookmarkMinusIcon className="w-4 h-auto" /> : <BookmarkPlusIcon className="w-4 h-auto" />}
                {memo.pinned ? t("common.unpin") : t("common.pin")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={handleEditMemoClick}>
              <Edit3Icon className="w-4 h-auto" />
              {t("common.edit")}
            </DropdownMenuItem>
          </>
        )}

        {/* Copy submenu (non-archived) */}
        {!isArchived && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <CopyIcon className="w-4 h-auto" />
              {t("common.copy")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={handleCopyLink}>
                <LinkIcon className="w-4 h-auto" />
                {t("memo.copy-link")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleCopyContent}>
                <FileTextIcon className="w-4 h-auto" />
                {t("memo.copy-content")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <DownloadIcon className="size-4" />
            导出
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem
              onClick={() =>
                downloadMemoMarkdown(
                  exportMemoMarkdown(memo.content, window.location.origin),
                  memoExportFilename(memo.name, memo.property?.title || "", "md"),
                )
              }
            >
              Markdown (.md)
            </DropdownMenuItem>
            <DropdownMenuItem disabled={exporting} onClick={() => void download()}>
              {exporting ? "正在生成 PDF…" : "PDF (.pdf)"}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        {/* Task submenu (writable task memos) */}
        {canMutateTasks && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ListChecksIcon className="w-4 h-auto" />
              {t("memo.task-actions.title")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem disabled={!hasOpenTasks} onClick={handleCheckAllTaskListItemsClick}>
                <CheckCheckIcon className="w-4 h-auto" />
                {t("memo.task-actions.check-all")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleUncheckAllTaskListItemsClick}>
                <ListRestartIcon className="w-4 h-auto" />
                {t("memo.task-actions.uncheck-all")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}

        {/* Write actions (non-readonly) */}
        {!readonly && (
          <>
            <DropdownMenuItem onClick={handleToggleMcpHidden}>
              <ShieldOffIcon className="size-4" />
              {t(memo.mcpHidden ? "memo.mcp-privacy.disable" : "memo.mcp-privacy.enable")}
            </DropdownMenuItem>
            {!isComment && !isArchived && (
              <DropdownMenuItem onClick={handleToggleDefaultExpanded}>
                {memo.defaultExpanded ? <FoldVerticalIcon className="size-4" /> : <UnfoldVerticalIcon className="size-4" />}
                {t(memo.defaultExpanded ? "memo.default-expand.disable" : "memo.default-expand.enable")}
              </DropdownMenuItem>
            )}
            {/* Archive/Restore (non-comment) */}
            {!isComment && (
              <DropdownMenuItem onClick={handleToggleMemoStatusClick}>
                {isArchived ? <ArchiveRestoreIcon className="w-4 h-auto" /> : <ArchiveIcon className="w-4 h-auto" />}
                {isArchived ? t("common.restore") : t("common.archive")}
              </DropdownMenuItem>
            )}

            {/* Delete */}
            <DropdownMenuItem onClick={handleDeleteMemoClick}>
              <TrashIcon className="w-4 h-auto" />
              {t("common.delete")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        title={t("memo.delete-confirm")}
        confirmLabel={t("common.delete")}
        description={t("memo.delete-confirm-description")}
        cancelLabel={t("common.cancel")}
        onConfirm={confirmDeleteMemo}
        confirmVariant="destructive"
      />
    </DropdownMenu>
  );
};

export default MemoActionMenu;
