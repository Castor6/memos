import { SearchIcon } from "lucide-react";
import { Suspense, useCallback, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { placeIconColor, placeIconText } from "@/lib/place-icon";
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

export function PlaceIconPicker(props: Props) {
  const { icon, onChange } = props;
  const mode = icon.startsWith("emoji:") ? "emoji" : icon.startsWith("char:") ? "char" : "library";
  const drafts = useRef<Record<string, string>>({ library: "pin", emoji: "emoji:", char: "char:" });
  const chooseEmoji = useCallback((emoji: string) => onChange(`emoji:${emoji}`), [onChange]);
  const value = icon.slice(mode.length + 1);
  const invalid = value.length > 0 && !placeIconText(icon);
  const emoji = mode === "emoji";
  const label = emoji ? "输入或粘贴一个 Emoji" : "输入一个汉字、字母或数字";
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="sr-only">图标</legend>
      <Tabs
        value={mode}
        onValueChange={(next) => {
          drafts.current[mode] = icon;
          onChange(drafts.current[next]);
        }}
      >
        <TabsList aria-label="图标类型" className="rounded-lg bg-muted p-1">
          {Object.entries({ library: "图标库", emoji: "Emoji", char: "单字" }).map(([id, title]) => (
            <TabsTrigger key={id} value={id} className="flex-1 aria-selected:bg-primary aria-selected:text-primary-foreground">
              {title}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {mode === "library" ? (
        <IconLibrary {...props} />
      ) : (
        <>
          <Input
            aria-label={label}
            placeholder={label}
            value={value}
            maxLength={64}
            aria-invalid={invalid}
            onChange={(event) => onChange(`${mode}:${event.target.value}`)}
          />
          {invalid && (
            <p role="alert" className="text-xs text-destructive">
              {label}
            </p>
          )}
          {emoji && (
            <Suspense fallback={<p className="py-8 text-center text-muted-foreground">正在加载 Emoji…</p>}>
              <TagEmojiPicker onSelect={chooseEmoji} disabled={false} height="min(34dvh, 280px)" disableHistory />
            </Suspense>
          )}
        </>
      )}
    </fieldset>
  );
}
