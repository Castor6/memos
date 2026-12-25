import { CropIcon, ImageIcon, ImagePlusIcon, RotateCcwIcon } from "lucide-react";
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { tagImagePrefix } from "@/lib/tag-image";
import { CROP_SIZE, type Crop, dragCrop, drawCrop, ICON_SIZE, initialCrop, moveCrop, type Point } from "@/lib/tag-image-crop";

interface Props {
  image?: string;
  label: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
  onCroppingChange?: (active: boolean) => void;
}

interface Draft {
  source: File | string;
  crop?: Crop;
}

const formats = ["image/png", "image/jpeg", "image/webp"];
class InvalidImage extends Error {}

async function decode(source: Draft["source"]) {
  const file = typeof source === "string" ? await (await fetch(source)).blob() : source;
  if (!formats.includes(file.type)) throw new InvalidImage("请选择 PNG、JPG 或 WebP 图片");
  if (file.size > 16 * 1024 * 1024) throw new InvalidImage("请选择不超过 16 MB 的图片");
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const bytes = String.fromCharCode(...header);
  if (
    !bytes.startsWith("\x89PNG\r\n\x1a\n") &&
    !bytes.startsWith("\xff\xd8\xff") &&
    !(bytes.startsWith("RIFF") && bytes.endsWith("WEBP"))
  ) {
    throw new InvalidImage("请选择有效的 PNG、JPG 或 WebP 图片");
  }
  const bitmap = await createImageBitmap(file);
  if (bitmap.width * bitmap.height > 50_000_000) {
    bitmap.close();
    throw new InvalidImage("图片尺寸过大，请选择不超过 5000 万像素的图片");
  }
  return bitmap;
}

function relativePoint(element: HTMLElement, event: MouseEvent) {
  const rect = element.getBoundingClientRect();
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
}

interface CropPanelProps {
  bitmap: ImageBitmap;
  initial?: Crop;
  label: string;
  onConfirm: (url: string, crop: Crop) => void;
  onCancel: () => void;
}

function CropPanel({ bitmap, initial, label, onConfirm, onCancel }: CropPanelProps) {
  const [crop, setCrop] = useState(() => initial ?? initialCrop());
  const [error, setError] = useState(false);
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, Point>());

  useLayoutEffect(() => {
    try {
      drawCrop(canvas.current!, bitmap, crop, 2);
      drawCrop(preview.current!, bitmap, crop, ICON_SIZE / CROP_SIZE);
    } catch {
      setError(true);
    }
  }, [bitmap, crop]);

  useEffect(() => {
    const element = surface.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const anchor = relativePoint(element, event);
      setCrop((old) => moveCrop(bitmap, old, old.zoom * Math.exp(-event.deltaY * 0.002), anchor));
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [bitmap]);

  const release = (event: PointerEvent) => pointers.current.delete(event.pointerId);
  const confirm = () => {
    const url = preview.current?.toDataURL("image/png");
    if (url?.startsWith(tagImagePrefix)) onConfirm(url, crop);
    else setError(true);
  };

  return (
    <>
      <div className="space-y-3">
        <DialogTitle>裁剪图标</DialogTitle>
        <DialogDescription>拖动图片调整位置，滚轮或双指缩放</DialogDescription>
      </div>
      <div
        ref={surface}
        role="group"
        aria-label="调整图片位置"
        aria-description="方向键移动图片，加减键缩放"
        tabIndex={0}
        className="relative mx-auto grid h-[288px] w-full max-w-md shrink-0 cursor-grab touch-none select-none place-items-center overflow-hidden rounded-xl active:cursor-grabbing"
        style={{
          backgroundImage: "conic-gradient(var(--border) 25%, transparent 0 50%, var(--border) 0 75%, transparent 0)",
          backgroundSize: "16px 16px",
        }}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.metaKey || event.altKey) return;
          if (event.key === "+" || event.key === "=" || event.key === "-") {
            event.preventDefault();
            const factor = event.key === "-" ? 1 / 1.2 : 1.2;
            setCrop((old) => moveCrop(bitmap, old, old.zoom * factor));
            return;
          }
          const step = event.shiftKey ? 10 : 1;
          const delta: Record<string, Point> = {
            ArrowLeft: { x: -step, y: 0 },
            ArrowRight: { x: step, y: 0 },
            ArrowUp: { x: 0, y: -step },
            ArrowDown: { x: 0, y: step },
          };
          const offset = delta[event.key];
          if (!offset) return;
          event.preventDefault();
          setCrop((old) => moveCrop(bitmap, old, old.zoom, undefined, offset));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointers.current.size >= 2) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          pointers.current.set(event.pointerId, relativePoint(event.currentTarget, event.nativeEvent));
        }}
        onPointerMove={(event) => {
          const from = pointers.current.get(event.pointerId);
          if (!from) return;
          const other = [...pointers.current.values()].find((point) => point !== from);
          const to = relativePoint(event.currentTarget, event.nativeEvent);
          pointers.current.set(event.pointerId, to);
          setCrop((old) => dragCrop(bitmap, old, from, to, other));
        }}
        onPointerCancel={release}
        onPointerUp={release}
        onLostPointerCapture={release}
      >
        <canvas
          ref={canvas}
          aria-hidden
          width={896}
          height={576}
          className="pointer-events-none absolute top-1/2 left-1/2 h-[288px] w-[448px] max-w-none -translate-x-1/2 -translate-y-1/2"
        />
        <div
          className="pointer-events-none relative outline-2 outline-white shadow-[0_0_0_999px_rgb(0_0_0/55%)]"
          style={{ width: CROP_SIZE, height: CROP_SIZE }}
        >
          <div className="absolute inset-x-1/3 inset-y-0 border-x border-white/60" />
          <div className="absolute inset-x-0 inset-y-1/3 border-y border-white/60" />
        </div>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <span className="mr-2 shrink-0 text-muted-foreground">预览</span>
        <canvas ref={preview} aria-label="裁剪预览" width={ICON_SIZE} height={ICON_SIZE} className="size-5 shrink-0 rounded" />
        <span className="truncate">{label}</span>
        <Button type="button" variant="ghost" className="ml-auto shrink-0" onClick={() => setCrop(initialCrop())}>
          <RotateCcwIcon />
          重置
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          无法裁剪图片，请更换图片后重试。
        </p>
      )}
      <div className="flex justify-end gap-2 border-t pt-4">
        <Button type="button" variant="outline" onClick={onCancel}>
          取消
        </Button>
        <Button type="button" disabled={error} onClick={confirm}>
          确认裁剪
        </Button>
      </div>
    </>
  );
}

export function TagImagePicker({ image, label, onChange, disabled, onCroppingChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft>();
  const [bitmap, setBitmap] = useState<ImageBitmap>();
  const [previous, setPrevious] = useState<Draft & { url: string }>();
  const [error, setError] = useState("");

  useEffect(() => {
    if (!draft) return;
    let disposed = false;
    let active: ImageBitmap | undefined;
    setError("");
    decode(draft.source).then(
      (result) => {
        if (disposed) return result.close();
        active = result;
        setBitmap(result);
      },
      (reason) => {
        if (disposed) return;
        setError(reason instanceof InvalidImage ? reason.message : "图片读取失败，请更换图片后重试。");
        setDraft(undefined);
      },
    );
    return () => {
      disposed = true;
      active?.close();
    };
  }, [draft]);

  useLayoutEffect(() => {
    if (!draft) return;
    onCroppingChange?.(true);
    return () => onCroppingChange?.(false);
  }, [draft, onCroppingChange]);

  useEffect(() => {
    if (disabled || draft) return;
    const target = input.current?.closest<HTMLElement>('[role="dialog"]') ?? document.body;
    const paste = (event: ClipboardEvent) => {
      const file = event.clipboardData?.files[0];
      if (!file || event.defaultPrevented) return;
      event.preventDefault();
      setDraft({ source: file });
    };
    target.addEventListener("paste", paste);
    return () => target.removeEventListener("paste", paste);
  }, [disabled, draft]);

  const cancel = () => {
    setBitmap(undefined);
    setDraft(undefined);
  };
  const busy = disabled || !!draft;
  return (
    <div
      className="space-y-2"
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const file = event.dataTransfer.files[0];
        if (file && !busy) setDraft({ source: file });
      }}
    >
      <input
        ref={input}
        type="file"
        aria-label="上传图标图片"
        hidden
        accept={formats.join(",")}
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file && !busy) setDraft({ source: file });
        }}
      />
      {image ? (
        <div className="flex flex-col items-center gap-5 py-4">
          <img className="size-[min(21dvh,10rem)] rounded-2xl" src={image} alt="当前图片图标" />
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setDraft(previous?.url === image ? previous : { source: image })}
            >
              <CropIcon />
              重新裁剪
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
              <ImageIcon />
              更换图片
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          className="flex h-48 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm hover:bg-muted/50 disabled:opacity-60"
          onClick={() => input.current?.click()}
        >
          <ImagePlusIcon className="mb-2 size-9 text-primary" strokeWidth={1.5} />
          <span className="font-medium">选择图片或拖到这里</span>
          <span className="text-xs text-muted-foreground">支持 PNG、JPG、WebP</span>
        </button>
      )}
      {draft && !bitmap && (
        <p role="status" className="text-sm text-muted-foreground">
          正在读取图片…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {bitmap && draft && (
        <Dialog open onOpenChange={(open) => !open && cancel()}>
          <DialogContent initialFocus finalFocus className="rounded-2xl">
            <CropPanel
              bitmap={bitmap}
              initial={draft.crop}
              label={label}
              onCancel={cancel}
              onConfirm={(url, crop) => {
                setPrevious({ url, source: draft.source, crop });
                cancel();
                onChange(url);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
