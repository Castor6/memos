import { TagImage } from "@/components/TagImage";
import { isTagImage } from "@/lib/tag-image";

/** Render a memo tag's saved icon or local crop without exposing its image reference as text. */
export function MemoTagIcon({ value, className }: { value?: string; className?: string }) {
  if (!value) return null;
  if (isTagImage(value)) return <TagImage value={value} size={16} className={className} />;
  return (
    <span aria-hidden className={className}>
      {value}
    </span>
  );
}
