import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { useAdminMapSetting, useMapConfig, useUpdateMapSetting } from "@/hooks/useMapConfig";
import { InstanceSetting_MapSettingSchema, InstanceSettingSchema } from "@/types/proto/api/v1/instance_service_pb";

const api = vi.hoisted(() => ({
  getMapConfig: vi.fn(),
  getInstanceSetting: vi.fn(),
  updateInstanceSetting: vi.fn(),
  user: vi.fn(),
}));
vi.mock("@/connect", () => ({ instanceServiceClient: api }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: api.user }));

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

it("does not request browser keys when displaying a public memo to a guest", () => {
  api.user.mockReturnValue(undefined);
  const { result } = renderHook(useMapConfig, { wrapper });
  expect(result.current.isLoading).toBe(false);
  expect(api.getMapConfig).not.toHaveBeenCalled();
});

it("updates only edited fields, uses the masked server response and refreshes mounted maps", async () => {
  api.user.mockReturnValue({ name: "users/1" });
  const setting = (hint: string) =>
    create(InstanceSettingSchema, {
      name: "instance/settings/MAP",
      value: { case: "mapSetting", value: { amapJsKeyHint: hint, amapSecurityCodeSet: !!hint, geoapifyEnabled: true } },
    });
  api.getInstanceSetting.mockResolvedValue(setting(""));
  api.getMapConfig.mockResolvedValue({ geoapifyApiKey: "geo" });
  api.updateInstanceSetting.mockResolvedValue(setting("new-...-key"));
  const { result } = renderHook(
    () => {
      const { data } = useAdminMapSetting();
      return { data, config: useMapConfig(), update: useUpdateMapSetting(data) };
    },
    { wrapper },
  );
  await waitFor(() => expect(result.current.data).toBeDefined());
  await act(async () => {
    await result.current.update.mutateAsync(
      create(InstanceSetting_MapSettingSchema, {
        amapJsKey: "new-browser-key",
        amapSecurityCode: "server-only",
        geoapifyEnabled: true,
      }),
    );
  });
  expect(api.updateInstanceSetting.mock.calls[0][0].updateMask.paths).toEqual([
    "map_setting.amap_js_key",
    "map_setting.amap_security_code",
    "map_setting.amap_enabled",
  ]);
  await waitFor(() => expect(result.current.data?.amapJsKeyHint).toBe("new-...-key"));
  expect(result.current.data?.amapSecurityCode).toBe("");
  expect(api.getMapConfig).toHaveBeenCalledTimes(2);
});
