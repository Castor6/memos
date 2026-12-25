package v1

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"image/png"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

const (
	tagImageUpload   = "data:image/png;base64,"
	tagImagePrefix   = "image:"
	tagImageSize     = 128
	maxTagImageBytes = 96 << 10
)

var tagImageRef = regexp.MustCompile(`^image:[0-9a-f]{32}$`)

func (s *APIV1Service) tagImageDir(userID int32) string {
	return filepath.Join(s.Profile.Data, ".tag-images", strconv.Itoa(int(userID)))
}

// The same lock covers the settings snapshot, file creation and cleanup after commit.
func (s *APIV1Service) lockTagSettings(userID int32) func() {
	mu := &s.tagSettingsMu[uint32(userID)%uint32(len(s.tagSettingsMu))]
	mu.Lock()
	return mu.Unlock
}

// Generic settings reads can repopulate the cache with an older snapshot.
func (s *APIV1Service) readTagSetting(ctx context.Context, userID int32, key storepb.UserSetting_Key) (*storepb.UserSetting, error) {
	rows, err := s.Store.ListUserSettings(ctx, &store.FindUserSetting{UserID: &userID, Key: key})
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to read tag settings")
	}
	if len(rows) == 0 {
		return nil, nil
	}
	return rows[0], nil
}

// tagIcons exposes only the selected space's icon fields, never other metadata.
func tagIcons(setting *storepb.UserSetting, space string) []*string {
	var icons []*string
	for key, tag := range setting.GetTags().GetTags() {
		if tag != nil && tagBelongsToSpace(key, space) {
			icons = append(icons, &tag.Emoji)
		}
	}
	for _, tag := range setting.GetPlaceTags().GetSpaces()[space].GetTags() {
		if tag != nil {
			icons = append(icons, &tag.Icon)
		}
	}
	return icons
}

// GetTagImage returns a PNG referenced by this user's tags in the selected space.
func (s *APIV1Service) GetTagImage(ctx context.Context, request *v1pb.GetTagImageRequest) (*v1pb.GetTagImageResponse, error) {
	user, err := s.fetchCurrentUser(ctx)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to get current user")
	}
	if user == nil {
		return nil, status.Errorf(codes.Unauthenticated, "user not authenticated")
	}
	ref := tagImagePrefix + request.GetId()
	if !tagImageRef.MatchString(ref) {
		return nil, status.Errorf(codes.InvalidArgument, "invalid tag image ID")
	}
	space, err := s.validateSelectedSpace(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	found, err := s.hasTagImage(ctx, user.ID, space, ref)
	if err != nil {
		return nil, err
	}
	if !found {
		return nil, status.Errorf(codes.NotFound, "tag image not found")
	}
	data, err := os.ReadFile(filepath.Join(s.tagImageDir(user.ID), request.Id+".png"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, status.Errorf(codes.NotFound, "tag image not found")
	}
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to read tag image")
	}
	return &v1pb.GetTagImageResponse{Content: data}, nil
}

func (s *APIV1Service) hasTagImage(ctx context.Context, userID int32, space, ref string) (bool, error) {
	matches := func(setting *storepb.UserSetting) bool {
		return slices.ContainsFunc(tagIcons(setting, space), func(icon *string) bool { return *icon == ref })
	}
	// Check both cached settings before refreshing either one. Otherwise each
	// place icon would force a database read of the unrelated note tags.
	recheck := make([]storepb.UserSetting_Key, 0, 2)
	for _, key := range []storepb.UserSetting_Key{storepb.UserSetting_TAGS, storepb.UserSetting_PLACE_TAGS} {
		setting, err := s.Store.GetUserSetting(ctx, &store.FindUserSetting{UserID: &userID, Key: key})
		if err != nil {
			return false, status.Errorf(codes.Internal, "failed to read tag settings")
		}
		if matches(setting) {
			return true, nil
		}
		// Missing rows are never cached. A non-nil snapshot could predate the upload.
		if setting != nil {
			recheck = append(recheck, key)
		}
	}
	for _, key := range recheck {
		setting, err := s.readTagSetting(ctx, userID, key)
		if err != nil {
			return false, err
		}
		if matches(setting) {
			return true, nil
		}
	}
	return false, nil
}

// Verify dimensions before decoding and strip metadata by encoding only the pixels.
func writeTagImage(dir, encoded string) (string, error) {
	if len(encoded) > base64.StdEncoding.EncodedLen(maxTagImageBytes) {
		return "", status.Errorf(codes.InvalidArgument, "tag image exceeds 96 KiB")
	}
	data, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil {
		return "", status.Errorf(codes.InvalidArgument, "invalid tag image encoding")
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width != tagImageSize || cfg.Height != tagImageSize {
		return "", status.Errorf(codes.InvalidArgument, "expected a 128x128 PNG tag image")
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return "", status.Errorf(codes.InvalidArgument, "invalid tag image")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", status.Errorf(codes.Internal, "failed to create tag image directory")
	}
	var id [16]byte
	rand.Read(id[:])
	name := hex.EncodeToString(id[:])
	path := filepath.Join(dir, name+".png")
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return "", status.Errorf(codes.Internal, "failed to create tag image")
	}
	encodeErr := png.Encode(file, img)
	if err := file.Close(); err != nil || encodeErr != nil {
		os.Remove(path)
		return "", status.Errorf(codes.Internal, "failed to write tag image")
	}
	return tagImagePrefix + name, nil
}

// Only references in the prior snapshot of this setting and space can be reused.
// Track the final set, rather than individual tag names, to support renames and
// multiple rules sharing an icon. Newly written files are private until commit.
func (s *APIV1Service) saveTagSetting(ctx context.Context, space string, previous, next *storepb.UserSetting) error {
	dir := s.tagImageDir(next.UserId)
	retained := map[string]bool{}
	for _, icon := range tagIcons(previous, space) {
		retained[*icon] = false
	}
	var cleanup []string
	defer func() {
		for _, ref := range cleanup {
			path := filepath.Join(dir, strings.TrimPrefix(ref, tagImagePrefix)+".png")
			if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
				slog.Warn("failed to clean up tag image", "user_id", next.UserId, "error", err)
			}
		}
	}()

	for _, icon := range tagIcons(next, space) {
		// Plain text saved before image support may use a reserved prefix.
		if _, known := retained[*icon]; known {
			retained[*icon] = true
			continue
		}
		if encoded, ok := strings.CutPrefix(*icon, tagImageUpload); ok {
			if err := ctx.Err(); err != nil {
				return status.FromContextError(err).Err()
			}
			ref, err := writeTagImage(dir, encoded)
			if err != nil {
				return err
			}
			cleanup = append(cleanup, ref)
			*icon = ref
			continue
		}
		value := strings.ToLower(strings.TrimSpace(*icon))
		if strings.HasPrefix(value, tagImagePrefix) || strings.HasPrefix(value, "data:") ||
			strings.HasPrefix(value, "http://") || strings.HasPrefix(value, "https://") {
			return status.Errorf(codes.InvalidArgument, "invalid or unknown tag image")
		}
	}
	if _, err := s.Store.UpsertUserSetting(ctx, next); err != nil {
		if errors.Is(err, store.ErrPlaceTagsTooLarge) {
			return status.Errorf(codes.ResourceExhausted, "%s", err)
		}
		return status.Errorf(codes.Internal, "failed to save tag settings")
	}
	cleanup = nil
	for ref, used := range retained {
		if !used && tagImageRef.MatchString(ref) {
			cleanup = append(cleanup, ref)
		}
	}
	return nil
}
