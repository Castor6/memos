import { Suspense } from "react";
import { useMapConfig } from "@/hooks/useMapConfig";
import { useTagImageLoader } from "@/hooks/useTagImage";
import { cn } from "@/lib/utils";
import { lazyWithReload } from "@/utils/lazy";
import type { PlaceMapProps } from "./types";

const MapCanvas = lazyWithReload(() => import("./MapCanvas"));

export function PlaceMap(props: PlaceMapProps) {
  const config = useMapConfig();
  const loadTagImage = useTagImageLoader();
  const fallback = <div className={cn("size-full bg-muted", props.className)} />;
  if (config.isLoading) return fallback;
  return (
    <Suspense fallback={fallback}>
      <MapCanvas
        {...props}
        loadTagImage={loadTagImage}
        keys={config.isError ? undefined : config.data}
        retryConfig={config.isError && !props.onChange ? config.refetch : undefined}
      />
    </Suspense>
  );
}
