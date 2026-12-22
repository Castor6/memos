import { uniqBy } from "lodash-es";
import { FileIcon, ImageIcon, LinkIcon, LoaderIcon, MapPinIcon, MicIcon, PlusIcon } from "lucide-react";
import { type RefObject, useCallback, useRef, useState } from "react";
import { LinkMemoDialog, LocationDialog } from "@/components/MemoMetadata";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { MemoRelation } from "@/types/proto/api/v1/memo_service_pb";
import { useTranslate } from "@/utils/i18n";
import { useFileUpload, useLinkMemo } from "../hooks";
import { useEditorContext, useEditorSelector } from "../state";
import type { InsertMenuProps } from "../types";
import type { LocalFile } from "../types/attachment";
import type { EditorController } from "../types/editorController";
import { TOOL_TRIGGER } from "./CommandMenu";
import { LinkEditorDialog } from "./LinkEditorDialog";

const InsertMenu = (props: InsertMenuProps & { controllerRef: RefObject<EditorController | null>; compact?: boolean }) => {
  const t = useTranslate();
  const { actions, dispatch } = useEditorContext();
  const isTodo = useEditorSelector((s) => s.metadata.isTodo);
  const sourceVisibility = useEditorSelector((s) => s.metadata.visibility);
  const relations = useEditorSelector((s) => s.metadata.relations);
  const locationsReadonly = useEditorSelector((s) => s.metadata.locationsReadonly);
  const locations = useEditorSelector((s) => s.metadata.locations);

  const activeAction = useRef<string | undefined>(undefined);
  const [urlDialogOpen, setURLDialogOpen] = useState(false);
  const controller = props.controllerRef.current?.formatting;
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);

  const { fileInputRef, selectingFlag, handleFileInputChange, handleUploadClick } = useFileUpload((newFiles: LocalFile[]) => {
    newFiles.forEach((file) => dispatch(actions.addLocalFile(file)));
  });

  const linkMemo = useLinkMemo({
    isOpen: linkDialogOpen,
    isTodo,
    sourceVisibility,
    isComment: props.isComment,
    currentMemoName: props.memoName,
    existingRelations: relations,
    onAddRelation: (relation: MemoRelation) => {
      dispatch(actions.setMetadata({ relations: uniqBy([...relations, relation], (r) => r.relatedMemo?.name) }));
      if (relation.relatedMemo) {
        props.controllerRef.current?.formatting?.restoreSelection?.();
        props.onInsertReference?.(relation.relatedMemo);
      }
      setLinkDialogOpen(false);
    },
  });

  const isUploading = selectingFlag || props.isUploading;

  const handleOpenLinkDialog = useCallback(() => {
    setLinkDialogOpen(true);
  }, []);

  const handleMediaUploadClick = useCallback(() => {
    handleUploadClick("image/*,video/*");
  }, [handleUploadClick]);

  const handleFileUploadClick = useCallback(() => {
    handleUploadClick();
  }, [handleUploadClick]);

  // Insert actions (add content).
  const insertItems = [
    { key: "media", label: t("attachment-library.tabs.media"), icon: ImageIcon, onClick: handleMediaUploadClick },
    { key: "location", label: t("editor.insert-menu.add-location"), icon: MapPinIcon, onClick: () => setLocationDialogOpen(true) },
    { key: "url", label: "链接", icon: LinkIcon, onClick: () => setURLDialogOpen(true) },
    { key: "audio", label: t("editor.audio-recorder.trigger"), icon: MicIcon, onClick: props.onAudioRecorderClick },
    { key: "file", label: t("common.file"), icon: FileIcon, onClick: handleFileUploadClick },
    {
      key: "link",
      label: t(isTodo ? "editor.insert-menu.link-memo" : "editor.insert-menu.link-memo-or-todo"),
      icon: LinkIcon,
      onClick: handleOpenLinkDialog,
    },
  ];

  return (
    <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            activeAction.current = undefined;
            controller?.captureSelection?.();
          } else if (!activeAction.current) {
            controller?.restoreSelection?.();
          }
        }}
      >
        <DropdownMenuTrigger className={TOOL_TRIGGER} disabled={isUploading} aria-label="插入内容" title="插入内容">
          {isUploading ? <LoaderIcon className="size-4 animate-spin" /> : <PlusIcon className="size-4" />}
          <span className={props.compact ? "sr-only" : ""}>插入</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          finalFocus={() => {
            if (!activeAction.current) props.controllerRef.current?.focus();
            return false;
          }}
        >
          {insertItems.map((item) => (
            <DropdownMenuItem
              className="min-h-11"
              key={item.key}
              onClick={() => {
                activeAction.current = item.key;
                // Only text-insertion dialogs need to retain the mapped selection.
                if (item.key !== "url" && item.key !== "link") controller?.restoreSelection?.();
                item.onClick?.();
              }}
              disabled={item.key === "location" && (locationsReadonly || locations.length >= 100)}
            >
              <item.icon className="w-4 h-4" />
              {item.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <LinkEditorDialog
        onReturnFocus={() => props.controllerRef.current?.focus()}
        open={urlDialogOpen}
        onOpenChange={setURLDialogOpen}
        controller={controller}
      />

      {/* Hidden file input */}
      <input
        className="hidden"
        ref={fileInputRef}
        disabled={isUploading}
        onChange={handleFileInputChange}
        type="file"
        multiple={true}
        accept="*"
      />

      <LinkMemoDialog
        open={linkDialogOpen}
        isTodo={isTodo}
        onOpenChange={(open) => {
          if (!open) {
            controller?.restoreSelection?.();
            props.controllerRef.current?.focus();
          }
          setLinkDialogOpen(open);
        }}
        searchText={linkMemo.searchText}
        onSearchChange={linkMemo.setSearchText}
        filteredMemos={linkMemo.filteredMemos}
        isFetching={linkMemo.isFetching}
        onSelectMemo={linkMemo.addMemoRelation}
        isAlreadyLinked={linkMemo.isAlreadyLinked}
      />

      {locationDialogOpen && (
        <LocationDialog
          locations={locations}
          onClose={() => setLocationDialogOpen(false)}
          onConfirm={(location) => dispatch(actions.setMetadata({ locations: [...locations, location] }))}
        />
      )}
    </>
  );
};

export default InsertMenu;
