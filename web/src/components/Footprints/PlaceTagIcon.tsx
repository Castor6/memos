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
  const emoji = placeIconText(icon);
  if (emoji) {
    return (
      <span aria-hidden="true" className={cn("place-tag-emoji shrink-0", className)} style={{ fontSize: size }}>
        {emoji}
      </span>
    );
  }
  const Icon = getPlaceTagIcon(icon);
  return <Icon aria-hidden="true" className={cn("shrink-0", className)} style={{ color: tag && placeIconColor(tag.color) }} size={size} />;
}
