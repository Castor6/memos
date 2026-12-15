import { create } from "@bufbuild/protobuf";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import MapSection from "@/components/Settings/MapSection";
import { type InstanceSetting_MapSetting, InstanceSetting_MapSettingSchema } from "@/types/proto/api/v1/instance_service_pb";

const mocks = vi.hoisted(() => ({
  data: undefined as InstanceSetting_MapSetting | undefined,
  save: vi.fn(),
  reset: vi.fn(),
  test: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/hooks/useMapConfig", () => ({
  useAdminMapSetting: () => ({ data: mocks.data }),
  useUpdateMapSetting: () => ({ mutateAsync: mocks.save, reset: mocks.reset }),
}));
vi.mock("@/components/map/services", () => ({ testMapConnection: mocks.test }));
vi.mock("@/utils/i18n", () => ({
  useTranslate: () => (key: string, params?: { name?: string; hint?: string }) => params?.name ?? params?.hint ?? key,
}));
vi.mock("react-hot-toast", () => ({ toast: { success: vi.fn(), error: mocks.error } }));

const saveButton = () => screen.getByRole("button", { name: "common.save" });
const input = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.data = create(InstanceSetting_MapSettingSchema);
});

it("saves credentials independently without enabling online queries and discards submitted secrets", async () => {
  render(<MapSection />);
  expect(saveButton()).toBeDisabled();
  input("Geoapify API Key", "  example-key ");
  fireEvent.click(saveButton());
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith(
    expect.objectContaining({ geoapifyApiKey: "example-key", geoapifyEnabled: false, amapEnabled: false }),
  );
  expect(screen.getByLabelText("Geoapify API Key")).toHaveValue("");
  expect(mocks.test).not.toHaveBeenCalled();
});

it("requires the paired code for a replacement AMap key and preserves the other provider", async () => {
  mocks.data = create(InstanceSetting_MapSettingSchema, {
    amapJsKeyHint: "•••1234",
    amapSecurityCodeSet: true,
    geoapifyApiKeyHint: "•••5678",
    geoapifyEnabled: true,
  });
  render(<MapSection />);
  expect(screen.getByPlaceholderText("•••1234")).toHaveValue("");
  input("setting.map.amap Key", "new-key");
  expect(saveButton()).toBeDisabled();
  fireEvent.click(screen.getByRole("switch", { name: "setting.map.amap" }));
  expect(screen.getByRole("alert")).toHaveTextContent("setting.map.amap-pair");
  input("setting.map.security-code", "new-code");
  fireEvent.click(saveButton());
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith(
    expect.objectContaining({
      amapEnabled: true,
      amapJsKey: "new-key",
      amapSecurityCode: "new-code",
      geoapifyEnabled: true,
      geoapifyApiKey: "",
      clearGeoapify: false,
    }),
  );
});

it("tests enabled saved services and allows undo before clearing", async () => {
  mocks.data = create(InstanceSetting_MapSettingSchema, { geoapifyApiKeyHint: "•••5678", geoapifyEnabled: true });
  render(<MapSection />);
  const [amap, geo] = screen.getAllByRole("button", { name: "setting.map.test" });
  expect(amap).toBeDisabled();
  fireEvent.click(geo);
  expect(mocks.test).toHaveBeenCalledWith("international", undefined);
  await waitFor(() => expect(geo).toBeEnabled());
  const clear = screen.getByRole("button", { name: "setting.map.clear" });
  fireEvent.click(clear);
  expect(geo).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "setting.map.undo" }));
  expect(saveButton()).toBeDisabled();
  fireEvent.click(clear);
  fireEvent.click(saveButton());
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ clearGeoapify: true, geoapifyEnabled: false, clearAmap: false }));
});

it("tests each complete draft independently before saving or enabling either service", async () => {
  render(<MapSection />);
  const [amap, geo] = screen.getAllByRole("button", { name: "setting.map.test" });
  expect(amap).toBeDisabled();
  expect(geo).toBeDisabled();
  input("setting.map.amap Key", " js-key ");
  input("Geoapify API Key", " geo-key ");
  expect(amap).toBeDisabled();
  fireEvent.click(geo);
  expect(mocks.test).toHaveBeenCalledWith("international", { key: "geo-key" });
  await waitFor(() => expect(geo).toBeEnabled());
  input("setting.map.security-code", " security-code ");
  fireEvent.click(amap);
  expect(mocks.test).toHaveBeenCalledWith("amap", { key: "js-key", securityCode: "security-code" });
  await waitFor(() => expect(amap).toBeEnabled());
  for (const toggle of screen.getAllByRole("switch")) expect(toggle).not.toBeChecked();
  expect(screen.getByLabelText("setting.map.security-code")).toHaveValue(" security-code ");
  expect(saveButton()).toBeEnabled();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("never falls back to live keys on an incomplete or failed replacement", async () => {
  mocks.data = create(InstanceSetting_MapSettingSchema, {
    amapJsKeyHint: "•••1234",
    amapSecurityCodeSet: true,
    amapEnabled: true,
    geoapifyApiKeyHint: "•••5678",
    geoapifyEnabled: true,
  });
  render(<MapSection />);
  const [amap, geo] = screen.getAllByRole("button", { name: "setting.map.test" });
  input("setting.map.amap Key", "replacement");
  expect(amap).toBeDisabled();
  input("setting.map.amap Key", "");
  input("setting.map.security-code", "new-code");
  fireEvent.click(amap);
  expect(mocks.test).toHaveBeenCalledWith("amap", { key: "", securityCode: "new-code" });
  await waitFor(() => expect(geo).toBeEnabled());
  input("Geoapify API Key", "draft-key");
  mocks.test.mockRejectedValueOnce(new Error("sensitive draft-key"));
  fireEvent.click(geo);
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("setting.map.test-error"));
  expect(mocks.test).toHaveBeenLastCalledWith("international", { key: "draft-key" });
  expect(screen.getByLabelText("Geoapify API Key")).toHaveValue("draft-key");
  expect(screen.getByRole("switch", { name: "Geoapify" })).not.toBeChecked();
  expect(mocks.save).not.toHaveBeenCalled();
});

it("requires a key to enable Geoapify and keeps edits on a failed save", async () => {
  mocks.save.mockRejectedValueOnce(new Error("offline"));
  render(<MapSection />);
  fireEvent.click(screen.getByRole("switch", { name: "Geoapify" }));
  expect(saveButton()).toBeDisabled();
  input("Geoapify API Key", "new-key");
  fireEvent.click(saveButton());
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledOnce());
  expect(mocks.error).toHaveBeenCalledOnce();
  expect(screen.getByLabelText("Geoapify API Key")).toHaveValue("new-key");
});

it("requires fresh opt-in when a saved key changes and restores the saved switch when the edit is discarded", async () => {
  mocks.data = create(InstanceSetting_MapSettingSchema, { geoapifyApiKeyHint: "•••5678", geoapifyEnabled: true });
  render(<MapSection />);
  const toggle = screen.getByRole("switch", { name: "Geoapify" });
  input("Geoapify API Key", "new-key");
  expect(toggle).not.toBeChecked();
  expect(screen.getByText("setting.map.reenable")).toBeVisible();
  input("Geoapify API Key", "   ");
  expect(toggle).toBeChecked();
  expect(saveButton()).toBeDisabled();
  input("Geoapify API Key", "replacement");
  fireEvent.click(toggle);
  expect(toggle).toBeChecked();
  input("Geoapify API Key", "other-account");
  fireEvent.click(saveButton());
  await waitFor(() => expect(mocks.reset).toHaveBeenCalledOnce());
  expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ geoapifyApiKey: "other-account", geoapifyEnabled: false }));
});
