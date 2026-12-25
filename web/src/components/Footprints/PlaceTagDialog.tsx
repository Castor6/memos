import { isEqual } from "lodash-es";
import { CheckIcon, MapPinIcon, PaletteIcon, PencilIcon, PlusIcon } from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { type PlaceTag, usePlaceTags } from "@/hooks/usePlaceTags";
import { placeAnchor } from "@/lib/footprints";
import { placeIconText } from "@/lib/place-icon";
import { isTagImage } from "@/lib/tag-image";
import { cn } from "@/lib/utils";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";
import { generateUUID } from "@/utils/uuid";
import { PlaceIconPicker, rememberPlaceIcons } from "./PlaceIconPicker";
import { PlaceTagIcon } from "./PlaceTagIcon";

const colors = ["#EA7624", "#15966E", "#3578D6", "#DB5488", "#8857CD", "#CC4545", "#AB7B1B", "#0789A1", "#58667C"];

export function PlaceTagChip({ tag }: { tag: PlaceTag }) {
  return (
    <span
      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-full px-2 py-1 text-xs font-medium"
      style={{ backgroundColor: `${tag.color}22`, color: `color-mix(in srgb, ${tag.color} 55%, var(--foreground))` }}
    >
      <PlaceTagIcon tag={tag} size={14} />
      <span className="truncate">{tag.name}</span>
    </span>
  );
}

interface TagFormProps {
  tag: PlaceTag;
  tags: PlaceTag[];
  recentKey: string;
  onApply: (tag: PlaceTag) => void;
  onCancel: () => void;
}

function TagForm({ tag, tags, recentKey, onApply, onCancel }: TagFormProps) {
  const [draft, setDraft] = useState(tag);
  const [invalidEmoji, setInvalidEmoji] = useState<string>();
  const [cropping, setCropping] = useState(false);
  const changeIcon = useCallback((icon: string) => setDraft((prev) => ({ ...prev, icon })), []);
  const name = draft.name.trim();
  const duplicate = tags.some((item) => item.id !== tag.id && item.name.toLowerCase() === name.toLowerCase());
  const tooLong = Array.from(name).length > 24;
  const validIcon = !!draft.icon && (!draft.icon.includes(":") || !!placeIconText(draft.icon) || isTagImage(draft.icon));
  const valid = name && !duplicate && !tooLong && validIcon && invalidEmoji === undefined && !cropping;
  return (
    <form
      className="flex flex-col gap-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (valid) onApply({ ...draft, name });
      }}
    >
      <DialogTitle>{tag.id ? "编辑标签" : "新建标签"}</DialogTitle>
      <DialogDescription>{tag.id ? "更改会同步到当前空间所有使用此标签的地点。" : "选择标签在地图上的图标和颜色。"}</DialogDescription>
      <label className="grid gap-2">
        标签名称
        <Input value={draft.name} placeholder="输入标签名称" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
      </label>
      {(duplicate || tooLong) && (
        <p role="alert" className="text-destructive">
          {duplicate ? "标签名称已存在" : "名称最多 24 个字"}
        </p>
      )}
      <PlaceIconPicker
        name={name}
        icon={draft.icon}
        color={draft.color}
        recentKey={recentKey}
        onChange={changeIcon}
        cropping={cropping}
        onCroppingChange={setCropping}
        invalidEmoji={invalidEmoji}
        onInvalidEmoji={setInvalidEmoji}
      />
      <fieldset>
        <legend className="mb-1">颜色</legend>
        <div className="flex flex-wrap items-center justify-between gap-y-1">
          {colors.map((color) => (
            <button
              type="button"
              aria-label={`颜色 ${color}`}
              aria-pressed={draft.color.toUpperCase() === color}
              className="grid h-10 w-8 place-items-center"
              key={color}
              onClick={() => setDraft({ ...draft, color })}
            >
              <span className="grid size-6 place-items-center rounded-full" style={{ backgroundColor: color }}>
                {draft.color.toUpperCase() === color && <CheckIcon className="size-4 text-white" />}
              </span>
            </button>
          ))}
          <label className="relative grid size-8 place-items-center rounded-full border focus-within:ring-2">
            <PaletteIcon className="size-4" />
            <input
              aria-label="自定义颜色"
              type="color"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              value={draft.color}
              onChange={(e) => setDraft({ ...draft, color: e.target.value })}
            />
          </label>
        </div>
      </fieldset>
      <div className="flex items-center gap-2">
        {validIcon ? (
          <PlaceTagChip tag={{ ...draft, name: name || "预览" }} />
        ) : (
          <span className="text-xs text-muted-foreground">请选择图标、Emoji 或图片</span>
        )}
        <Button type="button" className="ml-auto" variant="ghost" onClick={onCancel}>
          返回
        </Button>
        <Button type="submit" disabled={!valid}>
          应用
        </Button>
      </div>
    </form>
  );
}

interface PlaceTagDialogProps {
  location: Location;
  onClose: () => void;
}

export function PlaceTagDialog({ location, onClose }: PlaceTagDialogProps) {
  const { query, save, recentKey } = usePlaceTags();
  const key = placeAnchor(location);
  const [edits, setEdits] = useState<PlaceTag[]>([]);
  const [selection, setSelection] = useState<string[]>();
  const [editing, setEditing] = useState<PlaceTag>();
  const saved = query.data?.tags ?? [];
  const tags = saved
    .map((tag) => edits.find((edit) => edit.id === tag.id) ?? tag)
    .concat(edits.filter((edit) => !saved.some((tag) => tag.id === edit.id)));
  const original = query.data?.byPlace.get(key)?.map(({ id }) => id) ?? [];
  const selected = selection ?? original;
  const changes = edits.filter((edit) => {
    const prev = saved.find((tag) => tag.id === edit.id);
    return !prev || prev.name !== edit.name || prev.color !== edit.color || prev.icon !== edit.icon;
  });
  const assignment = isEqual(selected, original) ? undefined : { placeKey: key, tagIds: selected };

  const apply = (tag: PlaceTag) => {
    const id = tag.id || generateUUID();
    setEdits([...edits.filter((item) => item.id !== id), { ...tag, id }]);
    if (!tag.id) setSelection([...selected, id]);
    setEditing(undefined);
  };

  const submit = () => {
    save.mutate(
      { tags: changes, assignment },
      {
        onSuccess: () => {
          const icons = changes.filter((tag) => saved.find((item) => item.id === tag.id)?.icon !== tag.icon).map((tag) => tag.icon);
          rememberPlaceIcons(recentKey, icons);
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="rounded-2xl data-nested-dialog-open:opacity-0" showCloseButton={!save.isPending}>
        {editing ? (
          <TagForm tag={editing} tags={tags} recentKey={recentKey} onApply={apply} onCancel={() => setEditing(undefined)} />
        ) : (
          <>
            <div className="space-y-2 pr-5">
              <DialogTitle className="truncate leading-normal">{location.placeholder || "未命名地点"} · 地点标签</DialogTitle>
              <DialogDescription>可多选，点图钉设置主标签。保存后同步到当前空间的同一地点。</DialogDescription>
            </div>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {query.isLoading && <p className="text-sm text-muted-foreground">正在加载标签…</p>}
              {!query.data && query.isError && (
                <Button variant="outline" onClick={() => void query.refetch()}>
                  标签加载失败，重试
                </Button>
              )}
              {tags.map((tag) => {
                const checked = selected.includes(tag.id);
                const primary = selected[0] === tag.id;
                return (
                  <div className="flex items-center gap-1 rounded-lg hover:bg-muted/60" key={tag.id}>
                    <button
                      type="button"
                      disabled={save.isPending}
                      className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-1 text-sm"
                      aria-pressed={checked}
                      onClick={() => setSelection(checked ? selected.filter((id) => id !== tag.id) : [...selected, tag.id])}
                    >
                      <span
                        className={cn(
                          "grid size-4 shrink-0 place-items-center rounded border",
                          checked && "border-primary bg-primary text-primary-foreground",
                        )}
                      >
                        {checked && <CheckIcon className="size-3.5" />}
                      </span>
                      {isTagImage(tag.icon) ? (
                        <PlaceTagIcon tag={tag} size={32} />
                      ) : (
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ backgroundColor: `${tag.color}22` }}>
                          <PlaceTagIcon tag={tag} size={18} />
                        </span>
                      )}
                      <span className="truncate">{tag.name}</span>
                    </button>
                    {checked && (
                      <button
                        type="button"
                        disabled={save.isPending}
                        aria-label={`设为主标签 ${tag.name}`}
                        aria-pressed={primary}
                        title={primary ? "主标签" : "设为主标签"}
                        className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted aria-pressed:text-primary"
                        onClick={() => setSelection([tag.id, ...selected.filter((id) => id !== tag.id)])}
                      >
                        <MapPinIcon className={cn("size-[18px]", primary && "[&_circle]:fill-current")} />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={save.isPending}
                      className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
                      aria-label={`编辑标签 ${tag.name}`}
                      onClick={() => setEditing(tag)}
                    >
                      <PencilIcon className="size-4" />
                    </button>
                  </div>
                );
              })}
            </div>
            {save.isError && (
              <p role="alert" className="text-sm text-destructive">
                标签保存失败，请检查名称或重试。
              </p>
            )}
            <div className="flex items-center gap-2 border-t pt-3">
              <Button
                variant="ghost"
                className="mr-auto"
                disabled={!query.data || save.isPending}
                onClick={() => setEditing({ id: "", name: "", color: colors[0], icon: "" })}
              >
                <PlusIcon />
                新建标签
              </Button>
              <Button variant="ghost" disabled={save.isPending} onClick={onClose}>
                取消
              </Button>
              <Button disabled={save.isPending || (!changes.length && !assignment)} onClick={submit}>
                {save.isPending ? "保存中…" : "保存"}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
