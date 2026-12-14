import { validPoint } from "./coordinates";
import { project, type Surface } from "./surface";
import type { MapPoint, PlacePin } from "./types";

function symbol(style: string, title: string, count?: number, label?: string) {
  const node = document.createElement("div");
  node.className = `place-symbol ${style}`;
  node.title = title;
  if (count !== undefined) {
    const value = document.createElement("span");
    value.textContent = String(count);
    node.append(value);
  }
  if (label) {
    const tag = document.createElement("span");
    tag.className = "place-label";
    tag.textContent = label;
    node.append(tag);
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
) {
  const remove: (() => void)[] = [];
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
      const radius = Math.max(24, group.length * 5);
      group.forEach((item, index) => {
        const angle = (2 * Math.PI * index) / group.length;
        const content = symbol("", item.name, item.count ?? 1);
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
    const content = symbol(kind, title, cluster ? undefined : (pin.count ?? 1), label);
    remove.push(map.add(pin, content, selected ? 2000 : 100, cluster ? () => expand(pin) : () => select(pin.id)));
  }
  if (current && validPoint(current)) remove.push(map.add(current, symbol("place-current", "当前位置"), 10));
  if (marker && validPoint(marker)) remove.push(map.add(marker, symbol("place-selected place-picked", "所选地点"), 2000, undefined, drag));
  return () => {
    for (const clean of remove) clean();
  };
}
