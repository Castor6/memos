import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { memoServiceClient } from "@/connect";
import { useAuth } from "@/contexts/AuthContext";
import { privateMemoKey, usePrivateMemoVisibility } from "@/contexts/PrivateMemoVisibilityContext";
import { memoKeys } from "@/hooks/useMemoQueries";
import { collectFootprints } from "@/lib/footprints";
import { getActiveSpace } from "@/lib/personal-space";
import { buildMemoCreatorFilter } from "@/lib/resource-names";
import { findTagMetadata } from "@/lib/tag";
import { State } from "@/types/proto/api/v1/common_pb";
import type { Memo } from "@/types/proto/api/v1/memo_service_pb";

export function useFootprints(enabled = true) {
  const { currentUser: user, userTagsSetting, isInitialized } = useAuth();
  const { showAll, revealed } = usePrivateMemoVisibility();
  const query = useQuery({
    queryKey: [...memoKeys.lists(), "footprints", user?.name, getActiveSpace()],
    enabled: enabled && !!user && isInitialized,
    // History is sensitive and must not outlive the picker or map that requested it.
    gcTime: 0,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const memos: Memo[] = [];
      if (!user) return { memos };
      const filter = `${buildMemoCreatorFilter(user.name)} && has_location`;
      let pageToken = "";
      do {
        const page = await memoServiceClient.listMemos(
          { state: State.NORMAL, filter, orderBy: "create_time desc", pageSize: 200, pageToken },
          { signal },
        );
        memos.push(...page.memos);
        pageToken = page.nextPageToken;
      } while (pageToken);
      return { memos };
    },
  });
  const footprints = useMemo(() => {
    if (!isInitialized || query.isError || !user) return collectFootprints([]);
    const visible = query.data?.memos.filter((memo) => {
      if (memo.creator !== user.name || memo.parent || memo.isTodo || memo.state !== State.NORMAL) return false;
      if (memo.mcpHidden && !showAll && !revealed.has(privateMemoKey(memo))) return false;
      return !memo.tags.some((tag) => userTagsSetting && findTagMetadata(tag, userTagsSetting)?.blurContent);
    });
    return collectFootprints(visible ?? []);
  }, [query.data, query.isError, isInitialized, user, userTagsSetting, showAll, revealed]);
  return { ...footprints, isLoading: query.isLoading, isError: query.isError, refetch: query.refetch };
}
