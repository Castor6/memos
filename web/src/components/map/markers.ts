import type { LucideIcon } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getPlaceTagIcon } from "@/components/Footprints/placeTagIcons";
import { placeIconText, placeTagLuminance } from "@/lib/place-icon";
import { tagImageId } from "@/lib/tag-image";
import { validPoint } from "./coordinates";
import { project, type Surface } from "./surface";
import type { MapPoint, PlacePin } from "./types";

const iconTemplates = new WeakMap<LucideIcon, Element>();
export type TagImageLoader = (id: string) => Promise<string | undefined>;

function tagIcon(id: string) {
  const text = placeIconText(id);
  if (text) {
    const glyph = document.createElement("span");
    glyph.className = "place-tag-emoji";
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = text;
    return glyph;
  }
  const icon = getPlaceTagIcon(id);
  let svg = iconTemplates.get(icon);
  if (!svg) {
    // Only render the built-in icon. Never interpolate a place or tag name into HTML.
    const template = document.createElement("template");
    template.innerHTML = renderToStaticMarkup(createElement(icon, { size: 16, strokeWidth: 2.25, "aria-hidden": true }));
    svg = template.content.firstElementChild!;
    iconTemplates.set(icon, svg);
  }
  return svg.cloneNode(true);
}

type AttachImage = (node: HTMLElement, id: string) => void;

function symbol(style: string, title: string, count?: number, label?: string, tag?: PlacePin["tag"], attachImage?: AttachImage) {
  const node = document.createElement("div");
  node.className = `place-symbol ${style}`;
  node.title = tag ? `${title} · ${tag.name}` : title;
  if (tag && /^#[0-9a-f]{6}$/i.test(tag.color)) {
    node.classList.add("place-tagged");
    node.style.setProperty("--pin-color", tag.color);
    if (style !== "place-dot") {
      // Keep white strokes where they have at least 3:1 contrast.
      if (placeTagLuminance(tag.color) > 0.3) node.style.color = "#172033";
      node.append(tagIcon(tag.icon));
      const id = tagImageId(tag.icon);
      if (id) attachImage?.(node, id);
    }
  }
  if (count !== undefined) {
    const value = document.createElement("span");
    value.className = "place-count";
    value.textContent = String(count);
    node.append(value);
  }
  if (label) {
    const name = document.createElement("span");
    name.className = "place-label";
    name.textContent = label;
    node.append(name);
  }
  return node;
}

export function drawMarkers(
  map: Surface,
  zoom: number,
  pins: readonly PlacePin[],
  global: boolean,
  selectedId: string | undefined,
  marker: MapPoint | undefined,
  current: MapPoint | undefined,
  select: (id: string) => void,
  expand: (point: MapPoint) => void,
  drag?: (point: MapPoint) => void,
  markerTag?: PlacePin["tag"],
  loadImage?: TagImageLoader,
) {
  const remove: (() => void)[] = [];
  // Leaflet retains offscreen markers while panning. Start private requests only when they enter the map.
  const pending = new WeakMap<Element, string>();
  let observer: IntersectionObserver | undefined;
  const showImage = async (node: Element, id: string) => {
    // Keep the normal marker if the image is missing or the request fails.
    const src = await loadImage?.(id).catch(() => undefined);
    if (!src || !node.firstElementChild) return;
    const image = document.createElement("img");
    image.alt = "";
    image.draggable = false;
    image.src = src;
    node.classList.add("place-image");
    node.firstElementChild.replaceWith(image);
  };
  const attachImage: AttachImage = (node, id) => {
    if (!loadImage) return;
    if (map.domestic || typeof IntersectionObserver === "undefined") {
      void showImage(node, id);
      return;
    }
    observer ??= new IntersectionObserver((entries, source) => {
      for (const { target, isIntersecting } of entries) {
        const imageId = pending.get(target);
        if (!isIntersecting || !imageId) continue;
        source.unobserve(target);
        pending.delete(target);
        void showImage(target, imageId);
      }
    });
    pending.set(node, id);
    observer.observe(node);
  };
  const groups = new Map<string, PlacePin[]>();
  for (const pin of pins) {
    if (!validPoint(pin)) continue;
    const pixel = project(pin, zoom);
    const width = global && zoom < 19 ? 108 : 32;
    const key = pin.id === selectedId ? `pin:${pin.id}` : `${Math.floor(pixel.x / width)}:${Math.floor(pixel.y / 32)}`;
    const group = groups.get(key);
    if (group) group.push(pin);
    else groups.set(key, [pin]);
  }
  for (const group of groups.values()) {
    const pin = group[0];
    if (zoom >= 19 && group.length > 1) {
      // At maximum zoom, fan out coincident venues so every pin stays selectable.
      const radius = Math.max(24, group.length * (group.some((item) => item.tag) ? 6.5 : 5));
      group.forEach((item, index) => {
        const angle = (2 * Math.PI * index) / group.length;
        const content = symbol("", item.name, item.count ?? 1, undefined, item.tag, attachImage);
        content.style.translate = `${radius * Math.cos(angle)}px ${radius * Math.sin(angle)}px`;
        remove.push(map.add(pin, content, 100, () => select(item.id)));
      });
      continue;
    }
    const selected = pin.id === selectedId;
    const cluster = group.length > 1;
    const title = cluster ? `放大查看 ${group.length} 个地点` : `${pin.name} · ${pin.count ?? 1} 篇笔记`;
    const kind = selected ? "place-selected" : cluster ? "place-group" : zoom < 10 ? "place-dot" : "";
    // Keep grouped markers unnumbered. A note can refer to more than one place.
    const label = global && cluster ? `${pin.name} +${group.length - 1}` : global || selected ? pin.name : undefined;
    const content = symbol(kind, title, cluster ? undefined : (pin.count ?? 1), label, cluster ? undefined : pin.tag, attachImage);
    remove.push(map.add(pin, content, selected ? 2000 : 100, cluster ? () => expand(pin) : () => select(pin.id)));
  }
  if (current && validPoint(current)) remove.push(map.add(current, symbol("place-current", "当前位置"), 10));
  if (marker && validPoint(marker)) {
    const style = markerTag ? "place-selected" : "place-selected place-picked";
    remove.push(map.add(marker, symbol(style, "所选地点", undefined, undefined, markerTag, attachImage), 2000, undefined, drag));
  }
  return () => {
    observer?.disconnect();
    for (const clean of remove) clean();
  };
}
