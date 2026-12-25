import { base64Encode } from "@bufbuild/protobuf/wire";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { userServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { getActiveSpace } from "@/lib/personal-space";
import { isTagImage, tagImageId, tagImagePrefix } from "@/lib/tag-image";

function imageOptions(user: string, space: string, id: string) {
  return queryOptions({
    queryKey: ["tag-image", user, space, id] as const,
    queryFn: async ({ signal }) => {
      const { content } = await userServiceClient.getTagImage({ id }, { signal, headers: { "X-Memos-Space": space } });
      return tagImagePrefix + base64Encode(content);
    },
    // Replacing the image always creates a new reference.
    staleTime: Infinity,
    enabled: !!user && !!id,
  });
}

export function useTagImage(value: string) {
  const user = useCurrentUser();
  const id = tagImageId(value);
  const query = useQuery(imageOptions(user?.name ?? "", getActiveSpace(), id ?? ""));
  const src = id ? query.data : isTagImage(value) ? value : undefined;
  return { src, failed: query.isError, loading: query.isLoading };
}

// Map providers own their marker DOM. Resolve visible markers through the same private cache.
export function useTagImageLoader() {
  const client = useQueryClient();
  const user = useCurrentUser()?.name;
  const space = getActiveSpace();
  return useCallback(
    (id: string) => (user ? client.fetchQuery(imageOptions(user, space, id)) : Promise.resolve(undefined)),
    [client, user, space],
  );
}
