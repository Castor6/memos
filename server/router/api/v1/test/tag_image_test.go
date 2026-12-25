package test

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strconv"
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

func tagImageUpload(t *testing.T, width int) string {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, 128))
	img.SetNRGBA(64, 64, color.NRGBA{R: 32, G: 64, B: 96, A: 128})
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	buf.WriteString("discard trailing metadata")
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func saveNoteIcons(ctx context.Context, ts *TestService, user *store.User, icons map[string]string) (*v1pb.UserSetting_TagsSetting, error) {
	tags := map[string]*v1pb.UserSetting_TagMetadata{}
	for name, icon := range icons {
		tags[name] = &v1pb.UserSetting_TagMetadata{Emoji: icon, BlurContent: true}
	}
	result, err := ts.Service.UpdateUserSetting(ctx, &v1pb.UpdateUserSettingRequest{
		Setting: &v1pb.UserSetting{
			Name:  "users/" + user.Username + "/settings/TAGS",
			Value: &v1pb.UserSetting_TagsSetting_{TagsSetting: &v1pb.UserSetting_TagsSetting{Tags: tags}},
		},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"tags"}},
	})
	return result.GetTagsSetting(), err
}

// Reproduce a generic settings read caching an earlier snapshot after an upload.
// The final raw driver write restores the actual row without touching the cache.
func staleTagImageCache(t *testing.T, ts *TestService, userID int32, key storepb.UserSetting_Key) {
	t.Helper()
	ctx := t.Context()
	find := &store.FindUserSetting{UserID: &userID, Key: key}
	driver := ts.Store.GetDriver()
	rows, err := driver.ListUserSettings(ctx, find)
	require.NoError(t, err)
	require.Len(t, rows, 1)
	_, err = driver.UpsertUserSetting(ctx, &store.UserSetting{UserID: userID, Key: key, Value: "{}"})
	require.NoError(t, err)
	_, err = ts.Store.ListUserSettings(ctx, find)
	require.NoError(t, err)
	_, err = driver.UpsertUserSetting(ctx, rows[0])
	require.NoError(t, err)
}

func TestTagImagePrivacyAndLifetime(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	ctx := context.Background()
	user, err := ts.CreateRegularUser(ctx, "tag-image-owner")
	require.NoError(t, err)
	other, err := ts.CreateRegularUser(ctx, "tag-image-other")
	require.NoError(t, err)
	owner := ts.CreateUserContext(ctx, user.ID)
	outsider := ts.CreateUserContext(ctx, other.ID)
	work := store.WithSpace(owner, "work")
	_, err = ts.Store.UpsertUserSetting(owner, &storepb.UserSetting{
		UserId: user.ID, Key: storepb.UserSetting_GENERAL,
		Value: &storepb.UserSetting_General{General: &storepb.GeneralUserSetting{Spaces: map[string]string{"work": "公司"}}},
	})
	require.NoError(t, err)

	upload := tagImageUpload(t, 128)
	saved, err := saveNoteIcons(owner, ts, user, map[string]string{"photo": upload, "other": "A"})
	require.NoError(t, err)
	ref := saved.Tags["photo"].Emoji
	require.Regexp(t, "^image:[0-9a-f]{32}$", ref)
	require.True(t, saved.Tags["photo"].BlurContent)
	require.Equal(t, "A", saved.Tags["other"].Emoji)
	req := &v1pb.GetTagImageRequest{Id: strings.TrimPrefix(ref, "image:")}
	dir := filepath.Join(ts.Profile.Data, ".tag-images", strconv.Itoa(int(user.ID)))
	path := filepath.Join(dir, req.Id+".png")
	require.FileExists(t, path)
	staleTagImageCache(t, ts, user.ID, storepb.UserSetting_TAGS)
	response, err := ts.Service.GetTagImage(owner, req)
	require.NoError(t, err)
	require.NotContains(t, string(response.Content), "discard trailing metadata")
	img, err := png.Decode(bytes.NewReader(response.Content))
	require.NoError(t, err)
	require.Equal(t, image.Rect(0, 0, 128, 128), img.Bounds())
	require.Equal(t, color.NRGBA{R: 32, G: 64, B: 96, A: 128}, img.At(64, 64))
	attachments, err := ts.Store.ListAttachments(owner, &store.FindAttachment{CreatorID: &user.ID})
	require.NoError(t, err)
	require.Empty(t, attachments)

	_, err = ts.Service.GetTagImage(ctx, req)
	require.Equal(t, codes.Unauthenticated, status.Code(err))
	for _, invalid := range []string{"", "../" + req.Id, "image:" + req.Id, req.Id + ".png"} {
		_, err = ts.Service.GetTagImage(owner, &v1pb.GetTagImageRequest{Id: invalid})
		require.Equal(t, codes.InvalidArgument, status.Code(err))
	}
	for _, scope := range []context.Context{outsider, work} {
		_, err = ts.Service.GetTagImage(scope, req)
		require.Equal(t, codes.NotFound, status.Code(err))
	}
	_, err = saveNoteIcons(work, ts, user, map[string]string{"other": ref})
	require.Equal(t, codes.InvalidArgument, status.Code(err))
	_, err = saveNoteIcons(outsider, ts, other, map[string]string{"other": ref})
	require.Equal(t, codes.InvalidArgument, status.Code(err))

	// Keep the reference during rename, inheritance, and deletion of only one rule.
	for _, icons := range []map[string]string{{"renamed": ref}, {"renamed": ref, "second": ref}, {"second": ref}} {
		_, err = saveNoteIcons(owner, ts, user, icons)
		require.NoError(t, err)
		require.FileExists(t, path)
	}
	company, err := saveNoteIcons(work, ts, user, map[string]string{"second": upload})
	require.NoError(t, err)
	companyRef := company.Tags["second"].Emoji
	require.NotEqual(t, ref, companyRef)
	replaced, err := saveNoteIcons(owner, ts, user, map[string]string{"second": upload})
	require.NoError(t, err)
	require.NoFileExists(t, path)
	_, err = ts.Service.GetTagImage(owner, req)
	require.Equal(t, codes.NotFound, status.Code(err))
	_, err = saveNoteIcons(owner, ts, user, map[string]string{"second": ""})
	require.NoError(t, err)
	require.NoFileExists(t, filepath.Join(dir, strings.TrimPrefix(replaced.Tags["second"].Emoji, "image:")+".png"))
	_, err = ts.Service.GetTagImage(work, &v1pb.GetTagImageRequest{Id: strings.TrimPrefix(companyRef, "image:")})
	require.NoError(t, err)
	_, err = ts.Service.DeleteUser(owner, &v1pb.DeleteUserRequest{Name: "users/" + user.Username})
	require.NoError(t, err)
	require.NoDirExists(t, dir)
}

func TestTagImageValidationAndPlaceTags(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	user, err := ts.CreateRegularUser(context.Background(), "place-tag-images")
	require.NoError(t, err)
	owner := ts.CreateUserContext(context.Background(), user.ID)
	dir := filepath.Join(ts.Profile.Data, ".tag-images", strconv.Itoa(int(user.ID)))
	type tag = v1pb.UserSetting_PlaceTagsSetting_Tag
	save := func(tags ...*tag) (*v1pb.UserSetting_PlaceTagsSetting, error) {
		result, err := ts.Service.UpdateUserSetting(owner, &v1pb.UpdateUserSettingRequest{
			Setting: &v1pb.UserSetting{
				Name:  "users/" + user.Username + "/settings/PLACE_TAGS",
				Value: &v1pb.UserSetting_PlaceTagsSetting_{PlaceTagsSetting: &v1pb.UserSetting_PlaceTagsSetting{Tags: tags}},
			},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"tags"}},
		})
		return result.GetPlaceTagsSetting(), err
	}
	upload := tagImageUpload(t, 128)
	food := &tag{Id: "food", Name: "餐馆", Icon: upload, Color: "#EA7624"}
	settings, err := save(food)
	require.NoError(t, err)
	ref := settings.Tags[0].Icon
	require.Regexp(t, "^image:[0-9a-f]{32}$", ref)
	req := &v1pb.GetTagImageRequest{Id: strings.TrimPrefix(ref, "image:")}
	staleTagImageCache(t, ts, user.ID, storepb.UserSetting_PLACE_TAGS)
	_, err = ts.Service.GetTagImage(owner, req)
	require.NoError(t, err)
	_, err = saveNoteIcons(owner, ts, user, map[string]string{"test": ref})
	require.Equal(t, codes.InvalidArgument, status.Code(err))
	for _, invalid := range []string{
		"data:image/png;base64,?", "data:image/png;base64,AAAA", "data:image/svg+xml;base64,AAAA",
		"data:image/png;base64," + strings.Repeat("A", 131076), tagImageUpload(t, 127), upload[:90],
		"https://example.org/a", "image:../../image", "image:" + strings.Repeat("0", 32),
	} {
		_, err = saveNoteIcons(owner, ts, user, map[string]string{"test": invalid})
		require.Equal(t, codes.InvalidArgument, status.Code(err))
		// The first icon is valid. A failed second icon must roll back its new file.
		_, err = save(food, &tag{Id: "scenery", Name: "风景", Icon: invalid, Color: "#15966E"})
		require.Equal(t, codes.InvalidArgument, status.Code(err))
		files, err := os.ReadDir(dir)
		require.NoError(t, err)
		require.Len(t, files, 1)
		require.Equal(t, req.Id+".png", files[0].Name())
	}
	food.Icon, food.Color = ref, "#123456"
	settings, err = save(food)
	require.NoError(t, err)
	require.Equal(t, ref, settings.Tags[0].Icon)
	require.Equal(t, "#123456", settings.Tags[0].Color)
	_, err = ts.Service.GetTagImage(owner, req)
	require.NoError(t, err)
	food.Icon = "emoji:🍜"
	_, err = save(food)
	require.NoError(t, err)
	require.NoFileExists(t, filepath.Join(dir, req.Id+".png"))
}

func TestTagImageLegacyText(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	user, err := ts.CreateRegularUser(context.Background(), "legacy-icon")
	require.NoError(t, err)
	owner := ts.CreateUserContext(context.Background(), user.ID)
	icons := map[string]string{
		"short": "image:xx", "link": "https://example.org", "http": "http", "text": "data:image/png;base64,abc",
	}
	saved := map[string]*storepb.UserTagMetadata{}
	for tag, icon := range icons {
		saved[tag] = &storepb.UserTagMetadata{Emoji: icon}
	}
	_, err = ts.Store.UpsertUserSetting(owner, &storepb.UserSetting{
		UserId: user.ID, Key: storepb.UserSetting_TAGS,
		Value: &storepb.UserSetting_Tags{Tags: &storepb.TagsUserSetting{Tags: saved}},
	})
	require.NoError(t, err)
	icons["photo"] = tagImageUpload(t, 128)
	updated, err := saveNoteIcons(owner, ts, user, icons)
	require.NoError(t, err)
	for tag, meta := range saved {
		require.Equal(t, meta.Emoji, updated.Tags[tag].Emoji)
	}
	require.Regexp(t, "^image:[0-9a-f]{32}$", updated.Tags["photo"].Emoji)
}
