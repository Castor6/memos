import { CheckIcon, ChevronDownIcon, TagIcon } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PlaceTag } from "@/hooks/usePlaceTags";
import { cn } from "@/lib/utils";
import { PlaceTagIcon } from "./PlaceTagIcon";

interface Props {
  tags: PlaceTag[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onRetry?: () => void;
}

export function PlaceTagFilter({ tags, selected, onChange, onRetry }: Props) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="筛选地点标签"
        title="筛选地点标签"
        className={cn(
          "absolute top-3 right-16 z-10 flex h-10 items-center gap-2 rounded-xl border border-border/70 bg-background/95 px-2.5 text-sm shadow-sm backdrop-blur hover:bg-background md:right-auto md:left-3 lg:top-4 lg:left-4",
          selected.length && "text-primary ring-1 ring-primary",
        )}
      >
        <TagIcon className="size-5" />
        <span className="hidden md:inline">地点标签</span>
        {selected.length > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-4 rounded-full bg-primary px-1 text-xs text-primary-foreground md:static">
            {selected.length}
          </span>
        )}
        <ChevronDownIcon className="hidden size-4 md:inline" />
      </PopoverTrigger>
      <PopoverContent
        aria-label="地点标签筛选"
        className="max-h-[min(60dvh,var(--available-height))] w-56 overflow-y-auto rounded-xl p-2"
        initialFocus={false}
      >
        <div className="flex items-center justify-between px-2 py-1.5 text-xs text-muted-foreground">
          <span>匹配任一标签</span>
          <button
            type="button"
            className="text-primary disabled:text-muted-foreground/60"
            disabled={!selected.length}
            onClick={() => onChange([])}
          >
            清空
          </button>
        </div>
        {onRetry ? (
          <button type="button" className="p-2 text-sm" onClick={onRetry}>
            加载失败，点击重试
          </button>
        ) : !tags.length ? (
          <p className="p-2 text-sm">正在加载标签…</p>
        ) : (
          tags.map((tag) => {
            const checked = selected.includes(tag.id);
            return (
              <button
                type="button"
                key={tag.id}
                aria-pressed={checked}
                className="flex h-10 w-full items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted aria-pressed:bg-muted/60"
                onClick={() => onChange(checked ? selected.filter((id) => id !== tag.id) : [...selected, tag.id])}
              >
                <PlaceTagIcon tag={tag} size={18} />
                <span className="truncate">{tag.name}</span>
                {checked && <CheckIcon className="ml-auto size-4 shrink-0 text-primary" />}
              </button>
            );
          })
        )}
      </PopoverContent>
    </Popover>
  );
}
