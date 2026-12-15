import { MapPinIcon, XIcon } from "lucide-react";
import type { Location } from "@/types/proto/api/v1/memo_service_pb";
import { getLocationDisplayText, LOCATION_CHIP } from "./locationHelpers";

interface LocationDisplayEditorProps {
  location: Location;
  onRemove: () => void;
  onEdit: () => void;
}

const LocationDisplayEditor = ({ location, onRemove, onEdit }: LocationDisplayEditorProps) => {
  const displayText = getLocationDisplayText(location);
  return (
    <div className={LOCATION_CHIP}>
      <button
        type="button"
        className="flex min-w-0 items-center gap-1"
        onClick={onEdit}
        title={displayText}
        aria-label={`编辑地点 ${displayText}`}
      >
        <MapPinIcon className="size-3.5 shrink-0" />
        <span className="truncate">{displayText}</span>
      </button>
      <button type="button" className="p-1 -mr-1 hover:text-destructive" onClick={onRemove} aria-label={`移除地点 ${displayText}`}>
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
};

export default LocationDisplayEditor;
