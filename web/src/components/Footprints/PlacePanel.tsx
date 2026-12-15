import { timestampDate } from "@bufbuild/protobuf/wkt";
import { MapPinIcon, XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import MemoPrivacyGuard from "@/components/MemoPrivacyGuard";
import { countMemos, type FootprintPlace } from "@/lib/footprints";
import { getAttachmentThumbnailUrl } from "@/utils/attachment";

interface PlacePanelProps {
  places: FootprintPlace[];
  selected?: FootprintPlace;
  onClose: () => void;
  onSelect: (key: string) => void;
  onRead: () => void;
  onHeight: (height: number) => void;
}

function shortDate(date: Date) {
  return date.toLocaleDateString("zh-CN", {
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    month: "long",
    day: "numeric",
  });
}

export default function PlacePanel({ places, selected, onClose, onSelect, onRead, onHeight }: PlacePanelProps) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!panel.current) return;
    const observer = new ResizeObserver(([entry]) => onHeight(entry.target.clientHeight));
    observer.observe(panel.current);
    return () => observer.disconnect();
  }, [onHeight]);
  return (
    <section
      ref={panel}
      aria-label={selected ? "地点笔记" : "地点列表"}
      className="absolute inset-x-0 bottom-0 z-10 flex max-h-[40dvh] flex-col rounded-2xl border border-border bg-card px-4 pb-2 shadow-lg lg:inset-auto lg:top-[76px] lg:right-4 lg:max-h-[calc(100%-160px)] lg:w-[340px] lg:px-5"
    >
      <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25 lg:hidden" />
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-border py-3 lg:py-4">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{selected ? selected.location.placeholder || "未命名地点" : "地点列表"}</h2>
          <p className="mt-1 truncate text-[13px] text-muted-foreground">
            {selected
              ? `${selected.location.city || "待补充城市"} · ${selected.memos.length} 篇笔记`
              : `${places.length} 个地点 · ${countMemos(places)} 篇笔记`}
          </p>
        </div>
        <button
          type="button"
          className="-mr-1 flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
          aria-label="关闭面板"
          onClick={onClose}
        >
          <XIcon className="size-5" />
        </button>
      </header>
      <div key={selected?.key} className="min-h-0 divide-y divide-border overflow-y-auto overscroll-contain">
        {selected
          ? selected.memos.map((memo) => {
              const photo = memo.attachments.find((file) => file.type.startsWith("image/"));
              return (
                <MemoPrivacyGuard key={memo.name} memo={memo}>
                  <Link
                    className="flex items-start gap-3 py-3 text-sm hover:text-primary"
                    to={`/${memo.name}`}
                    state={{ referenceNavigation: true }}
                    onClick={onRead}
                  >
                    <div className="min-w-0 flex-1">
                      {memo.createTime && (
                        <time className="mb-1 block text-xs text-muted-foreground">{shortDate(timestampDate(memo.createTime))}</time>
                      )}
                      <p className="line-clamp-3 break-words leading-relaxed">{memo.snippet || memo.content || "查看笔记"}</p>
                    </div>
                    {photo && (
                      <img
                        className="h-20 w-24 shrink-0 rounded-lg object-cover"
                        loading="lazy"
                        alt=""
                        src={getAttachmentThumbnailUrl(photo)}
                      />
                    )}
                  </Link>
                </MemoPrivacyGuard>
              );
            })
          : places.map((place) => (
              <button
                type="button"
                key={place.key}
                className="flex w-full items-center gap-2 py-3 text-left text-sm hover:text-primary"
                onClick={() => onSelect(place.key)}
              >
                <MapPinIcon className="size-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">{place.location.placeholder || "未命名地点"}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{place.memos.length} 篇笔记</span>
              </button>
            ))}
      </div>
    </section>
  );
}
