import { CheckIcon, ChevronDownIcon, LayersIcon, LocateFixedIcon, MinusIcon, PlusIcon } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { inMainland, validPoint } from "./coordinates";
import { drawMarkers, type TagImageLoader } from "./markers";
import { amapOutside, providerFor } from "./providers";
import { domesticSurface, fit, leafletSurface, project, reveal, type Surface, type View } from "./surface";
import type { MapKeys, MapMode, PlaceMapProps } from "./types";
import "./map.css";

const modes: Record<MapMode, string> = { auto: "自动选择", amap: "高德地图", international: "国际地图" };
const control = "rounded-xl border border-border/70 bg-background/95 text-foreground shadow-sm backdrop-blur";
const button = "grid size-10 place-items-center rounded-xl hover:bg-muted focus-visible:outline-primary";
const initialZoom = (zoom: number) => Math.max(2, Math.min(19, zoom));

export default function MapCanvas({
  center,
  recenterKey,
  servicePoint = center,
  keys,
  loadTagImage,
  retryConfig,
  zoom = 15,
  fitPoints,
  pins,
  selectedId,
  onSelect,
  marker,
  markerTag,
  current,
  onChange,
  onLocate,
  onViewChange,
  onDeselect,
  onUnavailableChange,
  country,
  global = false,
  internationalOnly = false,
  compact = Boolean(onChange || marker),
  className,
  mode: preference,
  onModeChange,
  bottomInset = 0,
  rightInset = 0,
}: PlaceMapProps & { keys?: MapKeys; retryConfig?: () => void; loadTagImage?: TagImageLoader }) {
  const el = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ center, zoom: initialZoom(zoom) });
  const [visible, setVisible] = useState(view.current);
  const [map, setMap] = useState<Surface>();
  const activeMap = useRef<Surface | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const hasAmap = Boolean(keys?.amapJsKey);
  // Restrict this view without overwriting the user's preference for the next city.
  const mode = internationalOnly ? "international" : preference;
  const displayedMode = preference === "auto" ? "auto" : mode;
  // Panning and zooming update the viewport, never the destination.
  const provider = providerFor(mode, servicePoint, hasAmap, country);
  const domestic = provider === "amap" && hasAmap;
  const tileKey = domestic ? keys?.amapJsKey : provider === "international" ? keys?.geoapifyApiKey : undefined;
  const warning =
    provider === "outside"
      ? amapOutside
      : provider === "amap" && !domestic
        ? "高德地图未启用，暂用开放底图"
        : displayedMode === "international" && !keys?.geoapifyApiKey
          ? "国际地点搜索未启用，使用开放底图"
          : "";

  const moved = useEffectEvent((next: View) => {
    if (!validPoint(next.center)) return;
    view.current = next;
    setVisible(next);
    onViewChange?.(next.center, next.zoom);
  });
  const initialView = useEffectEvent(() => {
    // A manually reselected domestic map cannot start at a panned overseas center.
    if (domestic && !inMainland(view.current.center)) {
      const { lat, lng } = servicePoint;
      moved({ center: { lat, lng }, zoom: view.current.zoom });
    }
    return view.current;
  });
  const click = useEffectEvent((point: typeof center) => {
    onDeselect?.();
    if (validPoint(point)) onChange?.(point);
  });
  const report = useEffectEvent((failed: boolean) => onUnavailableChange?.(failed));
  useEffect(() => {
    report(unavailable);
  }, [unavailable]);

  const reposition = useEffectEvent((fitChanged: boolean) => {
    const extent =
      fitChanged && fitPoints?.length ? fit(fitPoints, el.current!, rightInset, 0, { global, mainland: !internationalOnly }) : undefined;
    const next = extent || { center, zoom: initialZoom(zoom) };
    view.current = next;
    setVisible(next);
    if (map && map === activeMap.current && map.domestic === domestic) map.show(next);
    if (extent) onViewChange?.(extent.center, extent.zoom);
  });
  const resize = useEffectEvent(() => {
    if (fitPoints?.length) reposition(true);
  });
  const lastFit = useRef<PlaceMapProps["fitPoints"]>(undefined);
  useLayoutEffect(() => {
    const changed = lastFit.current !== fitPoints;
    lastFit.current = fitPoints;
    if (changed || !fitPoints?.length) reposition(changed);
  }, [center.lat, center.lng, zoom, fitPoints, recenterKey]);

  useEffect(() => {
    const target = el.current!;
    const controller = new AbortController();
    const { signal } = controller;
    setUnavailable(false);
    const unavailable = (failed: boolean) => {
      if (signal.aborted) return;
      clearTimeout(timer);
      setUnavailable(failed);
    };
    const timer = setTimeout(() => unavailable(true), 15000);
    const events = { click, move: moved, unavailable, resize };
    const initial = initialView();
    const ready = (instance: Surface) => {
      if (signal.aborted) return instance.remove();
      activeMap.current = instance;
      // A GPS fix or a new selection can arrive while the SDK is loading.
      if (view.current !== initial) instance.show(view.current);
      setMap(instance);
    };
    if (domestic) {
      domesticSurface(target, initial, events, signal, tileKey)
        .then(ready)
        .catch(() => unavailable(true));
    } else {
      ready(leafletSurface(target, initial, events, tileKey));
    }
    return () => {
      controller.abort();
      clearTimeout(timer);
      activeMap.current?.remove();
      activeMap.current = undefined;
      setMap(undefined);
    };
  }, [domestic, tileKey, retry]);

  const select = useEffectEvent((id: string) => onSelect?.(id));
  const drag = useEffectEvent((point: typeof center) => onChange?.(point));
  const editable = Boolean(onChange);
  useEffect(() => {
    if (!map || map !== activeMap.current || map.domestic !== domestic) return;
    let displayed = pins ?? [];
    if (domestic) {
      const { clientWidth, clientHeight } = el.current!;
      const origin = project(visible.center, visible.zoom);
      displayed = displayed.filter((pin) => {
        if (!inMainland(pin)) return false;
        const delta = project(pin, visible.zoom).subtract(origin);
        return Math.abs(delta.x) <= clientWidth / 2 + 48 && Math.abs(delta.y) <= clientHeight / 2 + 48;
      });
    }
    return drawMarkers(
      map,
      visible.zoom,
      displayed,
      global,
      selectedId,
      marker,
      current,
      select,
      (point) => map.show({ center: point, zoom: initialZoom(visible.zoom + 2) }),
      editable ? drag : undefined,
      markerTag,
      loadTagImage,
    );
  }, [
    map,
    domestic,
    domestic && visible.center,
    visible.zoom,
    pins,
    global,
    selectedId,
    marker?.lat,
    marker?.lng,
    markerTag,
    loadTagImage,
    current?.lat,
    current?.lng,
    editable,
  ]);

  const selected = pins?.find((pin) => pin.id === selectedId);
  // An initial selection with an explicit viewport is a return from a note.
  // Honor the user's pan and zoom, even if the pin sits near an edge.
  const restoredPin = useRef(fitPoints?.length ? undefined : selectedId);
  useEffect(() => {
    if (restoredPin.current && restoredPin.current === selected?.id) return;
    restoredPin.current = undefined;
    if (!map || map !== activeMap.current || !selected || map.domestic !== domestic) return;
    const next = reveal(view.current, selected, el.current!, rightInset, 0);
    const previous = view.current.center;
    if (Math.abs(previous.lat - next.center.lat) + Math.abs(previous.lng - next.center.lng) <= 1e-7) return;
    // The smallest pan that reveals a coastal pin can still end offshore.
    map.show(domestic && !inMainland(next.center) ? { center: selected, zoom: next.zoom } : next);
  }, [map, domestic, selected?.id, selected?.lat, selected?.lng, rightInset, bottomInset]);

  return (
    <div className={cn("place-map relative isolate h-full overflow-hidden bg-muted", className)}>
      {/* AMap positions its host relatively and leaves styles behind after destroy. */}
      <div className="absolute inset-0 z-0" style={{ bottom: bottomInset }}>
        <div key={domestic ? "amap" : "leaflet"} className="size-full bg-muted!" ref={el} />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="地图服务"
          title={modes[displayedMode]}
          className={cn(
            control,
            "absolute z-2 flex h-10 items-center justify-center gap-2 px-2.5 text-sm hover:bg-background",
            compact ? "right-2 top-2" : "right-3 top-3 lg:top-4 lg:right-4",
          )}
        >
          <LayersIcon className="size-5" />
          {!compact && (
            <>
              <span className="hidden lg:inline">{modes[displayedMode]}</span>
              <ChevronDownIcon className="hidden size-4 lg:block" />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40 rounded-xl">
          {(Object.keys(modes) as MapMode[]).map((choice) => (
            <DropdownMenuItem
              key={choice}
              disabled={internationalOnly && choice === "amap"}
              onClick={() => onModeChange(choice)}
              className="justify-between gap-4 rounded-lg py-2"
            >
              {modes[choice]}
              {displayedMode === choice && <CheckIcon className="size-4 text-emerald-500" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <div
        className="absolute z-1 flex flex-col gap-2"
        style={{ bottom: bottomInset + (compact ? 18 : 22), right: rightInset + (compact ? 8 : 14) }}
      >
        {!compact && (
          <div className={cn(control, "hidden divide-y divide-border lg:block")}>
            <button className={button} type="button" aria-label="放大地图" onClick={() => map?.zoomBy(1)}>
              <PlusIcon className="size-5" />
            </button>
            <button className={button} type="button" aria-label="缩小地图" onClick={() => map?.zoomBy(-1)}>
              <MinusIcon className="size-5" />
            </button>
          </div>
        )}
        {onLocate && (
          <button type="button" className={cn(control, button)} aria-label="定位当前位置" onClick={onLocate}>
            <LocateFixedIcon className="size-5" />
          </button>
        )}
      </div>
      {(retryConfig || unavailable || warning) && (
        <div
          role="status"
          className={cn(control, "absolute left-2 z-1 max-w-[calc(100%-4rem)] px-2.5 py-1.5 text-xs")}
          style={{ bottom: bottomInset + 20 }}
        >
          {retryConfig || unavailable ? (
            <>
              {retryConfig ? "地图服务配置加载失败" : "底图加载失败"}{" "}
              <button
                type="button"
                onClick={() => (retryConfig ? retryConfig() : setRetry((n) => n + 1))}
                className="text-primary underline"
              >
                重试
              </button>
            </>
          ) : (
            warning
          )}
        </div>
      )}
    </div>
  );
}
