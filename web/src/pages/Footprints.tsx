import { ChevronDownIcon, EarthIcon, ListIcon, MenuIcon } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { Link, useLocation } from "react-router-dom";
import CityList, { cityStats, DefaultCityBadge } from "@/components/Footprints/CityList";
import PlacePanel from "@/components/Footprints/PlacePanel";
import { PlaceTagFilter } from "@/components/Footprints/PlaceTagFilter";
import MobileHeader from "@/components/MobileHeader";
import { inMainland } from "@/components/map/coordinates";
import { PlaceMap } from "@/components/map/PlaceMap";
import { locate, useMapMode } from "@/components/map/services";
import type { MapPoint, PlacePin } from "@/components/map/types";
import SpaceSwitcher from "@/components/SpaceSwitcher";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/contexts/AuthContext";
import { useFootprints } from "@/hooks/useFootprints";
import useMediaQuery from "@/hooks/useMediaQuery";
import { type PlaceTag, usePlaceTagQuery } from "@/hooks/usePlaceTags";
import {
  cityKey,
  cityPin,
  type FootprintCity,
  type FootprintPlace,
  filterFootprints,
  initialCity,
  placeAnchor,
  requiresInternationalMap,
  UNASSIGNED,
  WORLD,
} from "@/lib/footprints";
import { getActiveSpace } from "@/lib/personal-space";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";

interface MapView {
  center: MapPoint;
  zoom: number;
}

interface Selection {
  scope: string;
  place?: string;
  current?: MapPoint;
  view?: MapView;
  missing?: boolean;
}

function placePin({ key, location, memos }: FootprintPlace, tag?: PlaceTag): PlacePin {
  return { id: key, name: location.placeholder || "未命名地点", lat: location.latitude, lng: location.longitude, count: memos.length, tag };
}

function worldPins(cities: FootprintCity[]) {
  return cities
    .filter((item) => item.places.length)
    .flatMap((item) =>
      item.key === UNASSIGNED ? item.places.map((place) => ({ ...placePin(place), id: `legacy:${place.key}` })) : [cityPin(item)],
    );
}

function FootprintMap({ data }: { data: ReturnType<typeof useFootprints> }) {
  const { cities, places } = data;
  const { currentUser, userGeneralSetting } = useAuth();
  const preferred = userGeneralSetting?.defaultFootprintCity;
  const md = useMediaQuery("md");
  const lg = useMediaQuery("lg");
  const [mode, setMode] = useMapMode();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [locating, setLocating] = useState(false);
  const location = useLocation();
  const owner = JSON.stringify([currentUser?.name, getActiveSpace()]);
  const tagQuery = usePlaceTagQuery();
  const [filters, setFilters] = useState<string[]>(() => {
    const previous = window.history.state?.footprint;
    return previous?.owner === owner ? (previous.filters ?? []) : [];
  });
  const tags = useMemo(() => {
    const result = new Map<string, PlaceTag[]>();
    if (tagQuery.data) {
      for (const place of places) {
        const assigned = tagQuery.data.byPlace.get(placeAnchor(place.location));
        if (assigned) result.set(place.key, assigned);
      }
    }
    return result;
  }, [tagQuery.data, places]);
  const filtered = useMemo(() => filterFootprints(cities, places, tags, filters), [cities, places, tags, filters]);
  const view = useRef<MapView | undefined>(undefined);
  const locationRequest = useRef(0);
  const [selection, setSelection] = useState<Selection>(() => {
    const previous = window.history.state?.footprint;
    const saved = previous?.owner === owner ? previous : undefined;
    const anchor = saved?.anchor || location.hash.slice(1);
    const target = anchor && places.find(({ location: place }) => placeAnchor(place) === anchor);
    if (target) return { scope: cityKey(target.location), place: target.key, view: saved?.view };
    return { scope: initialCity(cities, preferred).key, missing: !!anchor };
  });
  const world = selection.scope === WORLD;
  const scope =
    world || selection.current ? undefined : (cities.find(({ key }) => key === selection.scope) ?? initialCity(cities, preferred));
  const city = filtered.cities.find(({ key }) => key === scope?.key);
  const activePlaces = city?.places ?? filtered.places;
  const allPlaces = scope?.places ?? places;
  const internationalOnly = useMemo(
    () => (selection.current ? !inMainland(selection.current) : requiresInternationalMap(allPlaces)),
    [allPlaces, selection.current],
  );
  const selected = activePlaces.find(({ key }) => key === selection.place);
  const panel = !!selected || list;
  const [panelHeight, setPanelHeight] = useState(0);
  // Editing tags and filtering should redraw markers without resetting pan or zoom.
  const bounds = useMemo(() => (world ? worldPins(cities) : allPlaces.map((place) => placePin(place))), [world, cities, allPlaces]);
  const pins = useMemo(
    () => (world ? worldPins(filtered.cities) : activePlaces.map((place) => placePin(place, tags.get(place.key)?.[0]))),
    [world, filtered.cities, activePlaces, tags],
  );
  const activeView = selection.view;
  const label = city?.name ?? (world ? "足迹版图" : "当前位置");
  const stats = filters.length
    ? `符合筛选的地点 · ${filtered.places.length} 个`
    : `已点亮 ${data.countryCount} 个国家和地区 · ${data.cityCount} 座城市 · ${places.length} 个地点`;

  const choose = (scope: string, place?: string) => {
    locationRequest.current++;
    setLocating(false);
    setList(false);
    setOpen(false);
    setSelection({ scope, place });
  };

  const showPlace = (key: string) => {
    setList(false);
    if (world || selection.current) {
      const place = places.find((place) => place.key === key);
      if (place) choose(cityKey(place.location), key);
    } else {
      setSelection((old) => ({ ...old, place: key, missing: false }));
    }
  };

  const close = () => {
    setList(false);
    setSelection((old) => ({ ...old, place: undefined, missing: false }));
  };

  const showCurrent = async () => {
    const request = ++locationRequest.current;
    setLocating(true);
    try {
      const current = await locate();
      if (locationRequest.current !== request) return;
      setList(false);
      setSelection({ scope: "current", current });
    } catch (error) {
      if (locationRequest.current === request) toast.error(error instanceof Error ? error.message : "定位失败，请重试");
    } finally {
      if (locationRequest.current === request) setLocating(false);
    }
  };

  const toggleList = () => {
    setSelection((old) => ({ ...old, place: undefined, missing: false }));
    setList(!list);
  };
  const cityList = <CityList cities={filtered.cities} active={city?.key ?? selection.scope} onChoose={choose} />;
  const listButton = (
    <button
      type="button"
      aria-label="地点列表"
      title="地点列表"
      aria-pressed={list}
      onClick={toggleList}
      className={cn("grid size-8 place-items-center rounded-lg hover:bg-muted aria-pressed:text-primary", unavailable && "text-primary")}
    >
      {md ? <ListIcon className="size-5" /> : <MenuIcon className="size-5" />}
    </button>
  );

  return (
    <>
      {md ? (
        <aside className="flex w-64 shrink-0 flex-col border-r border-border px-3 py-5">
          <div className="mb-1 flex items-center gap-1 pl-1">
            <h1 className="mr-auto shrink-0 font-semibold">足迹</h1>
            <SpaceSwitcher />
            {listButton}
          </div>
          {cityList}
        </aside>
      ) : (
        <MobileHeader showSpaceSwitcher>{listButton}</MobileHeader>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-1 pb-1 md:p-2">
        <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-xl bg-muted">
          <PlaceMap
            className="isolate size-full"
            center={activeView?.center ?? selection.current ?? bounds[0]}
            servicePoint={selection.current ?? (selected ? placePin(selected) : bounds[0])}
            zoom={activeView?.zoom ?? (world ? 4 : 14)}
            fitPoints={activeView || selection.current ? undefined : bounds}
            pins={pins}
            selectedId={selected?.key}
            onSelect={world ? (id) => (id.startsWith("legacy:") ? choose(UNASSIGNED, id.slice(7)) : choose(id)) : showPlace}
            onDeselect={close}
            current={selection.current}
            onLocate={showCurrent}
            mode={mode}
            onModeChange={setMode}
            global={world}
            internationalOnly={internationalOnly}
            country={city?.country}
            onUnavailableChange={setUnavailable}
            rightInset={lg && panel ? 368 : 0}
            bottomInset={!lg && panel ? panelHeight : 0}
            onViewChange={(center, zoom) => {
              view.current = { center, zoom };
            }}
          />
          <PlaceTagFilter
            tags={tagQuery.data?.tags ?? []}
            selected={filters}
            onRetry={tagQuery.isError ? () => void tagQuery.refetch() : undefined}
            onChange={(ids) => {
              setFilters(ids);
              if (ids.length && selection.place && !tags.get(selection.place)?.some(({ id }) => ids.includes(id))) close();
            }}
          />
          {!activePlaces.length && filters.length > 0 && !tagQuery.isLoading && (
            <button
              type="button"
              onClick={() => setFilters([])}
              className="absolute top-1/3 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-xl border bg-card px-4 py-3 text-sm shadow-md"
            >
              没有匹配的地点 · <span className="text-primary">清空筛选</span>
            </button>
          )}
          {!md && (
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger
                className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-132px)] flex-col items-start gap-0.5 rounded-xl border border-border bg-card px-3 py-2 text-left shadow-md"
                aria-label={`切换城市，当前为${label}`}
              >
                <span className="flex max-w-full items-center gap-1.5 font-semibold">
                  <span className="truncate">{label}</span>
                  {city && city.key === preferred && <DefaultCityBadge />}
                  <ChevronDownIcon className="size-4 shrink-0" />
                </span>
                {city && <span className="text-xs text-muted-foreground">{cityStats(city)}</span>}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="flex max-h-[min(62dvh,var(--available-height))] w-[min(18rem,calc(100vw-32px))] flex-col rounded-xl p-3"
                initialFocus={false}
              >
                {cityList}
              </PopoverContent>
            </Popover>
          )}
          {world && (
            <div className="pointer-events-none absolute top-16 left-3 z-[1] rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium shadow md:top-[4.25rem] md:left-4 md:text-sm">
              {stats}
            </div>
          )}
          {selection.missing && (
            <button type="button" className="absolute bottom-8 left-4 z-10 rounded-lg bg-card px-3 py-2 text-sm shadow" onClick={close}>
              此地点已移除或暂不可见 · 关闭
            </button>
          )}
          {locating && (
            <p role="status" className="absolute top-1/2 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-card px-4 py-2 text-sm shadow">
              正在定位…
            </p>
          )}
          {panel && (
            <PlacePanel
              tags={tags}
              places={activePlaces}
              selected={selected}
              onSelect={showPlace}
              onClose={close}
              onHeight={setPanelHeight}
              onRead={() => {
                if (!selected) return;
                // Preserve the router's own state. Never store the device location or note text.
                const footprint = {
                  owner,
                  filters,
                  anchor: placeAnchor(selected.location),
                  view: selection.current ? undefined : (view.current ?? selection.view),
                };
                window.history.replaceState({ ...window.history.state, footprint }, "");
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}

export default function Footprints() {
  const data = useFootprints();
  const location = useLocation();
  return (
    <section className="flex h-dvh w-full min-w-0 flex-col md:flex-row">
      {data.places.length ? (
        <FootprintMap key={location.key} data={data} />
      ) : (
        <>
          <MobileHeader showSpaceSwitcher />
          <div className="flex min-h-0 flex-1 flex-col px-4 md:pt-5">
            <div className="hidden w-48 items-center justify-between gap-2 md:flex">
              <span className="font-semibold">足迹</span>
              <SpaceSwitcher />
            </div>
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <EarthIcon className="size-10 text-primary" />
              {data.isLoading ? (
                "正在加载足迹…"
              ) : data.isError ? (
                <>
                  <p>暂时无法加载足迹</p>
                  <button type="button" className="text-primary" onClick={() => void data.refetch()}>
                    重新加载
                  </button>
                </>
              ) : (
                <>
                  <h1 className="text-lg font-semibold">还没有足迹</h1>
                  <p className="text-sm text-muted-foreground">写笔记时，点「插入」里的「地点」，就能在这里点亮地图。</p>
                  <Link className="mt-1 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground" to={ROUTES.HOME}>
                    去写笔记
                  </Link>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
