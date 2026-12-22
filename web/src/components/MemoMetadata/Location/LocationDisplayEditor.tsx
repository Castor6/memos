import { TagIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { PlaceTagDialog } from "@/components/Footprints/PlaceTagDialog";
import { PlaceTagIcon } from "@/components/Footprints/PlaceTagIcon";
import { usePlaceTagQuery } from "@/hooks/usePlaceTags";
import { placeAnchor } from "@/lib/footprints";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";
import { getLocationDisplayText, LOCATION_CHIP } from "./locationHelpers";

interface LocationDisplayEditorProps {
  location: Location;
  onRemove: () => void;
  onEdit: () => void;
}

const LocationDisplayEditor = ({ location, onRemove, onEdit }: LocationDisplayEditorProps) => {
  const displayText = getLocationDisplayText(location);
  const { data } = usePlaceTagQuery();
  const [tagging, setTagging] = useState(false);
  return (
    <div className={LOCATION_CHIP}>
      <button
        type="button"
        className="flex min-w-0 items-center gap-1"
        onClick={onEdit}
        title={displayText}
        aria-label={`编辑地点 ${displayText}`}
      >
        <PlaceTagIcon tag={data?.byPlace.get(placeAnchor(location))?.[0]} size={14} />
        <span className="truncate">{displayText}</span>
      </button>
      <button
        type="button"
        className="p-1 hover:text-foreground"
        onClick={() => setTagging(true)}
        aria-label={`编辑地点标签 ${displayText}`}
        title="编辑地点标签"
      >
        <TagIcon className="size-3.5" />
      </button>
      {tagging && <PlaceTagDialog location={location} onClose={() => setTagging(false)} />}
      <button type="button" className="p-1 -mr-1 hover:text-destructive" onClick={onRemove} aria-label={`移除地点 ${displayText}`}>
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
};

export default LocationDisplayEditor;
