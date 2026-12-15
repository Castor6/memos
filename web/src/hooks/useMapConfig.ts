import { create } from "@bufbuild/protobuf";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { instanceServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { instanceKeys } from "@/hooks/useInstanceQueries";
import {
  type InstanceSetting,
  InstanceSetting_Key,
  type InstanceSetting_MapSetting,
  InstanceSettingSchema,
} from "@/types/proto/api/v1/instance_service_pb";

const configKey = ["map-config"] as const;
const settingKey = instanceKeys.setting(InstanceSetting_Key.MAP);
const name = "instance/settings/MAP";

function readSetting(setting: InstanceSetting) {
  if (setting.value.case !== "mapSetting") throw new Error("无法读取地图服务设置");
  return setting.value.value;
}

export function useAdminMapSetting() {
  return useQuery({
    queryKey: settingKey,
    queryFn: ({ signal }) => instanceServiceClient.getInstanceSetting({ name }, { signal }),
    select: readSetting,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useUpdateMapSetting(initial?: InstanceSetting_MapSetting) {
  const client = useQueryClient();
  return useMutation({
    // Drop write-only credentials from the mutation cache as soon as the form releases them.
    gcTime: 0,
    mutationFn: (value: InstanceSetting_MapSetting) => {
      // A stale tab must not re-enable a different provider after its key has changed.
      const paths: string[] = [];
      if (value.clearAmap) paths.push("map_setting.clear_amap");
      else {
        if (value.amapJsKey) paths.push("map_setting.amap_js_key");
        if (value.amapSecurityCode) paths.push("map_setting.amap_security_code");
        if (value.amapJsKey || value.amapEnabled !== initial?.amapEnabled) paths.push("map_setting.amap_enabled");
      }
      if (value.clearGeoapify) paths.push("map_setting.clear_geoapify");
      else {
        if (value.geoapifyApiKey) paths.push("map_setting.geoapify_api_key");
        if (value.geoapifyApiKey || value.geoapifyEnabled !== initial?.geoapifyEnabled) paths.push("map_setting.geoapify_enabled");
      }
      if (!initial || !paths.length) throw new Error("没有需要保存的地图服务配置");
      return instanceServiceClient.updateInstanceSetting({
        setting: create(InstanceSettingSchema, { name, value: { case: "mapSetting", value } }),
        updateMask: { paths },
      });
    },
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey: settingKey });
      client.setQueryData(settingKey, saved);
      await client.invalidateQueries({ queryKey: configKey });
    },
  });
}

// Only fetch enabled browser keys while a signed-in user is viewing a map.
export function useMapConfig() {
  const user = useCurrentUser();
  return useQuery({
    queryKey: [...configKey, user?.name],
    queryFn: ({ signal }) => instanceServiceClient.getMapConfig({}, { signal, timeoutMs: 8000 }),
    enabled: Boolean(user),
    refetchOnWindowFocus: "always",
    retry: false,
    gcTime: 0,
  });
}
