import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { userServiceClient } from "@/connect";
import { useAuth } from "@/contexts/AuthContext";
import { getActiveSpace } from "@/lib/personal-space";
import { buildUserSettingName } from "@/lib/resource-names";
import { type UserSetting, UserSetting_Key, type UserSetting_PlaceTagsSetting_Tag } from "@/types/proto/api/v1/user_service_pb";

export type PlaceTag = Pick<UserSetting_PlaceTagsSetting_Tag, "id" | "name" | "icon" | "color">;

interface PlaceTagPatch {
  tags: PlaceTag[];
  assignment?: { placeKey: string; tagIds: string[] };
}

function readPlaceTags(setting: UserSetting) {
  if (setting.value.case !== "placeTagsSetting") throw new Error("Missing place tag settings");
  const { tags, places } = setting.value.value;
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const byPlace = new Map<string, PlaceTag[]>();
  for (const place of places) {
    byPlace.set(
      place.placeKey,
      place.tagIds.map((id) => byId.get(id)).filter((tag) => tag !== undefined),
    );
  }
  return { tags, byPlace };
}

function usePlaceTagOptions() {
  const { currentUser } = useAuth();
  const name = currentUser ? buildUserSettingName(currentUser.name, UserSetting_Key.PLACE_TAGS) : "";
  return queryOptions({
    queryKey: ["place-tags", name, getActiveSpace()] as const,
    enabled: !!currentUser,
    // Memo lists mount many place chips, including when scrolling.
    staleTime: 30_000,
    gcTime: 0,
    queryFn: async ({ signal }) => readPlaceTags(await userServiceClient.getUserSetting({ name }, { signal })),
  });
}

export function usePlaceTagQuery() {
  return useQuery(usePlaceTagOptions());
}

export function usePlaceTags() {
  const options = usePlaceTagOptions();
  const { queryKey } = options;
  const name = queryKey[1];
  const query = useQuery(options);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ tags, assignment }: PlaceTagPatch) => {
      const paths = tags.length ? ["tags"] : [];
      if (assignment) paths.push("places");
      const setting = await userServiceClient.updateUserSetting({
        setting: { name, value: { case: "placeTagsSetting", value: { tags, places: assignment ? [assignment] : [] } } },
        updateMask: { paths },
      });
      return readPlaceTags(setting);
    },
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, data);
    },
  });
  return { query, save, recentKey: JSON.stringify([...queryKey, "recent-icons"]) };
}
