import { SearchIcon } from "lucide-react";
import { Suspense, useCallback, useState } from "react";
import { TagImageInput } from "@/components/TagImage";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { placeIconColor, placeIconText } from "@/lib/place-icon";
import { isTagImage } from "@/lib/tag-image";
import { lazyWithReload } from "@/utils/lazy";
import { placeTagIcons, searchPlaceTagIcons } from "./placeTagIcons";

const TagEmojiPicker = lazyWithReload(() => import("@/components/TagEmojiPicker"));
const library = new Map(placeTagIcons.map((entry) => [entry[0], entry]));

function readRecentIcons(key: string): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(ids) ? [...new Set(ids.filter((id) => library.has(id)))].slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function rememberPlaceIcons(key: string, icons: string[]) {
  const ids = icons.filter((icon) => library.has(icon));
  if (!ids.length) return;
  try {
    localStorage.setItem(key, JSON.stringify([...new Set([...ids.reverse(), ...readRecentIcons(key)])].slice(0, 6)));
  } catch {
    // The saved tag is still usable when browser storage is disabled.
  }
}

interface Props {
  icon: string;
  color: string;
  recentKey: string;
  onChange: (value: string) => void;
}

function IconLibrary({ icon, color, recentKey, onChange }: Props) {
  const [query, setQuery] = useState("");
  const [recent] = useState(() => readRecentIcons(recentKey).map((id) => library.get(id)!));
  const results = searchPlaceTagIcons(query);
  const sections = new Map<string, typeof placeTagIcons>();
  if (!query.trim() && recent.length) sections.set("最近使用", recent);
  for (const entry of results) {
    const category = entry[3];
    if (!sections.has(category)) sections.set(category, []);
    sections.get(category)?.push(entry);
  }
  return (
    <>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
        <Input
          type="search"
          aria-label="搜索图标"
          placeholder="搜索图标，如摄影、海边、火车"
          className="h-9 pl-9"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </div>
      <div key={query} className="h-[min(32dvh,16rem)] space-y-3 overflow-y-auto overscroll-contain">
        {!results.length && <p className="py-6 text-center text-muted-foreground">没有找到匹配的图标</p>}
        {Array.from(sections, ([category, entries]) => (
          <section key={category}>
            <h4 className="mb-1 text-xs font-medium text-muted-foreground">{category}</h4>
            <div className="grid grid-cols-6 gap-1">
              {entries.map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  aria-label={category === "最近使用" ? `最近使用 ${label}` : label}
                  title={label}
                  aria-pressed={icon === key}
                  onClick={() => onChange(key)}
                  className="grid h-10 place-items-center rounded-lg hover:bg-muted aria-pressed:ring-1 aria-pressed:ring-inset"
                  style={icon === key ? { color: placeIconColor(color), backgroundColor: `${color}18` } : undefined}
                >
                  <Icon className="size-5" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

interface PickerProps extends Props {
  name: string;
  cropping: boolean;
  onCroppingChange: (active: boolean) => void;
  invalidEmoji?: string;
  onInvalidEmoji: (value?: string) => void;
}

export function PlaceIconPicker({ name, cropping, onCroppingChange, invalidEmoji, onInvalidEmoji, ...props }: PickerProps) {
  const { icon, onChange } = props;
  const [mode, setMode] = useState(isTagImage(icon) ? "image" : icon.startsWith("emoji:") ? "emoji" : "library");
  const chooseEmoji = useCallback(
    (value: string) => {
      const next = `emoji:${value}`;
      if (!placeIconText(next)) {
        onInvalidEmoji(value);
        return;
      }
      onInvalidEmoji();
      onChange(next);
    },
    [onChange, onInvalidEmoji],
  );
  const label = "输入或粘贴一个 Emoji";
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">图标</legend>
      <Tabs
        value={mode}
        onValueChange={(next) => {
          if (next !== mode) onInvalidEmoji();
          setMode(next);
        }}
      >
        <TabsList aria-label="图标类型" className="rounded-lg bg-muted p-1">
          {Object.entries({ library: "图标库", emoji: "Emoji", image: "图片" }).map(([id, title]) => (
            <TabsTrigger
              key={id}
              value={id}
              disabled={cropping}
              className="flex-1 aria-selected:bg-primary aria-selected:text-primary-foreground"
            >
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {(mode === "image" || isTagImage(icon)) && (
        <div hidden={mode !== "image"}>
          <TagImageInput
            value={icon}
            label={name || "预览"}
            onChange={onChange}
            onCroppingChange={onCroppingChange}
            disabled={mode !== "image"}
          />
        </div>
      )}
      {mode === "library" && <IconLibrary {...props} />}
      {mode === "emoji" && (
        <>
          <Input
            aria-label={label}
            placeholder={label}
            value={invalidEmoji ?? placeIconText(icon) ?? ""}
            maxLength={64}
            aria-invalid={invalidEmoji !== undefined}
            onChange={(event) => chooseEmoji(event.target.value)}
          />
          {invalidEmoji !== undefined && (
            <p role="alert" className="text-xs text-destructive">
              {label}
            </p>
          )}
          <Suspense fallback={<p className="py-8 text-center text-muted-foreground">正在加载 Emoji…</p>}>
            <TagEmojiPicker onSelect={chooseEmoji} disabled={false} height="min(34dvh, 280px)" disableHistory />
          </Suspense>
        </>
      )}
    </fieldset>
  );
}
