import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLinkMemo } from "@/components/MemoEditor/hooks/useLinkMemo";
import { memoService } from "@/components/MemoEditor/services/memoService";
import { createInitialState } from "@/components/MemoEditor/state";
import { fileMarkdown, REFERENCE_TITLE } from "@/lib/inline-media";
import { type MemoRelation, MemoRelation_Type, MemoSchema, Visibility } from "@/types/proto/api/v1/memo_service_pb";
import { extractTasksFromAst } from "@/utils/markdown-manipulation";

const clients = vi.hoisted(() => ({ listMemos: vi.fn(), createMemo: vi.fn(), getMemo: vi.fn(), updateMemo: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: clients, userServiceClient: {}, shortcutServiceClient: {} }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => ({ name: "users/me" }) }));

const note = create(MemoSchema, { name: "memos/note", creator: "users/me", snippet: "- [x] quoted", createTime: { seconds: 1n } });
const todo = create(MemoSchema, { name: "memos/todo", creator: "users/me", isTodo: true, snippet: "Task", createTime: { seconds: 2n } });
const otherSpace = create(MemoSchema, { name: "memos/other", creator: "users/me", space: "work" });

function setup(isTodo: boolean, sourceVisibility = Visibility.PRIVATE, isComment = false) {
  const client = new QueryClient();
  const wrapper = ({ children }: PropsWithChildren) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const onAddRelation = vi.fn<(relation: MemoRelation) => void>();
  const { result } = renderHook(
    () =>
      useLinkMemo({
        isOpen: true,
        isTodo,
        sourceVisibility,
        isComment,
        currentMemoName: "memos/current",
        existingRelations: [],
        onAddRelation,
      }),
    { wrapper },
  );
  return { result, onAddRelation };
}

describe("memo and todo references", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clients.listMemos.mockImplementation(async ({ isTodo }) => ({
      memos: isTodo ? [todo] : [note, otherSpace, { ...note, name: "memos/current" }, { ...note, creator: "users/other" }],
    }));
    clients.createMemo.mockImplementation(async ({ memo }) => memo);
    clients.updateMemo.mockImplementation(async ({ memo }) => memo);
  });

  it.each([true, false])("searches and saves allowed targets for isTodo=%s", async (isTodo) => {
    const { result, onAddRelation } = setup(isTodo);
    const expected = isTodo ? [note] : [todo, note];
    await waitFor(() => expect(result.current.filteredMemos).toEqual(expected));
    expect(clients.listMemos.mock.calls.map(([request]) => request.isTodo)).toEqual(isTodo ? [false] : [false, true]);
    clients.listMemos.mockClear();
    act(() => result.current.setSearchText('a"b'));
    await waitFor(() => expect(result.current.filteredMemos).toEqual(expected));
    expect(clients.listMemos).toHaveBeenCalledTimes(expected.length);
    for (const [request] of clients.listMemos.mock.calls) {
      expect(request.filter).toBe('creator == "users/me" && content.contains("a\\"b")');
    }
    if (isTodo) result.current.addMemoRelation(todo);
    result.current.addMemoRelation(otherSpace);
    expect(onAddRelation).not.toHaveBeenCalled();
    const target = expected[0];
    result.current.addMemoRelation(target);
    const relation = onAddRelation.mock.calls[0][0];
    expect(relation).toMatchObject({ type: MemoRelation_Type.REFERENCE, relatedMemo: { name: target.name, snippet: target.snippet } });
    const state = createInitialState();
    state.metadata = { ...state.metadata, isTodo, relations: [relation] };
    state.content = `- [ ] own\n\n${fileMarkdown(`/${target.name}`, REFERENCE_TITLE, target.snippet)}`;
    await memoService.save(state, {});
    expect(clients.createMemo.mock.calls[0][0].memo).toMatchObject({ isTodo, relations: [relation] });
    expect(extractTasksFromAst(state.content)).toEqual([{ lineNumber: 0, checked: false }]);
  });

  it.each([
    [Visibility.PRIVATE, Visibility.PRIVATE, true, false, "私密内容"],
    [Visibility.PUBLIC, Visibility.PUBLIC, true, false, "私密内容"],
    [Visibility.PUBLIC, Visibility.PRIVATE, false, false, "引用"],
    [Visibility.PROTECTED, Visibility.PRIVATE, false, false, "引用"],
    [Visibility.PUBLIC, Visibility.PROTECTED, false, false, "引用"],
    [Visibility.PRIVATE, Visibility.PRIVATE, false, true, "引用"],
    [Visibility.PROTECTED, Visibility.PROTECTED, false, false, note.snippet],
    [Visibility.PUBLIC, Visibility.PUBLIC, false, false, note.snippet],
  ] as const)("limits snapshots for source %s, target %s, hidden %s, comment %s", (source, target, mcpHidden, isComment, expected) => {
    const { result, onAddRelation } = setup(false, source, isComment);
    result.current.addMemoRelation({ ...note, visibility: target, mcpHidden });
    expect(onAddRelation.mock.calls[0][0].relatedMemo).toMatchObject({ name: note.name, snippet: expected });
  });

  it("keeps only exact reference URLs, ignoring ordinary links and code examples", async () => {
    const memo = create(MemoSchema, {
      name: "memos/trip-list",
      isTodo: true,
      explicitTags: true,
      content: "- [ ] Visit",
      relations: ["memos/trip", "memos/trip-2026"].map((name) => ({
        memo: { name: "memos/trip-list" },
        relatedMemo: { name },
        type: MemoRelation_Type.REFERENCE,
      })),
    });
    clients.getMemo.mockResolvedValue(memo);
    const state = { ...createInitialState(), ...memoService.fromMemo(memo) };
    const example = fileMarkdown("/memos/trip", REFERENCE_TITLE, "Not a card");
    state.content = `- [ ] [link](/memos/trip) \`${example}\`\n\n  ${fileMarkdown("/memos/trip-2026", REFERENCE_TITLE, "Card")}`;
    await memoService.save(state, { memoName: memo.name });
    expect(clients.updateMemo.mock.calls[0][0].memo.relations).toEqual([memo.relations[1]]);
  });

  it("removes a private snapshot if the audience expands after insertion and preserves the public snapshot", async () => {
    const memo = create(MemoSchema, {
      name: "memos/trip",
      visibility: Visibility.PRIVATE,
      explicitTags: true,
      content: [fileMarkdown("/memos/private", REFERENCE_TITLE, "Secret"), fileMarkdown("/memos/public", REFERENCE_TITLE, "Public")].join(
        "\n\n",
      ),
      relations: ["memos/private", "memos/public"].map((name) => ({
        memo: { name: "memos/trip" },
        relatedMemo: { name },
        type: MemoRelation_Type.REFERENCE,
      })),
    });
    clients.getMemo.mockImplementation(async ({ name }) =>
      name === memo.name
        ? memo
        : create(MemoSchema, { name, isTodo: true, visibility: name === "memos/private" ? Visibility.PRIVATE : Visibility.PUBLIC }),
    );
    const state = { ...createInitialState(), ...memoService.fromMemo(memo) };
    state.metadata.visibility = Visibility.PUBLIC;
    await memoService.save(state, { memoName: memo.name });
    const updated = clients.updateMemo.mock.calls[0][0];
    expect(updated.updateMask.paths).toEqual(expect.arrayContaining(["visibility", "content"]));
    expect(updated.memo.content).toContain(fileMarkdown("/memos/private", REFERENCE_TITLE, "引用"));
    expect(updated.memo.content).toContain(fileMarkdown("/memos/public", REFERENCE_TITLE, "Public"));
    expect(updated.memo.content).not.toContain("Secret");
  });

  it("keeps incoming references out of edits and removes only deleted outgoing references", async () => {
    const memo = create(MemoSchema, {
      name: todo.name,
      isTodo: true,
      explicitTags: true,
      content: "- [ ] own",
      relations: [
        { memo: { name: note.name }, relatedMemo: { name: todo.name }, type: MemoRelation_Type.REFERENCE },
        { memo: { name: todo.name }, relatedMemo: { name: note.name, snippet: "Unknown privacy" }, type: MemoRelation_Type.REFERENCE },
      ],
    });
    clients.getMemo.mockResolvedValue(memo);
    const state = { ...createInitialState(), ...memoService.fromMemo(memo) };
    expect(state.metadata.relations).toEqual([memo.relations[1]]);
    expect(state.content).toContain("/memos/note");
    expect(state.content).not.toContain("Unknown privacy");
    expect(state.content).not.toContain("/memos/todo");
    await memoService.save(state, { memoName: memo.name });
    expect(clients.updateMemo.mock.calls[0][0].updateMask.paths).not.toContain("relations");
    state.content = "- [x] own";
    await memoService.save(state, { memoName: memo.name });
    expect(clients.updateMemo.mock.calls[1][0].updateMask.paths).toContain("relations");
    expect(clients.updateMemo.mock.calls[1][0].memo.relations).toEqual([]);
  });
});
