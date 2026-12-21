package v1

import (
	"context"
	"errors"
	"maps"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

var (
	placeTagIdentifier = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)
	placeTagColor      = regexp.MustCompile(`^#[a-fA-F0-9]{6}$`)
	placeAnchor        = regexp.MustCompile(`^[a-z0-9]{1,13}$`)
)

// Go's unicode tables do not expose Emoji or Emoji_Modifier_Base. These
// character classes use those Unicode 17 properties, excluding ASCII keycap
// bases, regional indicators and skin tones, which require their own sequences.
const (
	emojiBase = "[©®‼⁉™ℹ↔-↙↩↪⌚⌛⌨⏏⏩-⏳⏸-⏺Ⓜ▪▫▶◀◻-◾☀-☄☎☑☔☕☘☝☠☢☣☦☪☮☯☸-☺♀♂♈-♓♟♠♣♥♦♨♻♾♿" +
		"⚒-⚗⚙⚛⚜⚠⚡⚧⚪⚫⚰⚱⚽⚾⛄⛅⛈⛎⛏⛑⛓⛔⛩⛪⛰-⛵⛷-⛺⛽✂✅✈-✍✏✒✔✖✝✡✨✳✴❄❇❌❎❓-❕❗❣❤➕-➗➡➰➿" +
		"⤴⤵⬅-⬇⬛⬜⭐⭕〰〽㊗㊙🀄🃏🅰🅱🅾🅿🆎🆑-🆚🈁🈂🈚🈯🈲-🈺🉐🉑🌀-🌡🌤-🎓🎖🎗" +
		"🎙-🎛🎞-🏰🏳-🏵🏷-🏺🐀-📽📿-🔽🕉-🕎🕐-🕧🕯🕰🕳-🕺🖇🖊-🖍🖐🖕🖖" +
		"🖤🖥🖨🖱🖲🖼🗂-🗄🗑-🗓🗜-🗞🗡🗣🗨🗯🗳🗺-🙏🚀-🛅🛋-🛒🛕-🛘🛜-🛥" +
		"🛩🛫🛬🛰🛳-🛼🟠-🟫🟰🤌-🤺🤼-🥅🥇-🧿🩰-🩼🪀-🪊🪎-🫆🫈🫍-🫜🫟-🫪" +
		"🫯-🫸]"
	emojiModifierBase = "[☝⛹✊-✍🎅🏂-🏄🏇🏊-🏌👂👃👆-👐👦-👸👼💁-💃💅-💇💏💑💪🕴🕵🕺🖐🖕🖖" +
		"🙅-🙇🙋-🙏🚣🚴-🚶🛀🛌🤌🤏🤘-🤟🤦🤰-🤹🤼-🤾🥷🦵🦶🦸🦹🦻🧍-🧏🧑-🧝" +
		"🫃-🫅🫰-🫸]"
	emojiUnit = "(?:" + emojiBase + "\ufe0f?|" + emojiModifierBase + "[🏻-🏿])"
)

var placeTagEmoji = regexp.MustCompile("^(?:" +
	"[0-9#*]\ufe0f?\u20e3|" +
	"[🇦-🇿]{2}|" +
	"🏴\U000e0067\U000e0062(?:\U000e0065\U000e006e\U000e0067|\U000e0073\U000e0063\U000e0074|\U000e0077\U000e006c\U000e0073)\U000e007f|" +
	emojiUnit + "(?:\u200d" + emojiUnit + ")*)$")

func validPlaceTagIcon(icon string) bool {
	if len(icon) > 64 {
		return false
	}
	if value, ok := strings.CutPrefix(icon, "char:"); ok {
		r, size := utf8.DecodeRuneInString(value)
		return size == len(value) && (unicode.IsLetter(r) || unicode.IsDigit(r))
	}
	if value, ok := strings.CutPrefix(icon, "emoji:"); ok {
		return placeTagEmoji.MatchString(value)
	}
	return placeTagIdentifier.MatchString(icon)
}

func defaultPlaceTags() *storepb.PlaceTagsUserSetting_Space {
	return &storepb.PlaceTagsUserSetting_Space{
		Tags: []*storepb.PlaceTagsUserSetting_Tag{
			{Id: "food", Name: "美食", Icon: "utensils", Color: "#EA7624"},
			{Id: "scenery", Name: "风景", Icon: "mountain", Color: "#15966E"},
			{Id: "hotel", Name: "住宿", Icon: "bed", Color: "#3578D6"},
			{Id: "shopping", Name: "购物", Icon: "shopping-bag", Color: "#DB5488"},
			{Id: "culture", Name: "人文", Icon: "landmark", Color: "#8857CD"},
		},
	}
}

// Read a fresh snapshot for every patch. Generic settings reads can concurrently
// refresh the shared cache with a snapshot from before the previous edit.
func (s *APIV1Service) placeTagsSetting(ctx context.Context, userID int32, name string, patch *v1pb.UpdateUserSettingRequest) (*v1pb.UserSetting, error) {
	space, err := s.validateSelectedSpace(ctx, userID)
	if err != nil {
		return nil, err
	}
	if patch != nil {
		mu := &s.placeTagsMu[uint32(userID)%uint32(len(s.placeTagsMu))]
		mu.Lock()
		defer mu.Unlock()
	}
	rows, err := s.Store.ListUserSettings(ctx, &store.FindUserSetting{UserID: &userID, Key: storepb.UserSetting_PLACE_TAGS})
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to read place tags")
	}
	spaces := map[string]*storepb.PlaceTagsUserSetting_Space{}
	if len(rows) > 0 {
		maps.Copy(spaces, rows[0].GetPlaceTags().GetSpaces())
	}
	current := spaces[space]
	if current == nil {
		current = defaultPlaceTags()
	}
	if patch != nil {
		next, err := mergePlaceTags(current, patch.Setting.GetPlaceTagsSetting(), patch.UpdateMask.Paths)
		if err != nil {
			return nil, err
		}
		spaces[space] = next
		_, err = s.Store.UpsertUserSetting(ctx, &storepb.UserSetting{
			UserId: userID, Key: storepb.UserSetting_PLACE_TAGS,
			Value: &storepb.UserSetting_PlaceTags{PlaceTags: &storepb.PlaceTagsUserSetting{Spaces: spaces}},
		})
		if errors.Is(err, store.ErrPlaceTagsTooLarge) {
			return nil, status.Errorf(codes.ResourceExhausted, "%s", err)
		}
		if err != nil {
			return nil, status.Errorf(codes.Internal, "failed to save place tags")
		}
		current = next
	}
	result := &v1pb.UserSetting_PlaceTagsSetting{}
	for _, tag := range current.Tags {
		result.Tags = append(result.Tags, &v1pb.UserSetting_PlaceTagsSetting_Tag{Id: tag.Id, Name: tag.Name, Icon: tag.Icon, Color: tag.Color})
	}
	for _, key := range slices.Sorted(maps.Keys(current.Places)) {
		result.Places = append(result.Places, &v1pb.UserSetting_PlaceTagsSetting_Assignment{PlaceKey: key, TagIds: slices.Clone(current.Places[key].TagIds)})
	}
	return &v1pb.UserSetting{Name: name, Value: &v1pb.UserSetting_PlaceTagsSetting_{PlaceTagsSetting: result}}, nil
}

func mergePlaceTags(current *storepb.PlaceTagsUserSetting_Space, patch *v1pb.UserSetting_PlaceTagsSetting, fields []string) (*storepb.PlaceTagsUserSetting_Space, error) {
	if patch == nil || slices.ContainsFunc(fields, func(field string) bool { return field != "tags" && field != "places" }) {
		return nil, status.Errorf(codes.InvalidArgument, "invalid place tag update")
	}
	next := &storepb.PlaceTagsUserSetting_Space{Tags: slices.Clone(current.Tags), Places: map[string]*storepb.PlaceTagsUserSetting_Assignment{}}
	maps.Copy(next.Places, current.Places)
	index := make(map[string]int, len(current.Tags))
	for i, tag := range current.Tags {
		index[tag.Id] = i
	}
	if slices.Contains(fields, "tags") {
		seen := map[string]bool{}
		for _, tag := range patch.Tags {
			name := strings.TrimSpace(tag.GetName())
			if name == "" || utf8.RuneCountInString(name) > 24 || strings.ContainsFunc(name, unicode.IsControl) ||
				!placeTagIdentifier.MatchString(tag.Id) || !validPlaceTagIcon(tag.Icon) || !placeTagColor.MatchString(tag.Color) || seen[tag.Id] {
				return nil, status.Errorf(codes.InvalidArgument, "invalid or duplicate place tag")
			}
			seen[tag.Id] = true
			entry := &storepb.PlaceTagsUserSetting_Tag{Id: tag.Id, Name: name, Icon: tag.Icon, Color: tag.Color}
			if i, ok := index[tag.Id]; ok {
				next.Tags[i] = entry
			} else {
				if len(next.Tags) >= 1000 {
					return nil, status.Errorf(codes.InvalidArgument, "too many place tags")
				}
				index[tag.Id] = len(next.Tags)
				next.Tags = append(next.Tags, entry)
			}
		}
		names := map[string]bool{}
		for _, tag := range next.Tags {
			key := strings.ToLower(tag.Name)
			if names[key] {
				return nil, status.Errorf(codes.InvalidArgument, "duplicate place tag name")
			}
			names[key] = true
		}
	}
	if slices.Contains(fields, "places") {
		seen := map[string]bool{}
		for _, place := range patch.Places {
			key := place.GetPlaceKey()
			if !placeAnchor.MatchString(key) || seen[key] {
				return nil, status.Errorf(codes.InvalidArgument, "invalid or duplicate place key")
			}
			seen[key] = true
			if len(place.TagIds) == 0 {
				delete(next.Places, key)
				continue
			}
			ids := map[string]bool{}
			for _, id := range place.TagIds {
				if _, ok := index[id]; !ok || ids[id] {
					return nil, status.Errorf(codes.InvalidArgument, "unknown or duplicate place tag ID")
				}
				ids[id] = true
			}
			next.Places[key] = &storepb.PlaceTagsUserSetting_Assignment{TagIds: slices.Clone(place.TagIds)}
		}
	}
	return next, nil
}
