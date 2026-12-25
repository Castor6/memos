package test

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

func TestPlaceTags(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	ctx := context.Background()
	user, err := ts.CreateRegularUser(ctx, "place-tags")
	require.NoError(t, err)
	other, err := ts.CreateRegularUser(ctx, "other-tags")
	require.NoError(t, err)
	owner := ts.CreateUserContext(ctx, user.ID)
	outsider := ts.CreateUserContext(ctx, other.ID)
	work := store.WithSpace(owner, "work")
	_, err = ts.Store.UpsertUserSetting(owner, &storepb.UserSetting{
		UserId: user.ID, Key: storepb.UserSetting_GENERAL,
		Value: &storepb.UserSetting_General{General: &storepb.GeneralUserSetting{Spaces: map[string]string{"work": "公司"}}},
	})
	require.NoError(t, err)

	type tag = v1pb.UserSetting_PlaceTagsSetting_Tag
	type assignment = v1pb.UserSetting_PlaceTagsSetting_Assignment
	type settings = v1pb.UserSetting_PlaceTagsSetting
	parent := "users/" + user.Username
	name := parent + "/settings/PLACE_TAGS"
	read := func(ctx context.Context) *settings {
		s, err := ts.Service.GetUserSetting(ctx, &v1pb.GetUserSettingRequest{Name: name})
		require.NoError(t, err)
		require.Equal(t, name, s.Name)
		require.NotNil(t, s.GetPlaceTagsSetting())
		return s.GetPlaceTagsSetting()
	}
	patch := func(ctx context.Context, changes *settings, fields ...string) error {
		_, err := ts.Service.UpdateUserSetting(ctx, &v1pb.UpdateUserSettingRequest{
			Setting:    &v1pb.UserSetting{Name: name, Value: &v1pb.UserSetting_PlaceTagsSetting_{PlaceTagsSetting: changes}},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: fields},
		})
		return err
	}

	initial := read(owner)
	var names []string
	for _, item := range initial.Tags {
		names = append(names, item.Name)
	}
	require.Equal(t, []string{"美食", "风景", "住宿", "购物", "人文"}, names)
	require.Empty(t, initial.Places)
	legacy := "1af5216v3"
	require.NoError(t, patch(owner, &settings{
		Tags:   []*tag{{Id: "food", Name: " 餐馆 ", Icon: "soup", Color: "#FF00aa"}, {Id: "garden", Name: "公园", Icon: "tree-pine", Color: "#123456"}},
		Places: []*assignment{{PlaceKey: legacy, TagIds: []string{"garden", "scenery"}}, {PlaceKey: "a4e3", TagIds: []string{"food"}}},
	}, "tags", "places"))
	require.NoError(t, patch(work, &settings{Places: []*assignment{{PlaceKey: legacy, TagIds: []string{"food"}}}}, "places"))
	company := read(work)
	require.Len(t, company.Tags, 5)
	require.Equal(t, "美食", company.Tags[0].Name)
	require.Len(t, company.Places, 1)
	require.Equal(t, []string{"food"}, company.Places[0].TagIds)

	_, err = ts.Service.GetUserSetting(outsider, &v1pb.GetUserSettingRequest{Name: name})
	require.Equal(t, codes.PermissionDenied, status.Code(err))
	require.Equal(t, codes.PermissionDenied, status.Code(patch(outsider, &settings{}, "places")))
	require.Equal(t, codes.InvalidArgument, status.Code(patch(store.WithSpace(owner, "unknown"), &settings{}, "places")))
	list, err := ts.Service.ListUserSettings(owner, &v1pb.ListUserSettingsRequest{Parent: parent})
	require.NoError(t, err)
	for _, item := range list.Settings {
		require.Nil(t, item.GetPlaceTagsSetting())
	}

	for _, invalid := range []*tag{
		{Id: "museum", Name: "  人文 ", Icon: "landmark", Color: "#AA2233"},
		{Id: "food", Name: strings.Repeat("字", 25), Icon: "soup", Color: "#123456"},
		{Id: "food", Name: "美味", Icon: "<svg>", Color: "#123456"},
		{Id: "food", Name: "美味", Icon: "soup", Color: "red"},
	} {
		require.Equal(t, codes.InvalidArgument, status.Code(patch(owner, &settings{Tags: []*tag{invalid}}, "tags")))
	}
	for _, invalid := range [][]string{{"no-such-tag"}, {"food", "food"}} {
		require.Equal(t, codes.InvalidArgument, status.Code(patch(owner, &settings{
			Tags:   []*tag{{Id: "food", Name: "不应保存", Icon: "soup", Color: "#ABCDEF"}},
			Places: []*assignment{{PlaceKey: legacy, TagIds: invalid}},
		}, "tags", "places")))
	}
	require.Equal(t, codes.InvalidArgument, status.Code(patch(owner, &settings{
		Places: []*assignment{{PlaceKey: `[31,121,"park"]`, TagIds: []string{"food"}}},
	}, "places")))
	result := read(owner)
	require.Len(t, result.Tags, 6)
	require.Equal(t, "餐馆", result.Tags[0].Name)
	require.Equal(t, "soup", result.Tags[0].Icon)
	require.Equal(t, "#FF00aa", result.Tags[0].Color)
	require.Equal(t, "garden", result.Tags[5].Id)
	require.Len(t, result.Places, 2)
	require.Equal(t, legacy, result.Places[0].PlaceKey)
	require.Equal(t, []string{"garden", "scenery"}, result.Places[0].TagIds)
	require.NoError(t, patch(owner, &settings{Places: []*assignment{{PlaceKey: legacy}}}, "places"))
	require.Len(t, read(owner).Places, 1)

	// Simulate independent clients assigning labels concurrently.
	errs := make(chan error, 4)
	for i := range cap(errs) {
		go func() {
			errs <- patch(owner, &settings{Places: []*assignment{{PlaceKey: fmt.Sprintf("place%d", i), TagIds: []string{"food"}}}}, "places")
		}()
	}
	for range cap(errs) {
		require.NoError(t, <-errs)
	}
	require.Len(t, read(owner).Places, 5)
	require.Len(t, read(work).Places, 1)

	// Check the quota after merging a valid patch with the existing account row.
	large := &settings{}
	longID := strings.Repeat("a", 64)
	large.Tags = []*tag{{Id: longID, Name: "城市", Icon: tagImageUpload(t, 128), Color: "#123456"}}
	for i := range 25000 {
		large.Places = append(large.Places, &assignment{PlaceKey: fmt.Sprintf("large%d", i), TagIds: []string{longID}})
	}
	require.Equal(t, codes.ResourceExhausted, status.Code(patch(owner, large, "tags", "places")))
	images, err := filepath.Glob(filepath.Join(ts.Profile.Data, ".tag-images", "*", "*.png"))
	require.NoError(t, err)
	require.Empty(t, images, "the rejected update must not leave a staged image")
	require.Len(t, read(owner).Places, 5)
	require.Len(t, read(owner).Tags, 6)

	saveIcon := func(icon string) error {
		return patch(owner, &settings{Tags: []*tag{{Id: "food", Name: "餐馆", Icon: icon, Color: "#FF00aa"}}}, "tags")
	}
	for _, icon := range []string{
		"emoji:🍜", "emoji:☕️", "emoji:👍🏾",
		"emoji:👩🏽‍💻", "emoji:👨‍👩‍👧‍👦", "emoji:🇨🇳", "emoji:1️⃣", "emoji:🏳️‍🌈", "shopping-bag",
	} {
		require.NoError(t, saveIcon(icon), icon)
		require.Equal(t, icon, read(owner).Tags[0].Icon)
	}
	for _, icon := range []string{
		"", "char:", "char:茶", "char:𠮷", "char:A", "char:٣", "char:茶店",
		"emoji:", "emoji:1", "emoji:茶", "emoji:food", "emoji:🍜🍜", "emoji:🇨", "emoji:🍵🏾",
		"emoji:🏽", "emoji:☕\u200d", "emoji:⛵\u200dA", "emoji:⛵\ufe0f\ufe0f", "emoji:" + strings.Repeat("👨\u200d", 9) + "👦",
		"https://example.org/image", "data:image/png;base64,abc",
	} {
		require.Equal(t, codes.InvalidArgument, status.Code(saveIcon(icon)), icon)
	}
	require.Equal(t, "shopping-bag", read(owner).Tags[0].Icon)

	// Assignment-only changes must preserve icons saved by older clients.
	rows, err := ts.Store.ListUserSettings(owner, &store.FindUserSetting{UserID: &user.ID, Key: storepb.UserSetting_PLACE_TAGS})
	require.NoError(t, err)
	require.Len(t, rows, 1)
	rows[0].GetPlaceTags().Spaces["work"].Tags[0].Icon = "char:食"
	_, err = ts.Store.UpsertUserSetting(owner, rows[0])
	require.NoError(t, err)
	require.Equal(t, "char:食", read(work).Tags[0].Icon)
	require.NoError(t, patch(work, &settings{Places: []*assignment{{PlaceKey: legacy, TagIds: []string{"scenery", "food"}}}}, "places"))
	company = read(work)
	require.Equal(t, "char:食", company.Tags[0].Icon)
	require.Equal(t, []string{"scenery", "food"}, company.Places[0].TagIds)
}
