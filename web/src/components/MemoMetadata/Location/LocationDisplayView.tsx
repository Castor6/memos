import { useState } from "react";
import { Link } from "react-router-dom";
import { PlaceTagIcon } from "@/components/Footprints/PlaceTagIcon";
import { PlaceMap } from "@/components/map/PlaceMap";
import { useMapMode } from "@/components/map/services";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type PlaceTag, usePlaceTagQuery } from "@/hooks/usePlaceTags";
import { footprintPath, placeAnchor } from "@/lib/footprints";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";
import { getLocationDisplayText, LOCATION_CHIP } from "./locationHelpers";

interface LocationDisplayViewProps {
  location: Location;
  canViewFootprints?: boolean;
}

type ChipProps = LocationDisplayViewProps & { tag?: PlaceTag };

const PlacePreview = ({ location, canViewFootprints, tag }: ChipProps) => {
  const [mode, setMode] = useMapMode();
  const center = { lat: location.latitude, lng: location.longitude };
  return (
    <>
      <PlaceMap
        center={center}
        marker={center}
        markerTag={tag}
        country={location.country}
        mode={mode}
        onModeChange={setMode}
        className="h-56 w-full rounded-lg"
      />
      {canViewFootprints && (
        <Link className="block p-2 text-center text-sm text-primary hover:underline" to={footprintPath(location)}>
          查看同地点的笔记
        </Link>
      )}
    </>
  );
};

const LocationChip = ({ location, canViewFootprints, tag }: ChipProps) => {
  const [open, setOpen] = useState(false);
  const displayText = getLocationDisplayText(location);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" title={displayText} className={LOCATION_CHIP} />}>
        <PlaceTagIcon tag={tag} size={14} />
        <span className="min-w-0 truncate">{displayText}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] rounded-xl">
        {open && <PlacePreview location={location} canViewFootprints={canViewFootprints} tag={tag} />}
      </PopoverContent>
    </Popover>
  );
};

function FootprintChip({ location }: { location: Location }) {
  const { data } = usePlaceTagQuery();
  return <LocationChip location={location} canViewFootprints tag={data?.byPlace.get(placeAnchor(location))?.[0]} />;
}

export default function LocationDisplayView({ location, canViewFootprints }: LocationDisplayViewProps) {
  return canViewFootprints ? <FootprintChip location={location} /> : <LocationChip location={location} />;
}
