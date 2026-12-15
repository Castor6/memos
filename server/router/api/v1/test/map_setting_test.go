package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
)

func TestMapSettings(t *testing.T) {
	ctx := context.Background()
	ts := NewTestService(t)
	defer ts.Cleanup()
	admin, err := ts.CreateHostUser(ctx, "map-admin")
	require.NoError(t, err)
	user, err := ts.CreateRegularUser(ctx, "map-user")
	require.NoError(t, err)
	adminCtx, userCtx := ts.CreateUserContext(ctx, admin.ID), ts.CreateUserContext(ctx, user.ID)
	const name = "instance/settings/MAP"
	get := &v1pb.GetInstanceSettingRequest{Name: name}
	batch := &v1pb.BatchGetInstanceSettingsRequest{Names: []string{"instance/settings/GENERAL", name}}
	update := func(c context.Context, input *v1pb.InstanceSetting_MapSetting) (*v1pb.InstanceSetting_MapSetting, error) {
		resp, err := ts.Service.UpdateInstanceSetting(c, &v1pb.UpdateInstanceSettingRequest{
			Setting: &v1pb.InstanceSetting{Name: name, Value: &v1pb.InstanceSetting_MapSetting_{MapSetting: input}},
		})
		return resp.GetMapSetting(), err
	}
	checkBrowser := func(amap, geoapify string) {
		t.Helper()
		resp, err := ts.Service.GetMapConfig(userCtx, &v1pb.GetMapConfigRequest{})
		require.NoError(t, err)
		require.True(t, proto.Equal(resp, &v1pb.MapConfig{AmapJsKey: amap, GeoapifyApiKey: geoapify}))
	}

	checkBrowser("", "")
	for _, input := range []*v1pb.InstanceSetting_MapSetting{
		nil,
		{AmapEnabled: true, AmapJsKey: "only-js-key"},
		{AmapEnabled: true, AmapSecurityCode: "only-code"},
		{GeoapifyEnabled: true, GeoapifyApiKey: " "},
		{GeoapifyApiKey: "invalid key"},
	} {
		_, err := update(adminCtx, input)
		require.Equal(t, codes.InvalidArgument, status.Code(err))
	}

	saved, err := update(adminCtx, &v1pb.InstanceSetting_MapSetting{
		AmapJsKey: " amap-browser-1234 ", AmapSecurityCode: "amap-secret", AmapEnabled: true,
		GeoapifyApiKey: "geo-browser-5678",
	})
	require.NoError(t, err)
	require.True(t, proto.Equal(saved, &v1pb.InstanceSetting_MapSetting{
		AmapJsKeyHint: "amap...1234", AmapSecurityCodeSet: true, AmapEnabled: true,
		GeoapifyApiKeyHint: "geo-...5678",
	}))
	read, err := ts.Service.GetInstanceSetting(adminCtx, get)
	require.NoError(t, err)
	require.True(t, proto.Equal(saved, read.GetMapSetting()))
	all, err := ts.Service.BatchGetInstanceSettings(adminCtx, batch)
	require.NoError(t, err)
	require.True(t, proto.Equal(saved, all.Settings[1].GetMapSetting()))
	checkBrowser("amap-browser-1234", "")

	// A new JS key must not inherit a security code belonging to an older key.
	_, err = update(adminCtx, &v1pb.InstanceSetting_MapSetting{AmapJsKey: "replacement-key"})
	require.Equal(t, codes.InvalidArgument, status.Code(err))
	for _, mismatched := range []*v1pb.InstanceSetting{
		{Name: name, Value: &v1pb.InstanceSetting_GeneralSetting_{GeneralSetting: &v1pb.InstanceSetting_GeneralSetting{}}},
		{Name: "instance/settings/GENERAL", Value: &v1pb.InstanceSetting_MapSetting_{MapSetting: saved}},
	} {
		_, err = ts.Service.UpdateInstanceSetting(adminCtx, &v1pb.UpdateInstanceSettingRequest{Setting: mismatched})
		require.Equal(t, codes.InvalidArgument, status.Code(err))
	}
	checkBrowser("amap-browser-1234", "")

	_, err = ts.Service.GetMapConfig(ctx, &v1pb.GetMapConfigRequest{})
	require.Equal(t, codes.Unauthenticated, status.Code(err))
	for _, tc := range []struct {
		ctx  context.Context
		code codes.Code
	}{{ctx, codes.Unauthenticated}, {userCtx, codes.PermissionDenied}} {
		_, err := ts.Service.GetInstanceSetting(tc.ctx, get)
		require.Equal(t, tc.code, status.Code(err))
		_, err = ts.Service.BatchGetInstanceSettings(tc.ctx, batch)
		require.Equal(t, tc.code, status.Code(err))
		_, err = update(tc.ctx, &v1pb.InstanceSetting_MapSetting{ClearAmap: true})
		require.Equal(t, tc.code, status.Code(err))
	}

	_, err = update(adminCtx, &v1pb.InstanceSetting_MapSetting{GeoapifyEnabled: true})
	require.NoError(t, err)
	checkBrowser("", "geo-browser-5678")
	_, err = update(adminCtx, &v1pb.InstanceSetting_MapSetting{
		AmapEnabled: true, GeoapifyEnabled: true, GeoapifyApiKey: "geo-replaced",
	})
	require.NoError(t, err)
	checkBrowser("amap-browser-1234", "geo-replaced")
	stored, err := ts.Store.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.Equal(t, "amap-secret", stored.AmapSecurityCode)

	_, err = update(adminCtx, &v1pb.InstanceSetting_MapSetting{
		AmapEnabled: true, AmapJsKey: "replacement-key", AmapSecurityCode: "replacement-code", GeoapifyEnabled: true,
	})
	require.NoError(t, err)
	checkBrowser("replacement-key", "geo-replaced")

	cleared, err := update(adminCtx, &v1pb.InstanceSetting_MapSetting{ClearAmap: true, AmapEnabled: true, GeoapifyEnabled: true})
	require.NoError(t, err)
	require.False(t, cleared.AmapSecurityCodeSet)
	require.Empty(t, cleared.AmapJsKeyHint)
	require.False(t, cleared.AmapEnabled)
	checkBrowser("", "geo-replaced")
	cleared, err = update(adminCtx, &v1pb.InstanceSetting_MapSetting{ClearGeoapify: true})
	require.NoError(t, err)
	require.True(t, proto.Equal(cleared, &v1pb.InstanceSetting_MapSetting{}))
	checkBrowser("", "")
}

func TestMapSettingUpdateMask(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	admin, err := ts.CreateHostUser(t.Context(), "map-admin")
	require.NoError(t, err)
	ctx := ts.CreateUserContext(t.Context(), admin.ID)
	update := func(input *v1pb.InstanceSetting_MapSetting, paths ...string) error {
		_, err := ts.Service.UpdateInstanceSetting(ctx, &v1pb.UpdateInstanceSettingRequest{
			Setting: &v1pb.InstanceSetting{
				Name:  "instance/settings/MAP",
				Value: &v1pb.InstanceSetting_MapSetting_{MapSetting: input},
			},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: paths},
		})
		return err
	}

	// Concurrent saves from two tabs must compose, even with stale fields in the payload.
	results := make(chan error, 2)
	go func() {
		results <- update(&v1pb.InstanceSetting_MapSetting{
			AmapJsKey: "js-key", AmapSecurityCode: "security", AmapEnabled: true, ClearGeoapify: true,
		}, "map_setting.amap_js_key", "map_setting.amap_security_code", "map_setting.amap_enabled", "map_setting.clear_amap")
	}()
	go func() {
		results <- update(&v1pb.InstanceSetting_MapSetting{
			GeoapifyApiKey: "geo-key", GeoapifyEnabled: true, AmapJsKey: "stale",
		}, "map_setting.geoapify_api_key", "map_setting.geoapify_enabled", "map_setting.clear_geoapify")
	}()
	first, second := <-results, <-results
	require.NoError(t, first)
	require.NoError(t, second)
	read, err := ts.Service.GetMapConfig(ctx, &v1pb.GetMapConfigRequest{})
	require.NoError(t, err)
	require.Equal(t, "js-key", read.AmapJsKey)
	require.Equal(t, "geo-key", read.GeoapifyApiKey)

	require.NoError(t, update(&v1pb.InstanceSetting_MapSetting{
		ClearAmap: true, GeoapifyApiKey: "stale",
	}, "name", "map_setting.geoapify_enabled"))
	stored, err := ts.Store.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.Equal(t, "geo-key", stored.GeoapifyApiKey)
	require.False(t, stored.GeoapifyEnabled)
	require.True(t, stored.AmapEnabled)
	require.Equal(t, "security", stored.AmapSecurityCode)
	require.Equal(t, codes.InvalidArgument, status.Code(update(&v1pb.InstanceSetting_MapSetting{
		AmapJsKey: "new-key", AmapSecurityCode: "ignored",
	}, "map_setting.amap_js_key")))
	require.Equal(t, codes.InvalidArgument, status.Code(update(&v1pb.InstanceSetting_MapSetting{}, "map_setting.unknown")))
	require.NoError(t, update(&v1pb.InstanceSetting_MapSetting{ClearGeoapify: true}, "map_setting.clear_geoapify"))
	stored, err = ts.Store.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.Empty(t, stored.GeoapifyApiKey)
	require.True(t, stored.AmapEnabled)
	require.Equal(t, "js-key", stored.AmapJsKey)

	// A partial credential update needs a new opt-in even when the previous account was enabled.
	require.NoError(t, update(&v1pb.InstanceSetting_MapSetting{
		AmapJsKey: "new-key", AmapSecurityCode: "new-code",
	}, "map_setting.amap_js_key", "map_setting.amap_security_code"))
	stored, err = ts.Store.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.Equal(t, "new-key", stored.AmapJsKey)
	require.False(t, stored.AmapEnabled)
}
