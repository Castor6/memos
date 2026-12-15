package v1

import (
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
)

func prepareMemoLocations(locations []*v1pb.Location) ([]*storepb.MemoPayload_Location, error) {
	if len(locations) > 100 {
		return nil, status.Errorf(codes.InvalidArgument, "too many memo locations")
	}
	result := make([]*storepb.MemoPayload_Location, 0, len(locations))
	seen := make(map[string]bool, len(locations))
	for _, loc := range locations {
		// Positive range checks reject NaN as well as infinity.
		if loc == nil || !(loc.Latitude >= -90 && loc.Latitude <= 90 && loc.Longitude >= -180 && loc.Longitude <= 180) {
			return nil, status.Errorf(codes.InvalidArgument, "invalid location coordinates")
		}
		if len(loc.City) > 512 || len(loc.Country) > 512 || len(loc.PlaceId) > 1024 || len(loc.Placeholder) > 4096 {
			return nil, status.Errorf(codes.InvalidArgument, "location text too long")
		}
		if loc.PlaceId != "" && seen[loc.PlaceId] {
			return nil, status.Errorf(codes.InvalidArgument, "duplicate place ID")
		}
		seen[loc.PlaceId] = true
		result = append(result, convertLocationToStore(loc))
	}
	return result, nil
}

func replaceMemoLocations(payload *storepb.MemoPayload, locations []*storepb.MemoPayload_Location) {
	payload.Location, payload.AdditionalLocations = nil, nil
	if len(locations) > 0 {
		payload.Location, payload.AdditionalLocations = locations[0], locations[1:]
	}
}

// Legacy clients only know the first place. Keep its metadata when renaming it,
// but never promote a previously private place when the visible location is removed.
func updateLegacyLocation(payload *storepb.MemoPayload, next *storepb.MemoPayload_Location) error {
	if next == nil {
		if len(payload.AdditionalLocations) > 0 {
			return status.Errorf(codes.FailedPrecondition, "use the locations field to remove multiple places")
		}
		payload.Location = nil
		return nil
	}
	if old := payload.Location; old != nil && old.Latitude == next.Latitude && old.Longitude == next.Longitude &&
		next.City == "" && next.Country == "" && next.PlaceId == "" {
		next.City, next.Country, next.PlaceId = old.City, old.Country, old.PlaceId
	}
	for _, other := range payload.AdditionalLocations {
		if next.PlaceId != "" && next.PlaceId == other.PlaceId {
			return status.Errorf(codes.InvalidArgument, "duplicate place ID")
		}
	}
	payload.Location = next
	return nil
}

func publicMemoLocation(loc *v1pb.Location) *v1pb.Location {
	if loc == nil {
		return nil
	}
	return &v1pb.Location{Placeholder: loc.Placeholder, Latitude: loc.Latitude, Longitude: loc.Longitude}
}
