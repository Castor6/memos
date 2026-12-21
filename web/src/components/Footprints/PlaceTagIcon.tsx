import type { PlaceTag } from "@/hooks/usePlaceTags";
import { placeIconColor, placeIconText } from "@/lib/place-icon";
import { cn } from "@/lib/utils";
import { getPlaceTagIcon } from "./placeTagIcons";

interface Props {
  tag?: PlaceTag;
  size?: number;
  className?: string;
}

export function PlaceTagIcon({ tag, size = 16, className }: Props) {
  const icon = tag?.icon ?? "pin";
  const text = placeIconText(icon);
  const Icon = getPlaceTagIcon(icon);
  return (
    <span
      aria-hidden="true"
      className={cn("inline-grid shrink-0 place-items-center font-semibold leading-none", className)}
      style={{ width: size, height: size, color: tag && placeIconColor(tag.color), fontSize: size }}
    >
      {text ?? <Icon size={size} />}
    </span>
  );
}
