import { create } from "@bufbuild/protobuf";
import { useEffect, useMemo, useState } from "react";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useDebouncedEffect } from "@/hooks/useDebouncedEffect";
import { useMemos } from "@/hooks/useMemoQueries";
import { DEFAULT_LIST_MEMOS_PAGE_SIZE } from "@/lib/constants";
import { getActiveSpace } from "@/lib/personal-space";
import { buildMemoCreatorFilter } from "@/lib/resource-names";
import {
  type Memo,
  type MemoRelation,
  MemoRelation_MemoSchema,
  MemoRelation_Type,
  MemoRelationSchema,
  Visibility,
} from "@/types/proto/api/v1/memo_service_pb";

interface UseLinkMemoParams {
  isOpen: boolean;
  isTodo?: boolean;
  sourceVisibility: Visibility;
  isComment?: boolean;
  currentMemoName?: string;
  existingRelations: MemoRelation[];
  onAddRelation: (relation: MemoRelation) => void;
}

function referenceSnippet(memo: Memo, sourceVisibility: Visibility, isComment?: boolean) {
  if (memo.mcpHidden) return "私密内容";
  // Comments inherit their parent's audience, regardless of the editor's default visibility.
  if (isComment) return "引用";
  if (sourceVisibility === Visibility.PRIVATE || memo.visibility === Visibility.PUBLIC) return memo.snippet;
  if (sourceVisibility === Visibility.PROTECTED && memo.visibility === Visibility.PROTECTED) return memo.snippet;
  return "引用";
}

export const useLinkMemo = ({
  isOpen,
  isTodo,
  sourceVisibility,
  isComment,
  currentMemoName,
  existingRelations,
  onAddRelation,
}: UseLinkMemoParams) => {
  const user = useCurrentUser();
  const [searchText, setSearchText] = useState("");
  const [query, setQuery] = useState("");
  useDebouncedEffect(() => setQuery(searchText), 300, [searchText]);

  const creator = buildMemoCreatorFilter(user?.name ?? "");
  const filter = [creator, query && `content.contains(${JSON.stringify(query)})`].filter(Boolean).join(" && ");
  const enabled = isOpen && !!creator && query === searchText;
  const request = { pageSize: DEFAULT_LIST_MEMOS_PAGE_SIZE, filter };
  const notes = useMemos({ ...request, isTodo: false }, { enabled });
  const todos = useMemos({ ...request, isTodo: true }, { enabled: enabled && !isTodo });
  const space = getActiveSpace();
  const canReference = (memo: Memo) =>
    memo.name !== currentMemoName && memo.creator === user?.name && memo.space === space && !(isTodo && memo.isTodo);
  const filteredMemos = enabled
    ? [...(notes.data?.memos ?? []), ...(!isTodo ? (todos.data?.memos ?? []) : [])]
        .filter(canReference)
        .sort((a, b) => Number((b.createTime?.seconds ?? 0n) - (a.createTime?.seconds ?? 0n)))
    : [];
  const isFetching = query !== searchText || notes.isFetching || (!isTodo && todos.isFetching);

  const linkedMemoNames = useMemo(() => new Set(existingRelations.map((r) => r.relatedMemo?.name)), [existingRelations]);

  const isAlreadyLinked = (memoName: string): boolean => linkedMemoNames.has(memoName);

  useEffect(() => {
    if (!isOpen) {
      setSearchText("");
      setQuery("");
    }
  }, [isOpen]);

  const addMemoRelation = (memo: Memo) => {
    if (!canReference(memo) || isAlreadyLinked(memo.name)) return;
    const relation = create(MemoRelationSchema, {
      type: MemoRelation_Type.REFERENCE,
      relatedMemo: create(MemoRelation_MemoSchema, {
        name: memo.name,
        snippet: referenceSnippet(memo, sourceVisibility, isComment),
      }),
    });
    onAddRelation(relation);
  };

  return {
    searchText,
    setSearchText,
    isFetching,
    filteredMemos,
    addMemoRelation,
    isAlreadyLinked,
  };
};
