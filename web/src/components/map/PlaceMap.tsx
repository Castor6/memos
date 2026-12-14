import { Suspense } from "react";
import { cn } from "@/lib/utils";
import { lazyWithReload } from "@/utils/lazy";
import type { PlaceMapProps } from "./types";

const MapCanvas = lazyWithReload(() => import("./MapCanvas"));

export const PlaceMap = (props: PlaceMapProps) => (
  <Suspense fallback={<div className={cn("size-full bg-muted", props.className)} />}>
    <MapCanvas {...props} />
  </Suspense>
);
