import { uniqBy } from "lodash-es";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CircleXIcon, NavigationIcon, PencilIcon, SearchIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { PlaceTagIcon } from "@/components/Footprints/PlaceTagIcon";
import { PlaceMap } from "@/components/map/PlaceMap";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useFootprints } from "@/hooks/useFootprints";
import { usePlaceTagQuery } from "@/hooks/usePlaceTags";
import { placeAnchor, placeKey } from "@/lib/footprints";
import { cn } from "@/lib/utils";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";
import { generateUUID } from "@/utils/uuid";
import { LocationDetails } from "./LocationDetails";
import { getLocationDisplayText, getPlaceDetail } from "./locationHelpers";
import { toPoint, usePlaceSelection } from "./usePlaceSelection";

interface Props {
  locations: Location[];
  initial?: Location;
  onClose: () => void;
  onConfirm: (location: Location) => void;
}

const fallback = { lat: 35, lng: 105 };
const green = "text-emerald-600 dark:text-emerald-400";
const samePosition = (a: Location, b: Location) => a.latitude === b.latitude && a.longitude === b.longitude;

export function LocationDialog({ locations, initial, onClose, onConfirm }: Props) {
  const picker = usePlaceSelection(initial);
  const { history, list, selected, current, query, scope, searching } = picker;
  const { places, isLoading, isError, refetch } = useFootprints();
  const { data: tags } = usePlaceTagQuery();
  const [editing, setEditing] = useState(false);
  const [recenterKey, setRecenterKey] = useState(0);
  const [cityInput, setCityInput] = useState<string>();
  const searchInput = useRef<HTMLInputElement>(null);
  const finishSearch = () => {
    if (picker.composing) return;
    picker.submitSearch();
    searchInput.current?.blur();
  };
  const point = useMemo(() => selected && toPoint(selected), [selected]);
  const selectedTag = selected && tags?.byPlace.get(placeAnchor(selected))?.[0];
  const nearbyHistory =
    selected &&
    !selected.placeId &&
    places.find(
      ({ location }) =>
        Math.hypot(
          (location.latitude - selected.latitude) * 111000,
          (location.longitude - selected.longitude) * 111000 * Math.cos((selected.latitude * Math.PI) / 180),
        ) < 50 &&
        (location.placeholder !== selected.placeholder || location.placeId),
    );
  const duplicate =
    selected &&
    locations.some(
      (item) =>
        item !== initial &&
        (placeKey(item) === placeKey(selected) || (samePosition(item, selected) && item.placeholder === selected.placeholder)),
    );
  const filtered = history
    ? places.filter(({ location }) =>
        [location.placeholder, location.city, location.country].join(" ").toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
      )
    : [];
  const candidates = history
    ? filtered.map(({ location, key }) => ({
        key,
        name: getLocationDisplayText(location),
        tag: tags?.byPlace.get(placeAnchor(location))?.[0],
        detail: location.city,
        choose: () => picker.choose(location),
        active: selected && placeKey(location) === placeKey(selected),
      }))
    : uniqBy(list.data ?? [], (item) => item.placeId).map((result) => ({
        key: result.placeId,
        name: result.name,
        tag: undefined,
        detail: getPlaceDetail(result, searching, current),
        choose: () => picker.chooseResult(result),
        active: selected && selected.latitude === result.lat && selected.longitude === result.lng && selected.placeholder === result.name,
      }));
  const loading = history ? isLoading : picker.pending || list.isFetching;
  const error = history
    ? isError && "历史地点加载失败"
    : picker.retryConfig
      ? "地图服务配置加载失败"
      : list.error?.message || (!searching && picker.reverseError?.message);
  const retry = history ? refetch : (picker.retryConfig ?? (list.error ? list.refetch : undefined));
  const confirm = () => {
    if (!selected || duplicate || editing) return;
    const existing = selected.placeId || places.some(({ location }) => location === selected);
    const placeId = existing ? selected.placeId : initial && samePosition(initial, selected) ? initial.placeId : generateUUID();
    onConfirm({ ...selected, placeId });
    onClose();
  };
  const edit = () => {
    picker.stopAutoSelection();
    setEditing(true);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="lg"
        showCloseButton={false}
        className="w-full max-w-full p-0 sm:p-0 rounded-2xl overflow-hidden max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:max-h-[96dvh]"
      >
        <div className="flex h-[min(46rem,90dvh)] flex-col overflow-y-auto pb-[env(safe-area-inset-bottom)] max-sm:h-[94dvh]">
          <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden" />
          <div className="grid grid-cols-[1fr_auto_1fr] items-center p-4 text-sm">
            <button type="button" onClick={onClose} className="justify-self-start text-base text-muted-foreground">
              取消
            </button>
            <DialogTitle>选择地点</DialogTitle>
            <button
              type="button"
              disabled={!selected || duplicate || editing || searching || cityInput !== undefined}
              onClick={confirm}
              className="justify-self-end rounded-lg bg-emerald-600 px-4 py-1.5 font-medium text-white disabled:opacity-45"
            >
              确定
            </button>
          </div>

          {!editing && (
            <form
              className="mx-4 mb-3 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-muted px-3"
              onSubmit={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (cityInput !== undefined) {
                  picker.setCity(cityInput.trim());
                  setCityInput(undefined);
                } else {
                  finishSearch();
                }
              }}
            >
              {cityInput !== undefined ? (
                <div className="flex w-full gap-2">
                  <input
                    aria-label="搜索城市"
                    placeholder="输入城市，如东京。留空不限城市"
                    className="min-w-0 flex-1 outline-none"
                    value={cityInput}
                    onChange={(e) => setCityInput(e.target.value)}
                  />
                  <button type="submit" className={green}>
                    应用
                  </button>
                </div>
              ) : (
                <>
                  {!history && (
                    <button
                      type="button"
                      className="flex max-w-1/3 items-center gap-1 border-r pr-2 text-sm"
                      onClick={() => {
                        picker.stopAutoSelection();
                        setCityInput(scope);
                      }}
                    >
                      <span className="truncate">{scope || "城市"}</span>
                      <ChevronDownIcon className="size-4 shrink-0" />
                    </button>
                  )}
                  <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
                  <input
                    ref={searchInput}
                    className="min-w-0 flex-1 outline-none sm:text-sm [&::-webkit-search-cancel-button]:hidden"
                    type="search"
                    enterKeyHint="search"
                    aria-label="搜索地点"
                    placeholder={history ? "搜索历史地点" : "搜索地点、商家、景点"}
                    value={query}
                    onCompositionStart={() => picker.setComposing(true)}
                    onCompositionEnd={() => picker.setComposing(false)}
                    onBlur={() => picker.setComposing(false)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || picker.composing || event.nativeEvent.isComposing || event.keyCode === 229) return;
                      event.preventDefault();
                      finishSearch();
                    }}
                    onChange={(e) => {
                      picker.stopAutoSelection();
                      picker.setQuery(e.target.value);
                    }}
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label="清空搜索"
                      className="-mr-2 grid size-10 shrink-0 place-items-center text-muted-foreground/60 hover:text-muted-foreground"
                      onClick={() => {
                        picker.setQuery("");
                        searchInput.current?.focus();
                      }}
                    >
                      <CircleXIcon className="size-[18px] fill-current stroke-background" />
                    </button>
                  )}
                </>
              )}
            </form>
          )}
          {/* Keep the map mounted and sized so a cleared search restores the same viewport. */}
          <div className={cn("shrink-0", searching && "invisible h-0 overflow-hidden")} inert={searching} aria-hidden={searching}>
            <PlaceMap
              className={cn("mx-4 w-auto shrink-0 overflow-hidden rounded-xl", editing ? "h-[22dvh]" : "h-[min(31dvh,16rem)]")}
              center={point ?? fallback}
              recenterKey={recenterKey}
              zoom={point ? 16 : 4}
              marker={point}
              markerTag={selectedTag}
              current={current}
              country={selected?.country}
              onChange={editing ? undefined : picker.choosePoint}
              onLocate={editing || picker.locating ? undefined : picker.getPosition}
              mode={picker.mode}
              onModeChange={picker.setMode}
            />
          </div>
          {editing ? (
            <div className="mt-4">
              <LocationDetails
                location={selected}
                onApply={(location) => {
                  picker.choose(location);
                  setEditing(false);
                }}
                onCancel={() => setEditing(false)}
              />
            </div>
          ) : (
            <>
              <div hidden={searching} className="mx-4 flex shrink-0 items-center gap-2 border-b py-3 text-sm">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  disabled={picker.locating}
                  onClick={() => (current ? picker.choosePoint(current) : void picker.getPosition())}
                >
                  <NavigationIcon className={cn("size-4 shrink-0 fill-current", green)} />
                  <span className={cn("shrink-0 font-medium", green)}>{picker.locating ? "正在定位…" : "当前位置"}</span>
                  <span className="line-clamp-2 min-w-0 text-xs text-muted-foreground">
                    {picker.failure || (point && current && point.lat === current.lat && point.lng === current.lng ? selected?.city : "")}
                  </span>
                  <ChevronRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground" />
                </button>
                {!selected && (
                  <button type="button" className="shrink-0 text-muted-foreground" onClick={edit}>
                    手动输入
                  </button>
                )}
              </div>
              <div hidden={searching} className="mx-4 flex shrink-0 gap-6 border-b text-sm">
                {["附近地点", "历史地点"].map((label, index) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={history === Boolean(index)}
                    className={cn(
                      "border-b-2 border-transparent py-3",
                      history === Boolean(index) && [green, "border-emerald-500 font-medium"],
                    )}
                    onClick={() => {
                      setCityInput(undefined);
                      picker.changeTab(Boolean(index));
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {!searching && selected && (
                <button
                  type="button"
                  onClick={edit}
                  className="mx-4 flex shrink-0 items-center gap-2 rounded-lg bg-emerald-500/10 px-2 py-3 text-left text-sm"
                >
                  <PlaceTagIcon tag={selectedTag} className={green} />
                  <span className="truncate">{getLocationDisplayText(selected)}</span>
                  <PencilIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="sr-only">编辑地点信息</span>
                  {duplicate ? (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">已添加</span>
                  ) : (
                    <CheckIcon className={cn("ml-auto size-5 shrink-0", green)} />
                  )}
                </button>
              )}
              <div className="mx-4 min-h-28 flex-1 overflow-y-auto overscroll-contain pb-3 text-sm">
                {nearbyHistory && !history && !searching && (
                  <button
                    type="button"
                    className={cn("w-full truncate p-2 text-start", green)}
                    onClick={() => picker.choose(nearbyHistory.location)}
                  >
                    复用附近的历史地点 · {getLocationDisplayText(nearbyHistory.location)}
                  </button>
                )}
                {loading ? (
                  <p className="p-3 text-center text-muted-foreground">加载中…</p>
                ) : (
                  <>
                    {error && (
                      <p role="status" className="py-2 text-xs text-muted-foreground">
                        {error}
                        {retry && (
                          <button type="button" className={cn("ml-2", green)} onClick={() => void retry()}>
                            重试
                          </button>
                        )}
                      </p>
                    )}
                    {!error && !candidates.length && (
                      <p className="p-3 text-center text-muted-foreground">
                        {history ? "暂无匹配的历史地点" : searching ? "未找到地点，请更换关键词或城市" : "可搜索地点或在地图上选点"}
                      </p>
                    )}
                    {candidates
                      .filter((item) => searching || !item.active)
                      .map(({ key, name, detail, choose, tag }) => (
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 border-b px-2 py-3 text-left hover:bg-muted"
                          key={key}
                          onClick={() => {
                            searchInput.current?.blur();
                            setRecenterKey((key) => key + 1);
                            choose();
                          }}
                        >
                          <PlaceTagIcon tag={tag} className="text-muted-foreground" />
                          <span className="truncate">{name}</span>
                          <span className="ml-auto max-w-1/3 shrink-0 truncate text-xs text-muted-foreground">{detail}</span>
                        </button>
                      ))}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
