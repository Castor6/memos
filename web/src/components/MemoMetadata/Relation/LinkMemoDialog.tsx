import { timestampDate } from "@bufbuild/protobuf/wkt";
import { LinkIcon } from "lucide-react";
import MemoContentMask from "@/components/MemoContentMask";
import { MemoPreview } from "@/components/MemoPreview";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { VisuallyHidden } from "@/components/ui/visually-hidden";
import { useMemoPrivacy } from "@/contexts/PrivateMemoVisibilityContext";
import { cn } from "@/lib/utils";
import type { Memo } from "@/types/proto/api/v1/memo_service_pb";
import { useTranslate } from "@/utils/i18n";

interface LinkMemoDialogProps {
  open: boolean;
  isTodo?: boolean;
  onOpenChange: (open: boolean) => void;
  searchText: string;
  onSearchChange: (text: string) => void;
  filteredMemos: Memo[];
  isFetching: boolean;
  onSelectMemo: (memo: Memo) => void;
  isAlreadyLinked: (memoName: string) => boolean;
}

function ReferenceOption({
  memo,
  alreadyLinked,
  onSelectMemo,
}: {
  memo: Memo;
  alreadyLinked: boolean;
  onSelectMemo: (memo: Memo) => void;
}) {
  const t = useTranslate();
  const { hidden, reveal } = useMemoPrivacy(memo);
  return (
    <div
      className={cn(
        "flex items-start border-b border-border last:border-b-0 px-3 py-2.5 transition-colors",
        alreadyLinked ? "opacity-40" : !hidden && "cursor-pointer hover:bg-accent/50",
      )}
      onClick={alreadyLinked || hidden ? undefined : () => onSelectMemo(memo)}
    >
      <div className="w-full flex flex-col gap-1">
        <div className="flex items-center gap-1.5 text-sm text-muted-foreground select-none">
          {alreadyLinked && <LinkIcon className="w-3 h-3 shrink-0" />}
          {memo.isTodo && <span>{t("memo.to-do")}</span>}
          <span>{memo.createTime && timestampDate(memo.createTime).toLocaleString()}</span>
        </div>
        <MemoContentMask hidden={hidden} onReveal={reveal} label={t("memo.mcp-privacy.show-content")}>
          <MemoPreview name={memo.name} content={memo.content} attachments={memo.attachments} showMemoId />
        </MemoContentMask>
      </div>
    </div>
  );
}

export const LinkMemoDialog = ({
  open,
  isTodo,
  onOpenChange,
  searchText,
  onSearchChange,
  filteredMemos,
  isFetching,
  onSelectMemo,
  isAlreadyLinked,
}: LinkMemoDialogProps) => {
  const t = useTranslate();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[min(28rem,calc(100vw-2rem))] p-0!" showCloseButton={false}>
        <VisuallyHidden>
          <DialogClose />
        </VisuallyHidden>
        <VisuallyHidden>
          <DialogTitle>{t(isTodo ? "editor.insert-menu.link-memo" : "editor.insert-menu.link-memo-or-todo")}</DialogTitle>
        </VisuallyHidden>
        <VisuallyHidden>
          <DialogDescription>{t("reference.search-placeholder")}</DialogDescription>
        </VisuallyHidden>
        <div className="flex flex-col">
          <div className="p-3">
            <Input
              placeholder={t("reference.search-placeholder")}
              value={searchText}
              onChange={(e) => onSearchChange(e.target.value)}
              className="!text-sm h-9"
              autoFocus
            />
          </div>
          <div className="border-t border-border" />
          <div className="max-h-[320px] overflow-y-auto">
            {filteredMemos.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                {isFetching ? "Loading..." : t("reference.no-memos-found")}
              </div>
            ) : (
              filteredMemos.map((memo) => (
                <ReferenceOption key={memo.name} memo={memo} alreadyLinked={isAlreadyLinked(memo.name)} onSelectMemo={onSelectMemo} />
              ))
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
