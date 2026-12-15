import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrivateMemoVisibilityProvider, usePrivateMemoVisibility } from "@/contexts/PrivateMemoVisibilityContext";
import { useFootprints } from "@/hooks/useFootprints";
import { State } from "@/types/proto/api/v1/common_pb";
import { MemoSchema } from "@/types/proto/api/v1/memo_service_pb";

const { listMemos } = vi.hoisted(() => ({ listMemos: vi.fn() }));
vi.mock("@/connect", () => ({ memoServiceClient: { listMemos } }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    currentUser: { name: "users/tester" },
    isInitialized: true,
    userTagsSetting: { tags: { private: { blurContent: true } } },
  }),
}));
const sample = (name: string) =>
  create(MemoSchema, {
    name,
    creator: "users/tester",
    state: State.NORMAL,
    locations: [{ placeId: name, city: "杭州", placeholder: name }],
  });
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => ({ ...useFootprints(), ...usePrivateMemoVisibility() }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <PrivateMemoVisibilityProvider>{children}</PrivateMemoVisibilityProvider>
      </QueryClientProvider>
    ),
  });
}
afterEach(() => vi.resetAllMocks());
describe("footprint privacy and pagination", () => {
  it("scopes every page to its owner, rejects hidden, archived, todo and comment entries, and respects session disclosure", async () => {
    listMemos
      .mockResolvedValueOnce({
        memos: [
          sample("visible"),
          { ...sample("other"), creator: "users/other" },
          { ...sample("archive"), state: State.ARCHIVED },
          { ...sample("todo"), isTodo: true },
          { ...sample("comment"), parent: "memos/parent" },
          { ...sample("mcp"), mcpHidden: true },
          { ...sample("both"), tags: ["private"], mcpHidden: true },
        ],
        nextPageToken: "p2",
      })
      .mockResolvedValueOnce({ memos: [sample("second"), { ...sample("tagged"), tags: ["private"] }] });
    const { result } = setup();
    await waitFor(() => expect(result.current.places.map((p) => p.key)).toEqual(["visible", "second"]));
    expect(listMemos.mock.calls[1][0]).toMatchObject({ pageToken: "p2", filter: 'creator == "users/tester" && has_location' });
    act(() => result.current.toggleAll());
    expect(result.current.places.map((p) => p.key)).toEqual(["visible", "mcp", "second"]);
    act(() => result.current.toggleAll());
    expect(result.current.places.map((p) => p.key)).toEqual(["visible", "second"]);
  });
  it("does not show a previous location if a refresh fails", async () => {
    listMemos.mockResolvedValueOnce({ memos: [sample("visible")] }).mockRejectedValueOnce(new Error("offline"));
    const { result } = setup();
    await waitFor(() => expect(result.current.places).toHaveLength(1));
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.places).toEqual([]);
  });
});
