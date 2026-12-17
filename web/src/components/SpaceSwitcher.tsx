import { CheckIcon, ChevronDownIcon, MoreHorizontalIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { v7 as uuidv7, validate, version } from "uuid";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import { fetchUserSpaces, useUpdateUserGeneralSetting } from "@/hooks/useUserQueries";
import { getActiveSpace, switchSpace } from "@/lib/personal-space";
import { cn } from "@/lib/utils";

const row = "flex min-h-10 items-center gap-2 rounded-lg py-2 pl-2 text-left text-sm md:min-h-9";

interface SpaceDraft {
  // An absent ID creates a space. The empty ID edits the default space.
  id?: string;
  name: string;
}

interface SpaceMenu {
  id: string;
  anchor?: { getBoundingClientRect: () => DOMRect };
}

const spaceLabels = (spaces: Record<string, string>): Record<string, string> => ({ "": "个人", ...spaces });

function orderedSpaces(labels: Record<string, string>) {
  // The default ID is empty. Older IDs have no creation time, so keep them in stable ID order before UUIDv7 spaces.
  const legacy: string[] = [];
  const timed: string[] = [];
  for (const id of Object.keys(labels)) {
    if (validate(id) && version(id) === 7) timed.push(id);
    else legacy.push(id);
  }
  return [...legacy.sort(), ...timed.sort()].map((id) => [id, labels[id]] as const);
}

const nameTaken = (labels: Record<string, string>, name: string, editingId?: string) =>
  !!name && Object.entries(labels).some(([id, label]) => id !== editingId && label.trim() === name);

export default function SpaceSwitcher() {
  const { currentUser, userGeneralSetting, isInitialized, refetchSettings } = useAuth();
  const update = useUpdateUserGeneralSetting(currentUser?.name);
  const renameButton = useRef<HTMLButtonElement | null>(null);
  const returnFocus = useRef<HTMLButtonElement | "new" | null>(null);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<SpaceMenu>();
  const [draft, setDraft] = useState<SpaceDraft>();
  const [saving, setSaving] = useState(false);
  if (!currentUser || !isInitialized) return null;

  const active = getActiveSpace();
  const labels = spaceLabels(userGeneralSetting?.spaces ?? {});
  const title = labels[active] ?? labels[""];
  const editingId = draft?.id;
  const renaming = editingId !== undefined;
  const name = draft?.name.trim() ?? "";
  const duplicate = nameTaken(labels, name, editingId);
  const canSave = !!name && !duplicate && !saving && (!renaming || labels[editingId] !== name);
  const closeEditor = () => {
    returnFocus.current = renameButton.current ?? "new";
    setDraft(undefined);
  };
  // Restore focus as soon as the form is replaced, before the popover takes it back.
  const restoreEditorFocus = (addButton: HTMLButtonElement | null) => {
    if (!addButton || !returnFocus.current) return;
    (returnFocus.current === "new" ? addButton : returnFocus.current).focus();
    returnFocus.current = null;
  };
  const saveSpace = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const spaces = await fetchUserSpaces(currentUser.name);
      if (nameTaken(spaceLabels(spaces), name, editingId)) {
        toast.error("空间名称已存在");
        return;
      }
      const id = editingId ?? uuidv7();
      await update.mutateAsync({
        generalSetting: { spaces: { ...spaces, [id]: name } },
        updateMask: ["spaces"],
      });
      if (!renaming) {
        switchSpace(id);
        return;
      }
      try {
        await refetchSettings();
      } catch {
        toast.error("名称已保存，请刷新页面查看");
      }
      closeEditor();
    } catch {
      toast.error(renaming ? "重命名失败，请重试" : "创建空间失败，请重试");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Popover
      modal
      open={open}
      onOpenChange={(next, details) => {
        if (saving) return details.cancel();
        if (draft && details.reason === "escape-key") {
          details.cancel();
          if (!details.event.isComposing && details.event.keyCode !== 229) closeEditor();
          return;
        }
        setMenu(undefined);
        setDraft(undefined);
        setOpen(next);
      }}
    >
      <PopoverTrigger
        aria-label={`切换空间，当前为${title}`}
        title={title}
        className="flex h-10 min-w-0 max-w-36 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground data-popup-open:bg-muted md:h-8"
      >
        <span className="truncate">{title}</span>
        <ChevronDownIcon className="size-4 shrink-0" />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="切换空间" className="flex max-h-(--available-height) w-38 flex-col rounded-xl p-1.5">
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {orderedSpaces(labels).map(([id, label]) => (
            <div
              key={id}
              className="group/space flex items-center rounded-lg hover:bg-accent"
              onContextMenu={(event) => {
                if (saving || !event.currentTarget.contains(event.target as Node)) return;
                event.preventDefault();
                event.stopPropagation();
                const point = new DOMRect(event.clientX, event.clientY, 0, 0);
                setMenu({ id, anchor: { getBoundingClientRect: () => point } });
              }}
            >
              <button
                type="button"
                aria-pressed={id === active}
                disabled={saving}
                className={cn(row, "min-w-0 flex-1 aria-pressed:font-medium aria-pressed:text-primary")}
                onClick={() => {
                  setOpen(false);
                  setMenu(undefined);
                  setDraft(undefined);
                  if (id !== active) switchSpace(id);
                }}
              >
                <span className="size-4 shrink-0">{id === active && <CheckIcon className="size-4" />}</span>
                <span className="wrap-anywhere">{label}</span>
              </button>
              <DropdownMenu
                open={menu?.id === id}
                onOpenChange={(next) => setMenu((current) => (next ? { id } : current?.id === id ? undefined : current))}
              >
                <DropdownMenuTrigger
                  aria-label={`空间 ${label} 的更多操作`}
                  disabled={saving}
                  className={cn(
                    "grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground hover:text-foreground md:size-7",
                    "md:pointer-fine:opacity-0 md:pointer-fine:group-hover/space:opacity-100 md:pointer-fine:focus-visible:opacity-100 md:pointer-fine:data-popup-open:opacity-100",
                  )}
                  ref={editingId === id ? renameButton : undefined}
                >
                  <MoreHorizontalIcon className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  anchor={menu?.id === id ? menu.anchor : undefined}
                  align={menu?.id === id && menu.anchor ? "start" : "end"}
                  finalFocus={editingId === id ? false : undefined}
                >
                  <DropdownMenuItem className="pointer-coarse:min-h-11" onClick={() => setDraft({ id, name: label })}>
                    <PencilIcon className="size-4" />
                    重命名
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
        <div className="my-1 h-px shrink-0 bg-border" />
        {draft === undefined ? (
          <button
            type="button"
            ref={restoreEditorFocus}
            className={cn(row, "w-full hover:bg-accent")}
            onClick={() => setDraft({ name: "" })}
          >
            <PlusIcon className="size-4 text-muted-foreground" />
            新建空间
          </button>
        ) : (
          <form
            key={draft.id}
            className="flex shrink-0 flex-col gap-2 p-1"
            onSubmit={(event) => {
              event.preventDefault();
              void saveSpace();
            }}
          >
            <Input
              autoFocus
              aria-label="空间名称"
              aria-invalid={duplicate}
              placeholder="输入空间名称"
              className="h-9 px-2 focus:border-primary focus:outline-none md:h-8"
              maxLength={100}
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              readOnly={saving}
            />
            {duplicate && (
              <span role="alert" className="text-xs text-destructive">
                空间名称已存在
              </span>
            )}
            <div className="flex justify-end gap-1.5">
              <Button type="button" variant="ghost" onClick={closeEditor} disabled={saving}>
                取消
              </Button>
              <Button type="submit" className="px-2.5" disabled={!canSave}>
                {renaming ? (saving ? "保存中" : "保存") : saving ? "创建中" : "创建"}
              </Button>
            </div>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}
