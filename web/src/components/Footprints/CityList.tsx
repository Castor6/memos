import { GlobeIcon, MapPinIcon, SearchIcon, StarIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useUpdateUserGeneralSetting } from "@/hooks/useUserQueries";
import { type FootprintCity, UNASSIGNED, WORLD } from "@/lib/footprints";
import { cn } from "@/lib/utils";

interface CityListProps {
  cities: FootprintCity[];
  active: string;
  onChoose: (key: string) => void;
}

export const cityStats = (city: FootprintCity) => `${city.places.length} 个地点 · ${city.memoCount} 篇笔记`;

export default function CityList({ cities, active, onChoose }: CityListProps) {
  const [search, setSearch] = useState("");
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
        className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
      >
        <GlobeIcon className="size-[18px]" />
        足迹版图
      </button>
      <div className="min-h-0 overflow-y-auto overscroll-contain border-t border-border pt-2">
        {visible.map((city) => (
          <div
            key={city.key}
            className={cn("flex items-center rounded-lg hover:bg-muted", active === city.key && "bg-primary/10 text-primary")}
          >
            <button
              type="button"
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left"
              onClick={() => onChoose(city.key)}
              aria-pressed={active === city.key}
            >
              <span className="max-w-full truncate font-medium">
                {city.name}
                {repeated.has(city.name) && city.country && ` · ${city.country}`}
              </span>
              <span className="text-[13px] text-muted-foreground">{cityStats(city)}</span>
            </button>
            {city.key === UNASSIGNED ? (
              <MapPinIcon className="mx-3 size-4 text-muted-foreground" />
            ) : (
              <button
                type="button"
                aria-pressed={preferred === city.key}
                aria-label={preferred === city.key ? `取消默认城市${city.name}` : `将${city.name}设为默认城市`}
                title={preferred === city.key ? "取消默认城市" : "设为默认城市"}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-primary aria-pressed:text-primary"
                onClick={() => void toggle(city)}
                disabled={update.isPending}
              >
                <StarIcon className={cn("size-[18px]", preferred === city.key && "fill-current")} />
              </button>
            )}
          </div>
        ))}
        {!visible.length && <p className="p-4 text-center text-sm text-muted-foreground">{search ? "没有匹配的城市" : "还没有记录地点"}</p>}
      </div>
    </div>
  );
}
