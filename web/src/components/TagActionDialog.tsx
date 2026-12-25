import { create } from "@bufbuild/protobuf";
import { useQueryClient } from "@tanstack/react-query";
import { HashIcon } from "lucide-react";
import { Suspense, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { MemoTagIcon } from "@/components/MemoTagIcon";
import { TagImageInput } from "@/components/TagImage";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { memoKeys } from "@/hooks/useMemoQueries";
import { userKeys, useTagCounts, useUpdateUserSetting } from "@/hooks/useUserQueries";
import { handleError } from "@/lib/error";
import { tagStyles } from "@/lib/markdownStyles";
import { renamedTag, renameTagInMemos } from "@/lib/rename-tag";
import { buildUserSettingName } from "@/lib/resource-names";
import { findTagMetadata, getTagStyle } from "@/lib/tag";
import { isTagImage } from "@/lib/tag-image";
import { cn } from "@/lib/utils";
import {
  UserSetting_Key,
  UserSetting_TagMetadataSchema,
  UserSetting_TagsSettingSchema,
  UserSettingSchema,
} from "@/types/proto/api/v1/user_service_pb";

import { lazyWithReload } from "@/utils/lazy";

const TagEmojiPicker = lazyWithReload(() => import("@/components/TagEmojiPicker"));

export default function TagActionDialog({ tag, action, onClose }: { tag: string; action: "rename" | "icon"; onClose: () => void }) {
  const { currentUser, userTagsSetting, refetchSettings } = useAuth();
  const { filters, setFilters } = useMemoFilterContext();
  const { data: counts = {} } = useTagCounts(true);
  const queryClient = useQueryClient();
  const { mutateAsync: updateSetting } = useUpdateUserSetting();
  const metadata = userTagsSetting && findTagMetadata(tag, userTagsSetting);
  const [value, setValue] = useState(action === "rename" ? tag : metadata?.emoji || "");
  const hasImage = isTagImage(value);
  const [tab, setTab] = useState(hasImage ? "image" : "emoji");
  const style = getTagStyle(metadata);
  const attemptedName = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cropping, setCropping] = useState(false);
  const busy = saving || cropping;
  const save = async () => {
    if (!currentUser || busy) return;
    const next = value.trim();
    if (
      action === "rename" &&
      (!next ||
        new TextEncoder().encode(next).length > 256 ||
        [...next].some((character) => [0, 10, 13, 31].includes(character.charCodeAt(0))))
    ) {
      toast.error("请输入有效标签名称（最多 256 字节）");
      return;
    }
    if (
      action === "rename" &&
      next !== tag &&
      attemptedName.current !== next &&
      Array.from(new Set([tag, ...Object.keys(counts), ...Object.keys(userTagsSetting?.tags || {})])).some((name) => {
        const renamed = renamedTag(name, tag, next);
        return renamed !== name && (counts[renamed] !== undefined || userTagsSetting?.tags[renamed] !== undefined);
      })
    ) {
      toast.error("目标标签已存在，请使用其他名称");
      return;
    }
    if (action === "rename" && next.startsWith(`${tag}/`)) {
      toast.error("不能将标签重命名为它自己的子标签");
      return;
    }
    setSaving(true);
    try {
      const tags = { ...userTagsSetting?.tags };
      if (action === "rename") {
        if (next === tag) {
          onClose();
          return;
        }
        attemptedName.current = next;
        await renameTagInMemos(currentUser.name, tag, next);
        for (const [name, metadata] of Object.entries(tags)) {
          const renamed = renamedTag(name, tag, next);
          if (renamed !== name) {
            delete tags[name];
            tags[renamed] = metadata;
          }
        }
      } else {
        tags[tag] = { ...(metadata ?? create(UserSetting_TagMetadataSchema)), emoji: next };
      }
      await updateSetting({
        setting: create(UserSettingSchema, {
          name: buildUserSettingName(currentUser.name, UserSetting_Key.TAGS),
          value: { case: "tagsSetting", value: create(UserSetting_TagsSettingSchema, { tags }) },
        }),
        updateMask: ["tags"],
      });
      await refetchSettings();
      if (action === "rename")
        setFilters(
          filters.map((filter) => (filter.factor === "tagSearch" ? { ...filter, value: renamedTag(filter.value, tag, next) } : filter)),
        );
      onClose();
    } catch (error) {
      await handleError(error, toast.error, { context: action === "rename" ? "重命名未完成，已更新的笔记会保留，可重试" : "保存图标失败" });
    } finally {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: memoKeys.all }),
        queryClient.invalidateQueries({ queryKey: userKeys.all }),
      ]);
      setSaving(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent initialFocus className="data-nested-dialog-open:opacity-0" onContextMenu={(event) => event.stopPropagation()}>
        <DialogTitle>{action === "rename" ? "重命名标签" : "设置图标"}</DialogTitle>
        <p className="my-3 break-all text-sm text-muted-foreground">{tag}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            void save();
          }}
          className="flex min-h-0 flex-col gap-4"
        >
          {action === "rename" ? (
            <>
              <Input aria-label="标签名称" value={value} disabled={saving} onChange={(event) => setValue(event.target.value)} />
              <p className="text-sm text-muted-foreground">同时重命名当前空间笔记、待办和归档中的此标签及子标签，正文不变。</p>
            </>
          ) : (
            <>
              <Tabs value={tab} onValueChange={setTab}>
                <TabsList aria-label="图标类型" className="rounded-lg bg-muted p-1">
                  {Object.entries({ emoji: "Emoji", image: "图片" }).map(([id, label]) => (
                    <TabsTrigger
                      key={id}
                      value={id}
                      disabled={busy}
                      className="flex-1 aria-selected:bg-primary aria-selected:text-primary-foreground"
                    >
                      {label}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              {(tab === "image" || hasImage) && (
                <div hidden={tab !== "image"}>
                  <TagImageInput
                    value={value}
                    label={tag}
                    onChange={setValue}
                    onCroppingChange={setCropping}
                    disabled={saving || tab !== "image"}
                  />
                </div>
              )}
              {tab === "emoji" && (
                <>
                  <Input
                    aria-label="自定义图标"
                    value={hasImage ? "" : value}
                    disabled={saving}
                    maxLength={16}
                    onChange={(event) => setValue(event.target.value)}
                  />
                  <div className="min-h-0 overflow-y-auto">
                    <Suspense fallback={<p className="py-8 text-center text-sm text-muted-foreground">正在加载图标…</p>}>
                      <TagEmojiPicker onSelect={setValue} disabled={saving} />
                    </Suspense>
                  </div>
                </>
              )}
              {(tab === "image" || hasImage) && (
                <span
                  data-tag={tag}
                  className={cn(tagStyles.base, "max-w-full shrink-0 gap-1 self-start", !style && tagStyles.defaultColor)}
                  style={style}
                >
                  {value ? <MemoTagIcon value={value} /> : <HashIcon className="size-4 shrink-0" />}
                  <span className="truncate">{tag}</span>
                </span>
              )}
            </>
          )}
          <div className="flex justify-end gap-2">
            {action === "icon" && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setValue("")}>
                恢复默认
              </Button>
            )}
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              取消
            </Button>
            <Button type="submit" disabled={busy || (action === "rename" && (!value.trim() || value.trim() === tag))}>
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
