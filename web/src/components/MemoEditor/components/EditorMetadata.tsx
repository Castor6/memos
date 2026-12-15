import { useState } from "react";
import { LocationDialog, LocationDisplayEditor } from "@/components/MemoMetadata";
import { getLocationDisplayText } from "@/components/MemoMetadata/Location/locationHelpers";
import { placeKey } from "@/lib/footprints";
import { Visibility } from "@/types/proto/api/v1/memo_service_pb";
import { useEditorContext, useEditorSelector } from "../state";
import type { EditorMetadataProps } from "../types";

export const EditorMetadata = ({ isComment }: EditorMetadataProps) => {
  const { actions, dispatch } = useEditorContext();
  const visibility = useEditorSelector((s) => s.metadata.visibility);
  const locationsReadonly = useEditorSelector((s) => s.metadata.locationsReadonly);
  const locations = useEditorSelector((s) => s.metadata.locations);
  const [editing, setEditing] = useState<number>();
  if (locationsReadonly || !locations.length) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {locations.map((location, index) => (
        <LocationDisplayEditor
          key={placeKey(location)}
          location={location}
          onEdit={() => setEditing(index)}
          onRemove={() => dispatch(actions.setMetadata({ locations: locations.filter((_, i) => i !== index) }))}
        />
      ))}
      {(isComment || visibility === Visibility.PUBLIC || visibility === Visibility.PROTECTED) && (
        <p className="w-full text-xs text-muted-foreground wrap-anywhere">
          {isComment ? "评论跟随原笔记的可见范围，" : visibility === Visibility.PUBLIC ? "公开笔记" : "站内可见笔记"}
          会向读者显示第一个地点「{getLocationDisplayText(locations[0])}」的名称和坐标。
        </p>
      )}
      {editing !== undefined && (
        <LocationDialog
          locations={locations}
          initial={locations[editing]}
          onClose={() => setEditing(undefined)}
          onConfirm={(next) => dispatch(actions.setMetadata({ locations: locations.map((item, i) => (i === editing ? next : item)) }))}
        />
      )}
    </div>
  );
};
