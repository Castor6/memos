package v1

import (
	"testing"

	"github.com/stretchr/testify/require"

	v1pb "github.com/usememos/memos/proto/gen/api/v1"
)

func TestMemoLocationWebhookPrivacy(t *testing.T) {
	first := &v1pb.Location{Placeholder: "Office", City: "Berlin", Country: "DE", PlaceId: "privateID", Latitude: 52.52, Longitude: 13.405}
	memo := &v1pb.Memo{Location: first, Locations: []*v1pb.Location{first, {Placeholder: "Private place"}}}
	payload, err := convertMemoToWebhookPayload(memo)
	require.NoError(t, err)
	require.Empty(t, payload.Memo.Locations)
	require.Equal(t, "Office", payload.Memo.Location.Placeholder)
	require.Empty(t, payload.Memo.Location.PlaceId)
	require.Empty(t, payload.Memo.Location.City)
	require.Empty(t, payload.Memo.Location.Country)
	require.Len(t, memo.Locations, 2)
	require.Equal(t, "privateID", memo.Location.PlaceId)
}
