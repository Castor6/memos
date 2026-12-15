import { create } from "@bufbuild/protobuf";
import { useState } from "react";
import { toast } from "react-hot-toast";
import { testMapConnection } from "@/components/map/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useAdminMapSetting, useUpdateMapSetting } from "@/hooks/useMapConfig";
import { InstanceSetting_MapSettingSchema } from "@/types/proto/api/v1/instance_service_pb";
import { useTranslate } from "@/utils/i18n";
import SettingGroup from "./SettingGroup";
import { SettingList, SettingListItem } from "./SettingList";
import SettingSection from "./SettingSection";

interface Draft {
  key?: string;
  code?: string;
  enabled?: boolean;
  clear?: boolean;
}

export default function MapSection() {
  const t = useTranslate();
  const { data, isError, refetch } = useAdminMapSetting();
  const save = useUpdateMapSetting(data);
  const [amap, setAmap] = useState<Draft>({});
  const [geo, setGeo] = useState<Draft>({});
  const [testing, setTesting] = useState<"amap" | "international">();
  const title = t("setting.map.label");

  if (!data) {
    return (
      <SettingSection title={title}>
        {isError ? (
          <div className="flex items-center gap-2 text-sm">
            {t("setting.map.load-error")}
            <Button variant="outline" onClick={() => refetch()}>
              {t("memo.retry")}
            </Button>
          </div>
        ) : (
          "…"
        )}
      </SettingSection>
    );
  }

  const busy = save.isPending || Boolean(testing);
  const setting = create(InstanceSetting_MapSettingSchema, {
    clearAmap: amap.clear,
    amapJsKey: amap.clear ? "" : amap.key?.trim(),
    amapSecurityCode: amap.clear ? "" : amap.code?.trim(),
    amapEnabled: !amap.clear && (amap.enabled ?? data.amapEnabled),
    clearGeoapify: geo.clear,
    geoapifyApiKey: geo.clear ? "" : geo.key?.trim(),
    geoapifyEnabled: !geo.clear && (geo.enabled ?? data.geoapifyEnabled),
  });
  const amapDirty = Boolean(setting.clearAmap || setting.amapJsKey || setting.amapSecurityCode || setting.amapEnabled !== data.amapEnabled);
  const geoDirty = Boolean(setting.clearGeoapify || setting.geoapifyApiKey || setting.geoapifyEnabled !== data.geoapifyEnabled);
  const hasAmapKey = Boolean(setting.amapJsKey || data.amapJsKeyHint);
  const hasAmapCode = Boolean(setting.amapSecurityCode || (!setting.amapJsKey && data.amapSecurityCodeSet));
  const amapIncomplete = !amap.clear && (setting.amapEnabled || amapDirty) && !(hasAmapKey && hasAmapCode);
  const geoIncomplete = setting.geoapifyEnabled && !setting.geoapifyApiKey && !data.geoapifyApiKeyHint;

  const submit = async () => {
    try {
      await save.mutateAsync(setting);
      setAmap({});
      setGeo({});
      toast.success(t("message.update-succeed"));
    } catch {
      toast.error(t("setting.map.save-error"));
    } finally {
      save.reset();
    }
  };

  const provider = (id: "amap" | "international") => {
    const domestic = id === "amap";
    const name = domestic ? t("setting.map.amap") : "Geoapify";
    const hint = domestic ? data.amapJsKeyHint : data.geoapifyApiKeyHint;
    const enabled = domestic ? setting.amapEnabled : setting.geoapifyEnabled;
    const draft = domestic ? amap : geo;
    const key = domestic ? setting.amapJsKey : setting.geoapifyApiKey;
    const securityCode = domestic ? setting.amapSecurityCode : undefined;
    const credentials = key || securityCode ? { key, securityCode } : undefined;
    const savedEnabled = domestic ? data.amapEnabled : data.geoapifyEnabled;
    const canTest = !draft.clear && (credentials ? !domestic || !amapIncomplete : enabled && savedEnabled);
    const update = domestic ? setAmap : setGeo;
    const label = domestic ? "Key" : "API Key";
    const changeKey = (key: string) => {
      // A different account may have a different spending limit.
      const nextEnabled = hint ? (key.trim() ? false : undefined) : draft.enabled;
      update({ ...draft, key, enabled: nextEnabled });
    };
    const test = async () => {
      setTesting(id);
      try {
        await testMapConnection(id, credentials);
        toast.success(t(credentials ? "setting.map.draft-success" : "setting.map.test-success", { name }));
      } catch {
        toast.error(t("setting.map.test-error"));
      } finally {
        setTesting(undefined);
      }
    };
    return (
      <SettingGroup
        title={name}
        className="max-sm:gap-2 [&>div:first-child]:flex-row [&>div:first-child]:flex-wrap [&>div:first-child]:items-center"
        actions={
          <>
            {(hint || (domestic && data.amapSecurityCodeSet)) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                className="text-muted-foreground"
                onClick={() => update({ ...draft, clear: !draft.clear })}
              >
                {draft.clear ? t("setting.map.undo") : t("setting.map.clear")}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={busy || !canTest} onClick={test}>
              {testing === id ? t("setting.map.testing") : t("setting.map.test")}
            </Button>
          </>
        }
      >
        {draft.clear ? (
          <p className="text-sm text-destructive" role="status">
            {t("setting.map.clearing")}
          </p>
        ) : (
          <SettingList>
            <SettingListItem label={label} className="flex-row items-center justify-between max-sm:py-2" controlClassName="w-[68%] sm:w-80">
              <Input
                type="password"
                autoComplete="new-password"
                aria-label={`${name} ${label}`}
                value={draft.key ?? ""}
                disabled={busy}
                placeholder={hint ? t("setting.map.hint", { hint }) : domestic ? "Web (JS API)" : "Geoapify API Key"}
                onChange={(e) => changeKey(e.target.value)}
              />
            </SettingListItem>
            {domestic && (
              <SettingListItem
                label={t("setting.map.security-code")}
                className="flex-row items-center justify-between max-sm:py-2"
                controlClassName="w-[68%] sm:w-80"
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  aria-label={t("setting.map.security-code")}
                  value={draft.code ?? ""}
                  disabled={busy}
                  placeholder={data.amapSecurityCodeSet && !setting.amapJsKey ? t("setting.map.retained") : "securityJsCode"}
                  onChange={(e) => update({ ...draft, code: e.target.value })}
                />
              </SettingListItem>
            )}
            <SettingListItem
              label={t("setting.map.enable", { name })}
              description={
                <span id={`${id}-quota`}>
                  {hint && draft.key?.trim() && !enabled && (
                    <span className="font-medium text-foreground">{t("setting.map.reenable")} </span>
                  )}
                  {t("setting.map.limit")}
                </span>
              }
              className="flex-row items-center justify-between max-sm:py-2"
            >
              <Switch
                aria-label={t("setting.map.enable", { name })}
                aria-describedby={`${id}-quota`}
                disabled={busy}
                checked={enabled}
                onCheckedChange={(value) => update({ ...draft, enabled: value })}
              />
            </SettingListItem>
          </SettingList>
        )}
        {(domestic ? amapIncomplete : geoIncomplete) && (
          <p className="text-xs text-destructive" role="alert">
            {domestic ? t("setting.map.amap-pair") : t("setting.map.geoapify-key")}
          </p>
        )}
      </SettingGroup>
    );
  };

  return (
    <SettingSection title={title} description={t("setting.map.description")} className="max-sm:gap-3">
      {provider("amap")}
      {provider("international")}
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs leading-5 text-muted-foreground">{t("setting.map.test-info")}</p>
        <Button disabled={busy || !(amapDirty || geoDirty) || amapIncomplete || geoIncomplete} onClick={submit}>
          {t("common.save")}
        </Button>
      </div>
    </SettingSection>
  );
}
