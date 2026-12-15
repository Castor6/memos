import { MapIcon, MapPinIcon, MoreHorizontalIcon, SearchIcon } from "lucide-react";
import { type MouseEvent, useState } from "react";
import { toast } from "react-hot-toast";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useUpdateUserGeneralSetting } from "@/hooks/useUserQueries";
import { type FootprintCity, UNASSIGNED, WORLD } from "@/lib/footprints";
import { cn } from "@/lib/utils";

interface CityListProps {
  cities: FootprintCity[];
  active: string;
  onChoose: (key: string) => void;
}

interface CityMenu {
  city: string;
  open: boolean;
  anchor?: { getBoundingClientRect: () => DOMRect };
}

export const cityStats = (city: FootprintCity) => `${city.places.length} 个地点 · ${city.memoCount} 篇笔记`;

export function DefaultCityBadge() {
  return <span className="shrink-0 rounded border border-border px-1 text-xs font-normal leading-4 text-muted-foreground">默认</span>;
}

export default function CityList({ cities, active, onChoose }: CityListProps) {
  const [search, setSearch] = useState("");
  const [menu, setMenu] = useState<CityMenu>();
  const { currentUser, userGeneralSetting, refetchSettings } = useAuth();
  const update = useUpdateUserGeneralSetting(currentUser?.name);
  const preferred = userGeneralSetting?.defaultFootprintCity;
  const visible = cities.filter((city) => city.name.toLowerCase().includes(search.trim().toLowerCase()));
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const { name } of cities) {
    if (names.has(name)) repeated.add(name);
    names.add(name);
  }

  const openAtPointer = (event: MouseEvent<HTMLDivElement>, city: string) => {
    if (city === UNASSIGNED || !event.currentTarget.contains(event.target as Node)) return;
    if ("pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch") return;
    event.preventDefault();
    event.stopPropagation();
    const point = new DOMRect(event.clientX, event.clientY, 0, 0);
    setMenu({ city, open: true, anchor: { getBoundingClientRect: () => point } });
  };

  const toggle = async (city: FootprintCity) => {
    const remove = city.key === preferred;
    try {
      await update.mutateAsync({
        generalSetting: { defaultFootprintCity: remove ? "" : city.key },
        updateMask: ["default_footprint_city"],
      });
      await refetchSettings();
      toast.success(remove ? "已取消默认城市" : `已将${city.name}设为默认城市`);
    } catch {
      toast.error("默认城市保存失败，请重试");
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <label className="mx-0.5 flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-sm text-muted-foreground focus-within:border-primary">
        <SearchIcon className="size-4 shrink-0" />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none"
          placeholder="搜索城市"
          aria-label="搜索城市"
        />
      </label>
      <button
        type="button"
        aria-pressed={active === WORLD}
        onClick={() => onChoose(WORLD)}
        className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-base font-medium hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
      >
        <MapIcon className="size-[18px]" />
        足迹版图
      </button>
      <div className="min-h-0 overflow-y-auto overscroll-contain border-t border-border pt-2">
        {visible.map((city) => (
          <div
            key={city.key}
            onContextMenu={(event) => openAtPointer(event, city.key)}
            className={cn("group/city flex items-center rounded-lg", active === city.key ? "bg-primary/10 text-primary" : "hover:bg-muted")}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left"
              onClick={() => onChoose(city.key)}
              aria-pressed={active === city.key}
            >
              <span className="flex max-w-full items-center gap-1.5 text-base font-medium">
                <span className="truncate">
                  {city.name}
                  {repeated.has(city.name) && city.country && ` · ${city.country}`}
                </span>
                {preferred === city.key && <DefaultCityBadge />}
              </span>
              <span className="text-[13px] text-muted-foreground">{cityStats(city)}</span>
            </button>
            {city.key === UNASSIGNED ? (
              <MapPinIcon className="mx-3 size-4 text-muted-foreground" />
            ) : (
              <DropdownMenu
                open={menu?.city === city.key && menu.open}
                onOpenChange={(open) => {
                  if (open) setMenu({ city: city.key, open: true });
                  // Keep the pointer anchor through the exit animation.
                  else setMenu((current) => (current?.city === city.key ? { ...current, open: false } : current));
                }}
              >
                <DropdownMenuTrigger
                  aria-label={`${city.name}更多操作`}
                  className={cn(
                    "grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-foreground",
                    "md:pointer-fine:opacity-0 md:pointer-fine:group-hover/city:opacity-100 md:pointer-fine:focus-visible:opacity-100 md:pointer-fine:data-popup-open:opacity-100",
                    active !== city.key && "max-md:hidden md:pointer-coarse:hidden",
                  )}
                >
                  <MoreHorizontalIcon className="size-5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  anchor={menu?.city === city.key ? menu.anchor : undefined}
                  align={menu?.city === city.key && menu.anchor ? "start" : "end"}
                >
                  <DropdownMenuItem className="pointer-coarse:min-h-11" disabled={update.isPending} onClick={() => void toggle(city)}>
                    {preferred === city.key ? "取消默认城市" : "设为默认城市"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        ))}
        {!visible.length && <p className="p-4 text-center text-sm text-muted-foreground">{search ? "没有匹配的城市" : "还没有记录地点"}</p>}
      </div>
    </div>
  );
}
