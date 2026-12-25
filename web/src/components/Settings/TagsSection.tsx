import { create } from "@bufbuild/protobuf";
import { isEqual } from "lodash-es";
import { EyeOffIcon, LayoutGridIcon, PaletteIcon, PlusIcon, TagIcon, TrashIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "react-hot-toast";
import { MemoTagIcon } from "@/components/MemoTagIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { useTagCounts, useUpdateUserSetting } from "@/hooks/useUserQueries";
import { colorToHex } from "@/lib/color";
import { handleError } from "@/lib/error";
import { buildUserSettingName } from "@/lib/resource-names";
import { applyImageGridToggle, findTagMetadata, isValidTagPattern, resolveTagImageGrid } from "@/lib/tag";
import { isTagImage } from "@/lib/tag-image";
import { cn } from "@/lib/utils";
import {
  UserSetting_Key,
  UserSetting_TagMetadataSchema,
  UserSetting_TagsSettingSchema,
  UserSettingSchema,
} from "@/types/proto/api/v1/user_service_pb";
import { ColorSchema } from "@/types/proto/google/type/color_pb";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";
import { SettingList, SettingPanel } from "./SettingList";
import SettingSection from "./SettingSection";

const DEFAULT_TAG_COLOR = "#ffffff";

// Converts a CSS hex string to a google.type.Color message.
const hexToColor = (hex: string) =>
  create(ColorSchema, {
    red: parseInt(hex.slice(1, 3), 16) / 255,
    green: parseInt(hex.slice(3, 5), 16) / 255,
    blue: parseInt(hex.slice(5, 7), 16) / 255,
  });

interface LocalTagMeta {
  emoji?: string;
  color?: string;
  blur: boolean;
  // Undefined follows the parent tag.
  imageGrid?: boolean;
}

const toLocalTagMeta = (meta: {
  emoji?: string;
  backgroundColor?: { red?: number; green?: number; blue?: number };
  blurContent: boolean;
  imageGrid?: boolean;
}): LocalTagMeta => ({
  emoji: meta.emoji ?? "",
  color: colorToHex(meta.backgroundColor),
  blur: meta.blurContent,
  imageGrid: meta.imageGrid,
});

const TagsSection = ({ tag, onSaved }: { tag?: string; onSaved?: () => void }) => {
  const t = useTranslate();
  const { currentUser, userTagsSetting, refetchSettings } = useAuth();
  const { mutateAsync: updateUserSetting, isPending } = useUpdateUserSetting();
  const { data: tagCounts = {} } = useTagCounts(true);
  const originalSetting = useMemo(() => userTagsSetting ?? create(UserSetting_TagsSettingSchema, {}), [userTagsSetting]);

  // Local state: map of tagName → { color, blur } for editing.
  const [localTags, setLocalTags] = useState<Record<string, LocalTagMeta>>(() =>
    Object.fromEntries(Object.entries(originalSetting.tags).map(([name, meta]) => [name, toLocalTagMeta(meta)])),
  );
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState<string | undefined>(undefined);
  const [newTagBlur, setNewTagBlur] = useState(false);
  const [newTagImageGrid, setNewTagImageGrid] = useState(false);

  const editableTags = useMemo(() => {
    const entries = Object.fromEntries(Object.entries(originalSetting.tags).map(([name, meta]) => [name, toLocalTagMeta(meta)]));
    if (tag !== undefined && !entries[tag]) {
      const inherited = findTagMetadata(tag, originalSetting);
      // The image grid value is not copied so the tag keeps following its parent.
      entries[tag] = inherited
        ? { ...toLocalTagMeta(inherited), imageGrid: undefined }
        : { emoji: "", color: undefined, blur: false, imageGrid: undefined };
    }
    return entries;
  }, [originalSetting.tags, tag]);

  // Sync local state when the fetched setting arrives (the fetch is async and
  // completes after mount, so localTags would be empty without this sync).
  useEffect(() => {
    setLocalTags(editableTags);
  }, [editableTags]);

  // All known tag names: union of saved entries and tags used in memos.
  const allKnownTags = useMemo(
    () => Array.from(new Set([...Object.keys(localTags), ...Object.keys(tagCounts)])).sort(),
    [localTags, tagCounts],
  );

  // Only show rows for tags that have metadata configured.
  const configuredEntries = useMemo(
    () =>
      Object.keys(localTags)
        .filter((name) => tag === undefined || name === tag)
        .sort()
        .map((name) => ({ name, count: tagCounts[name] ?? 0 })),
    [localTags, tagCounts, tag],
  );

  const originalMetaMap = useMemo(
    () => Object.fromEntries(Object.entries(originalSetting.tags).map(([name, meta]) => [name, toLocalTagMeta(meta)])),
    [originalSetting.tags],
  );
  const hasChanges = !isEqual(localTags, originalMetaMap);

  const handleIconChange = (tagName: string, emoji: string) => {
    setLocalTags((prev) => ({ ...prev, [tagName]: { ...prev[tagName], emoji } }));
  };

  const handleColorChange = (tagName: string, hex: string) => {
    setLocalTags((prev) => ({ ...prev, [tagName]: { ...prev[tagName], color: hex } }));
  };

  const handleBlurChange = (tagName: string, blur: boolean) => {
    setLocalTags((prev) => ({ ...prev, [tagName]: { ...prev[tagName], blur } }));
  };

  // Child rules are reset to follow the toggled tag, matching the tag menu.
  const handleImageGridChange = (tagName: string, imageGrid: boolean) => {
    setLocalTags((prev) =>
      applyImageGridToggle(prev, tagName, imageGrid, {
        create: () => ({ emoji: "", color: undefined, blur: false, imageGrid: undefined }),
      }),
    );
  };

  const handleClearColor = (tagName: string) => {
    setLocalTags((prev) => ({ ...prev, [tagName]: { ...prev[tagName], color: undefined } }));
  };

  const handleRemoveTag = (tagName: string) => {
    setLocalTags((prev) => {
      const next = { ...prev };
      delete next[tagName];
      return next;
    });
  };

  const handleAddTag = () => {
    const name = newTagName.trim();
    if (!name) return;
    if (localTags[name] !== undefined) {
      toast.error(t("setting.tags.tag-already-exists"));
      return;
    }
    if (!isValidTagPattern(name)) {
      toast.error(t("setting.tags.invalid-regex"));
      return;
    }
    setLocalTags((prev) => ({ ...prev, [name]: { color: newTagColor, blur: newTagBlur, imageGrid: newTagImageGrid || undefined } }));
    setNewTagName("");
    setNewTagColor(undefined);
    setNewTagBlur(false);
    setNewTagImageGrid(false);
  };

  const handleSave = async () => {
    const tags = Object.fromEntries(
      Object.entries(localTags).map(([name, meta]) => [
        name,
        create(UserSetting_TagMetadataSchema, {
          blurContent: meta.blur,
          imageGrid: meta.imageGrid,
          emoji: meta.emoji ?? "",
          ...(meta.color ? { backgroundColor: hexToColor(meta.color) } : {}),
        }),
      ]),
    );

    if (!currentUser) {
      return;
    }

    try {
      await updateUserSetting({
        setting: create(UserSettingSchema, {
          name: buildUserSettingName(currentUser.name, UserSetting_Key.TAGS),
          value: {
            case: "tagsSetting",
            value: create(UserSetting_TagsSettingSchema, { tags }),
          },
        }),
        updateMask: ["tags"],
      });
      await refetchSettings();
      onSaved?.();
    } catch (error) {
      await handleError(error, toast.error, { context: "Update tag settings" });
    }
  };

  return (
    <SettingSection>
      <SettingGroup
        title={tag === undefined ? t("setting.tags.title") : undefined}
        description={tag === undefined ? t("setting.tags.description") : undefined}
      >
        {tag === undefined && (
          <SettingPanel footer={<span className="text-xs text-muted-foreground">{t("setting.tags.tag-pattern-hint")}</span>}>
            <div className="flex flex-col gap-3 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <PlusIcon className="size-3.5" />
                  <span>{t("setting.tags.add-rule")}</span>
                </div>
                <Button variant="outline" onClick={handleAddTag} disabled={!newTagName.trim()}>
                  <PlusIcon className="w-4 h-4 mr-1.5" />
                  {t("common.add")}
                </Button>
              </div>

              <div className="flex flex-col gap-2">
                <div className="min-w-0">
                  <Input
                    className="font-mono"
                    placeholder={t("setting.tags.tag-name-placeholder")}
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleAddTag()}
                    list="known-tags"
                  />
                  <datalist id="known-tags">
                    {allKnownTags
                      .filter((tag) => !localTags[tag])
                      .map((tag) => (
                        <option key={tag} value={tag} />
                      ))}
                  </datalist>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-8 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-background px-2 text-sm text-muted-foreground">
                    <PaletteIcon className="size-4" />
                    <span>{t("setting.tags.background-color")}</span>
                    <input
                      type="color"
                      className="size-6 cursor-pointer rounded border border-border bg-transparent p-0.5"
                      value={newTagColor ?? DEFAULT_TAG_COLOR}
                      onChange={(e) => setNewTagColor(e.target.value)}
                      aria-label={t("setting.tags.background-color")}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setNewTagColor(undefined)}
                      disabled={!newTagColor}
                      className="h-6 px-1.5"
                    >
                      {t("common.clear")}
                    </Button>
                  </div>

                  <label className="flex h-8 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-background px-2 text-sm text-muted-foreground">
                    <EyeOffIcon className="size-4" />
                    <span>{t("setting.tags.blur-content")}</span>
                    <Switch checked={newTagBlur} onCheckedChange={setNewTagBlur} />
                  </label>

                  <label className="flex h-8 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-background px-2 text-sm text-muted-foreground">
                    <LayoutGridIcon className="size-4" />
                    <span>{t("setting.tags.image-grid")}</span>
                    <Switch checked={newTagImageGrid} onCheckedChange={setNewTagImageGrid} />
                  </label>
                </div>
              </div>
            </div>
          </SettingPanel>
        )}

        {tag === undefined && (
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-sm font-medium text-muted-foreground">{t("setting.tags.configured-rules")}</h4>
            <Badge variant="outline" className="rounded-md px-2 py-0 text-xs font-normal">
              {configuredEntries.length}
            </Badge>
          </div>
        )}

        <SettingList>
          {configuredEntries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
              <TagIcon className="size-5 text-muted-foreground" />
              <p className="text-sm text-muted-foreground">{t("setting.tags.no-tags-configured")}</p>
            </div>
          ) : (
            <>
              {configuredEntries.map((row) => {
                const imageGrid = resolveTagImageGrid(row.name, { tags: localTags });
                const icon = localTags[row.name].emoji;
                return (
                  <div key={row.name} className="flex flex-col gap-3 px-3 py-3 lg:flex-row lg:flex-wrap lg:items-center">
                    <div className="min-w-0 lg:min-w-[12rem] lg:flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <TagIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate font-mono text-sm text-foreground">{row.name}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 pl-6 text-xs text-muted-foreground">
                        {tag === undefined && (
                          <>
                            <span>{t("setting.tags.matching-rule")}</span>
                            <span className="text-border">/</span>
                            <span>{t("setting.tags.used-count", { count: row.count })}</span>
                          </>
                        )}
                        {isTagImage(icon) ? (
                          <>
                            <MemoTagIcon value={icon} />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={`清除标签 ${row.name} 的图片图标`}
                              onClick={() => handleIconChange(row.name, "")}
                            >
                              清除图片
                            </Button>
                          </>
                        ) : (
                          <>
                            <span>Emoji</span>
                            <Input
                              aria-label={`标签 ${row.name} 的 Emoji`}
                              placeholder="Emoji"
                              className="w-20"
                              value={icon || ""}
                              maxLength={16}
                              onChange={(event) => handleIconChange(row.name, event.target.value)}
                            />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span
                        className={cn("size-5 rounded-md border border-border", !localTags[row.name].color && "bg-background")}
                        style={{ backgroundColor: localTags[row.name].color ?? DEFAULT_TAG_COLOR }}
                        aria-hidden
                      />
                      <input
                        type="color"
                        className="size-8 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
                        value={localTags[row.name].color ?? DEFAULT_TAG_COLOR}
                        onChange={(e) => handleColorChange(row.name, e.target.value)}
                        aria-label={t("setting.tags.background-color")}
                      />
                      <Button variant="ghost" size="sm" onClick={() => handleClearColor(row.name)} disabled={!localTags[row.name].color}>
                        {localTags[row.name].color ?? t("setting.tags.default-color")}
                      </Button>
                    </div>

                    <label className="flex items-center gap-2 whitespace-nowrap text-sm text-muted-foreground">
                      <EyeOffIcon className="size-4" />
                      {t("setting.tags.blur-content")}
                      <Switch checked={localTags[row.name].blur} onCheckedChange={(checked) => handleBlurChange(row.name, checked)} />
                    </label>

                    <label
                      className="flex items-center gap-2 whitespace-nowrap text-sm text-muted-foreground"
                      title={t("setting.tags.image-grid-hint")}
                    >
                      <LayoutGridIcon className="size-4" />
                      {t("setting.tags.image-grid")}
                      {imageGrid.source && (
                        <span className="text-xs text-muted-foreground/80">
                          {t("setting.tags.image-grid-inherited", { tag: imageGrid.source })}
                        </span>
                      )}
                      <Switch checked={imageGrid.enabled} onCheckedChange={(checked) => handleImageGridChange(row.name, checked)} />
                    </label>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveTag(row.name)}
                      aria-label="移除标签样式规则"
                      title="移除标签样式规则，不删除标签或笔记"
                    >
                      <TrashIcon className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                );
              })}
            </>
          )}
        </SettingList>
      </SettingGroup>

      <div className="w-full flex justify-end">
        <Button disabled={!hasChanges || !currentUser || isPending} onClick={handleSave}>
          {t("common.save")}
        </Button>
      </div>
    </SettingSection>
  );
};

export default TagsSection;
