import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { amapPosition, loadAMap } from "./amap";
import { fromGCJ, inMainland, validPoint } from "./coordinates";
import { geoapifyKey } from "./providers";
import type { MapPoint } from "./types";

export interface View {
  center: MapPoint;
  zoom: number;
}
interface MapEvents {
  click(point: MapPoint): void;
  move(view: View): void;
  unavailable(value: boolean): void;
  resize(): void;
}
export interface Surface {
  domestic: boolean;
  show(view: View): void;
  add(point: MapPoint, content: HTMLElement, order: number, select?: () => void, drag?: (point: MapPoint) => void): () => void;
  remove(): void;
}

const osmURL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const osmCredit = '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> contributors';
const geoCredit = '<a href="https://www.geoapify.com/">Powered by Geoapify</a> | <a href="https://openmaptiles.org/">© OpenMapTiles</a> ';

function pointOf(latlng: L.LatLng): MapPoint {
  const { lat, lng } = latlng.wrap();
  return { lat, lng };
}

export function leafletSurface(el: HTMLElement, initial: View, events: MapEvents): Surface {
  const key = geoapifyKey();
  const map = L.map(el, {
    center: initial.center,
    zoom: initial.zoom,
    zoomControl: false,
    minZoom: 2,
    maxZoom: 19,
    worldCopyJump: true,
    attributionControl: false,
  });
  L.control.attribution({ prefix: false, position: "bottomleft" }).addTo(map);
  const tiles = L.tileLayer(key ? `https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(key)}` : osmURL, {
    attribution: (key ? geoCredit : "") + osmCredit,
    maxZoom: 19,
    className: "place-tiles",
    updateWhenIdle: true,
  });
  let loaded = 0;
  tiles.on("loading", () => {
    loaded = 0;
  });
  tiles.on("tileload", () => {
    loaded++;
  });
  tiles.on("load", () => events.unavailable(!loaded));
  tiles.addTo(map);
  map.on("click", (event) => events.click(pointOf(event.latlng)));
  const move = () => events.move({ center: pointOf(map.getCenter()), zoom: map.getZoom() });
  map.on("moveend", move);
  let width = el.clientWidth;
  const observer = new ResizeObserver(() => {
    map.invalidateSize();
    if (width !== el.clientWidth) {
      width = el.clientWidth;
      events.resize();
    }
  });
  observer.observe(el);
  return {
    domestic: false,
    show: ({ center, zoom }) => {
      map.setView(center, zoom, { animate: false });
    },
    add(point, content, order, select, drag) {
      const marker = L.marker(point, {
        icon: L.divIcon({
          html: content,
          className: "place-marker",
          iconSize: [32, 32],
          iconAnchor: [16, content.classList.contains("place-selected") ? 38 : 16],
        }),
        interactive: Boolean(select || drag),
        draggable: Boolean(drag),
        keyboard: Boolean(select),
        title: content.title,
        zIndexOffset: order,
      }).addTo(map);
      if (select) {
        marker.on("click", select);
        marker.getElement()?.setAttribute("aria-label", content.title);
      }
      if (drag) marker.on("dragend", () => drag(pointOf(marker.getLatLng())));
      return () => marker.remove();
    },
    remove: () => {
      observer.disconnect();
      // A pending size invalidation can finish after Leaflet has removed its panes.
      map.off("moveend", move);
      map.remove();
    },
  };
}

export async function domesticSurface(el: HTMLElement, initial: View, events: MapEvents, signal: AbortSignal): Promise<Surface> {
  if (!inMainland(initial.center)) throw new Error("超出高德地图范围");
  const sdk = await loadAMap();
  signal.throwIfAborted();
  const map = new sdk.Map(el, {
    center: amapPosition(initial.center),
    zoom: initial.zoom,
    zooms: [3, 19],
    resizeEnable: true,
    viewMode: "2D",
    showOversea: false,
  });
  map.on("complete", () => events.unavailable(false));
  map.on("click", ({ lnglat }) => events.click(fromGCJ(lnglat)));
  map.on("moveend", () => {
    if (!signal.aborted) events.move({ center: fromGCJ(map.getCenter()), zoom: map.getZoom() });
  });
  let width = el.clientWidth;
  const observer = new ResizeObserver(() => {
    if (width !== el.clientWidth) {
      width = el.clientWidth;
      events.resize();
    }
  });
  observer.observe(el);
  return {
    domestic: true,
    show: ({ center, zoom }) => {
      if (inMainland(center)) map.setZoomAndCenter(zoom, amapPosition(center), true);
    },
    add(point, content, order, select, drag) {
      if (!inMainland(point)) return () => {};
      const marker = new sdk.Marker({
        map,
        content,
        position: amapPosition(point),
        anchor: "top-left",
        offset: new sdk.Pixel(0, 0),
        zIndex: order,
        draggable: Boolean(drag),
        clickable: Boolean(select || drag),
        bubble: false,
      });
      if (select) marker.on("click", select);
      if (drag) marker.on("dragend", () => drag(fromGCJ(marker.getPosition())));
      return () => marker.setMap(null);
    },
    remove: () => {
      observer.disconnect();
      map.destroy();
    },
  };
}

export const project = (point: MapPoint, zoom: number) => L.CRS.EPSG3857.latLngToPoint(L.latLng(point), zoom);
const unproject = (point: L.Point, zoom: number) => pointOf(L.CRS.EPSG3857.pointToLatLng(point, zoom));

export function fit(points: readonly MapPoint[], el: HTMLElement, right: number, bottom: number, global: boolean): View | undefined {
  const bounds = L.bounds(points.filter(validPoint).map((point) => project(point, 0)));
  if (!bounds.isValid()) return;
  const span = bounds.getSize();
  const width = Math.max(80, el.clientWidth - right - (global ? 156 : 96));
  const height = Math.max(80, el.clientHeight - bottom - (global ? 180 : 112));
  const level = Math.floor(Math.log2(Math.min(width / span.x, height / span.y)));
  const zoom = Math.min(global ? 6 : 15, Math.max(2, level));
  const offset = L.point(right / 2, bottom / 2 - 15);
  return {
    center: unproject(
      bounds
        .getCenter()
        .multiplyBy(2 ** zoom)
        .add(offset),
      zoom,
    ),
    zoom,
  };
}

export function reveal(view: View, point: MapPoint, el: HTMLElement, right: number, bottom: number): View {
  const center = project(view.center, view.zoom);
  const delta = project(point, view.zoom).subtract(center);
  const width = el.clientWidth / 2;
  const height = el.clientHeight / 2;
  const x = Math.min(width - right - 140, Math.max(42 - width, delta.x));
  const y = Math.min(height - bottom - 45, Math.max(115 - height, delta.y));
  return { center: unproject(center.add(delta).subtract([x, y]), view.zoom), zoom: view.zoom };
}
