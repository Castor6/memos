package test

import (
	"context"
	"math"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

func TestMemoLocationsLifecycle(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	ctx := store.WithSpace(context.Background(), "")
	user, err := ts.CreateRegularUser(ctx, "footprint-owner")
	require.NoError(t, err)
	owner := ts.CreateUserContext(ctx, user.ID)
	host, err := ts.CreateHostUser(ctx, "footprint-admin")
	require.NoError(t, err)
	admin := ts.CreateUserContext(ctx, host.ID)
	first := &v1pb.Location{Placeholder: "东京塔", Latitude: 35.6586, Longitude: 139.7454, City: "东京", Country: "JP", PlaceId: "tower"}
	second := &v1pb.Location{Placeholder: "芝公园", Latitude: 35.654, Longitude: 139.748, City: "东京", Country: "JP", PlaceId: "park"}
	memo, err := ts.Service.CreateMemo(owner, &v1pb.CreateMemoRequest{Memo: &v1pb.Memo{Content: "travel", Visibility: v1pb.Visibility_PUBLIC, Locations: []*v1pb.Location{first, second}}})
	require.NoError(t, err)
	require.True(t, proto.Equal(first, memo.Location))
	require.Len(t, memo.Locations, 2)
	require.True(t, proto.Equal(second, memo.Locations[1]))
	legacy := &v1pb.Location{Placeholder: first.Placeholder, Latitude: first.Latitude, Longitude: first.Longitude}
	for _, reader := range []context.Context{ctx, admin} {
		public, err := ts.Service.GetMemo(reader, &v1pb.GetMemoRequest{Name: memo.Name})
		require.NoError(t, err)
		require.Empty(t, public.Locations)
		require.True(t, proto.Equal(legacy, public.Location))
	}
	update := func(actor context.Context, patch *v1pb.Memo, fields ...string) (*v1pb.Memo, error) {
		patch.Name = memo.Name
		return ts.Service.UpdateMemo(actor, &v1pb.UpdateMemoRequest{Memo: patch, UpdateMask: &fieldmaskpb.FieldMask{Paths: fields}})
	}
	for _, field := range []string{"location", "locations"} {
		_, err = update(admin, &v1pb.Memo{}, field)
		require.Equal(t, codes.PermissionDenied, status.Code(err))
	}
	_, err = update(owner, &v1pb.Memo{}, "location")
	require.Equal(t, codes.FailedPrecondition, status.Code(err))
	legacy.Placeholder = "renamed"
	renamed, err := update(owner, &v1pb.Memo{Location: legacy}, "location")
	require.NoError(t, err)
	require.Len(t, renamed.Locations, 2)
	require.Equal(t, "renamed", renamed.Location.Placeholder)
	require.Equal(t, first.PlaceId, renamed.Location.PlaceId)
	require.True(t, proto.Equal(second, renamed.Locations[1]))
	updated, err := update(owner, &v1pb.Memo{Locations: []*v1pb.Location{second}, Location: first}, "locations", "location")
	require.NoError(t, err)
	require.Len(t, updated.Locations, 1)
	require.True(t, proto.Equal(second, updated.Location))
	for _, invalid := range [][]*v1pb.Location{{nil}, {first, first}, {{Latitude: math.NaN()}}, {{Longitude: 181}}, {{Latitude: -91}}} {
		_, err = update(owner, &v1pb.Memo{Locations: invalid}, "locations")
		require.Equal(t, codes.InvalidArgument, status.Code(err))
	}
	cleared, err := update(owner, &v1pb.Memo{Location: first}, "locations")
	require.NoError(t, err)
	require.Nil(t, cleared.Location)
	require.Empty(t, cleared.Locations)
}

func TestMemoLocationHistoryScope(t *testing.T) {
	ts := NewTestService(t)
	defer ts.Cleanup()
	ctx := store.WithSpace(context.Background(), "")
	user, err := ts.CreateRegularUser(ctx, "location-owner")
	require.NoError(t, err)
	owner := ts.CreateUserContext(ctx, user.ID)
	other, err := ts.CreateRegularUser(ctx, "location-other")
	require.NoError(t, err)
	_, err = ts.Store.UpsertUserSetting(owner, &storepb.UserSetting{UserId: user.ID, Key: storepb.UserSetting_GENERAL, Value: &storepb.UserSetting_General{General: &storepb.GeneralUserSetting{Spaces: map[string]string{"company": "公司"}}}})
	require.NoError(t, err)
	for _, actor := range []context.Context{owner, store.WithSpace(owner, "company"), ts.CreateUserContext(ctx, other.ID)} {
		legacy, err := ts.Service.CreateMemo(actor, &v1pb.CreateMemoRequest{Memo: &v1pb.Memo{Content: "old place", Location: &v1pb.Location{Placeholder: "origin"}, Visibility: v1pb.Visibility_PUBLIC}})
		require.NoError(t, err)
		require.Len(t, legacy.Locations, 1)
		require.Equal(t, "origin", legacy.Locations[0].Placeholder)
	}
	_, err = ts.Service.CreateMemo(owner, &v1pb.CreateMemoRequest{Memo: &v1pb.Memo{Content: "no place"}})
	require.NoError(t, err)
	history, err := ts.Service.ListMemos(owner, &v1pb.ListMemosRequest{Filter: "has_location"})
	require.NoError(t, err)
	require.Len(t, history.Memos, 1)
	require.Equal(t, "users/location-owner", history.Memos[0].Creator)
	_, err = ts.Service.ListMemos(ctx, &v1pb.ListMemosRequest{Filter: "has_location"})
	require.Equal(t, codes.Unauthenticated, status.Code(err))
	stats, err := ts.Service.ListAllUserStats(owner, &v1pb.ListAllUserStatsRequest{Filter: `has_location || visibility == "PUBLIC"`})
	require.NoError(t, err)
	require.Len(t, stats.Stats, 1)
}
