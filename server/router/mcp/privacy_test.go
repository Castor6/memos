package mcp

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/labstack/echo/v5"
	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/profile"
	v1pb "github.com/usememos/memos/proto/gen/api/v1"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/server/auth"
	apiv1 "github.com/usememos/memos/server/router/api/v1"
	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

func newMCPTestGateway(t *testing.T) (*echo.Echo, *apiv1.APIV1Service, *store.User, http.Header) {
	t.Helper()
	ctx := context.Background()
	st := teststore.NewTestingStore(ctx, t)
	t.Cleanup(func() { require.NoError(t, st.Close()) })
	p := &profile.Profile{Demo: true, Data: t.TempDir(), Driver: "sqlite", DSN: ":memory:"}
	service := apiv1.NewAPIV1Service("test-secret", p, st)
	t.Cleanup(service.CloseUploads)
	server := echo.New()
	require.NoError(t, service.RegisterGateway(ctx, server))
	user, err := st.CreateUser(ctx, &store.User{Username: "gateway-user", Role: store.RoleAdmin})
	require.NoError(t, err)
	app := context.WithValue(ctx, auth.UserIDContextKey, user.ID)
	pat, err := service.CreatePersonalAccessToken(app, &v1pb.CreatePersonalAccessTokenRequest{Parent: "users/" + user.Username})
	require.NoError(t, err)
	mcpService, err := NewMCPService(p, server)
	require.NoError(t, err)
	mcpService.RegisterRoutes(server)
	initializeMCP(t, server)
	return server, service, user, http.Header{"Authorization": {"Bearer " + pat.Token}}
}

func TestMCPPrivacyThroughRealGatewayWithSamePAT(t *testing.T) {
	server, service, user, headers := newMCPTestGateway(t)
	app := context.WithValue(t.Context(), auth.UserIDContextKey, user.ID)
	memo, err := service.CreateMemo(app, &v1pb.CreateMemoRequest{Memo: &v1pb.Memo{Content: "private gateway content", McpHidden: true}})
	require.NoError(t, err)
	result := callMCPTool(t, server, headers, "memo_get_memo", map[string]any{"memo": memo.Name})
	requireMCPToolError(t, result, "404 Not Found")
	req := httptest.NewRequest(http.MethodGet, "/api/v1/"+memo.Name, nil)
	req.Header = headers.Clone()
	req.Header.Set("X-MCP-Request", "true")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, req)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	require.Contains(t, recorder.Body.String(), "private gateway content")
}

func TestMCPPersonalSpaceIsolationThroughRealGateway(t *testing.T) {
	server, service, user, headers := newMCPTestGateway(t)
	_, err := service.Store.UpsertUserSetting(t.Context(), &storepb.UserSetting{
		UserId: user.ID,
		Key:    storepb.UserSetting_GENERAL,
		Value:  &storepb.UserSetting_General{General: &storepb.GeneralUserSetting{Spaces: map[string]string{"work": "Work"}}},
	})
	require.NoError(t, err)
	result := callMCPTool(t, server, headers, "space_list_spaces", map[string]any{})
	require.NotEqual(t, true, result["isError"], result)
	require.Equal(t, map[string]any{"spaces": []any{
		map[string]any{"id": "", "name": "Default", "isDefault": true},
		map[string]any{"id": "work", "name": "Work", "isDefault": false},
	}}, result["structuredContent"])

	notes := map[string]string{"": "home-note", "work": "work-note"}
	for space, id := range notes {
		result := callMCPTool(t, server, headers, "memo_create_memo", map[string]any{
			"space": space, "memoId": id, "body": map[string]any{"content": id},
		})
		require.NotEqual(t, true, result["isError"], result)
		created, ok := result["structuredContent"].(map[string]any)
		require.True(t, ok)
		require.Equal(t, "memos/"+id, created["name"])
	}
	for space, id := range notes {
		result := callMCPTool(t, server, headers, "memo_list_memos", map[string]any{"space": space})
		require.NotEqual(t, true, result["isError"], result)
		structured, ok := result["structuredContent"].(map[string]any)
		require.True(t, ok)
		list, ok := structured["memos"].([]any)
		require.True(t, ok)
		require.Len(t, list, 1)
		first, ok := list[0].(map[string]any)
		require.True(t, ok)
		require.Equal(t, "memos/"+id, first["name"])
		for _, target := range notes {
			result := callMCPTool(t, server, headers, "memo_get_memo", map[string]any{"space": space, "memo": target})
			if target == id {
				require.NotEqual(t, true, result["isError"], result)
				fetched, ok := result["structuredContent"].(map[string]any)
				require.True(t, ok)
				require.Equal(t, id, fetched["content"])
			} else {
				requireMCPToolError(t, result, "404 Not Found")
			}
		}
	}
	result = callMCPTool(t, server, headers, "memo_list_memos", map[string]any{"space": "unknown"})
	requireMCPToolError(t, result, "400 Bad Request: unknown personal space")
}
