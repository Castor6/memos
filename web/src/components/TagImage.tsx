import { ImageOffIcon } from "lucide-react";
import { Suspense } from "react";
import { useTagImage } from "@/hooks/useTagImage";
import { cn } from "@/lib/utils";
import { lazyWithReload } from "@/utils/lazy";

const TagImagePicker = lazyWithReload(async () => ({ default: (await import("./TagImagePicker")).TagImagePicker }));

interface ImageProps {
  value: string;
  size?: number;
  className?: string;
}

export function TagImage({ value, size = 16, className }: ImageProps) {
  const { src, failed } = useTagImage(value);
  if (failed) return <ImageOffIcon aria-hidden size={size} className={cn("shrink-0 text-muted-foreground", className)} />;
  // Decorative tags must stay out of the memo attachment gallery and copied text.
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block shrink-0 bg-contain bg-center bg-no-repeat align-middle", className)}
      style={{ width: size, height: size, borderRadius: size / 5, backgroundImage: src ? `url("${src}")` : undefined }}
    />
  );
}

interface InputProps {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onCroppingChange: (active: boolean) => void;
  disabled?: boolean;
}

export function TagImageInput({ value, ...props }: InputProps) {
  const { src, failed, loading } = useTagImage(value);
  const fallback = <p className="py-8 text-center text-sm text-muted-foreground">正在加载图片…</p>;
  if (loading) return fallback;
  return (
    <Suspense fallback={fallback}>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          原图标加载失败，可以重新选择图片。
        </p>
      )}
      <TagImagePicker image={src} {...props} />
    </Suspense>
  );
}
