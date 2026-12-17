package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/internal/mcpaccess"
	"github.com/usememos/memos/internal/profile"
	memosproto "github.com/usememos/memos/proto"
)

func TestIsAllowedMCPOrigin(t *testing.T) {
	profile := &profile.Profile{InstanceURL: "https://memos.example.com/app"}

	tests := []struct {
		name   string
		host   string
		origin string
		want   bool
	}{
		{name: "empty origin", host: "localhost:5230", origin: "", want: true},
		{name: "same http host", host: "localhost:5230", origin: "http://localhost:5230", want: true},
		{name: "same https host", host: "memos.example.com", origin: "https://memos.example.com", want: true},
		{name: "configured instance URL origin", host: "127.0.0.1:5230", origin: "https://memos.example.com", want: true},
		{name: "configured instance URL ignores path", host: "127.0.0.1:5230", origin: "https://memos.example.com", want: true},
		{name: "different host", host: "localhost:5230", origin: "https://evil.example.com", want: false},
		{name: "invalid origin", host: "localhost:5230", origin: "not a url", want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			require.Equal(t, test.want, isAllowedMCPOrigin(test.host, test.origin, profile))
		})
	}
}

func TestNewMCPServiceRegistersCuratedTools(t *testing.T) {
	echoServer := echo.New()

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	require.NotNil(t, service.handler)
	require.Len(t, service.operationsByTool, len(curatedOperationIDs))

	operation := service.operationsByTool["memo_list_memos"]
	require.NotNil(t, operation)
	require.Equal(t, "MemoService_ListMemos", operation.OperationID)
	require.Equal(t, "GET", operation.Method)
	require.Equal(t, "/api/v1/memos", operation.Path)
}

func TestNewMCPServiceUsesEmbeddedOpenAPISpec(t *testing.T) {
	t.Chdir(t.TempDir())

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echo.New())
	require.NoError(t, err)
	require.NotNil(t, service.handler)
	require.Len(t, service.operationsByTool, len(curatedOperationIDs))
}

func TestEmbeddedOpenAPISpecMatchesGeneratedFile(t *testing.T) {
	generated, err := os.ReadFile("../../../proto/gen/openapi.yaml")
	require.NoError(t, err)
	require.Equal(t, generated, memosproto.OpenAPIYAML())
}

func TestMCPToolCallSelectsSpacePerRequest(t *testing.T) {
	server := echo.New()
	var lookups, settings, writes int
	var forwarded [][]string
	server.GET("/api/v1/auth/me", func(c *echo.Context) error {
		lookups++
		if c.Request().Header.Get("Authorization") != "Bearer token" {
			return c.JSON(http.StatusUnauthorized, map[string]string{"message": "authentication required"})
		}
		return c.JSON(http.StatusOK, map[string]any{"user": map[string]string{"name": "users/alice"}})
	})
	server.GET("/api/v1/users/alice/settings/GENERAL", func(c *echo.Context) error {
		settings++
		require.True(t, mcpaccess.IsRequest(c.Request().Context()))
		require.Equal(t, "Bearer token", c.Request().Header.Get("Authorization"))
		require.NotContains(t, c.Request().Header, "X-Memos-Space")
		return c.JSON(http.StatusOK, map[string]any{"generalSetting": map[string]any{"spaces": map[string]string{"work": "Work"}}})
	})
	server.GET("/api/v1/memos", func(c *echo.Context) error {
		forwarded = append(forwarded, c.Request().Header.Values("X-Memos-Space"))
		require.Equal(t, "Bearer token", c.Request().Header.Get("Authorization"))
		require.Equal(t, "7", c.QueryParam("pageSize"))
		require.False(t, c.Request().URL.Query().Has("space"))
		return c.JSON(http.StatusOK, map[string]any{"memos": []any{}})
	})
	server.POST("/api/v1/memos", func(c *echo.Context) error {
		writes++
		return c.NoContent(http.StatusCreated)
	})
	service, err := NewMCPService(nil, server)
	require.NoError(t, err)
	service.RegisterRoutes(server)
	initializeMCP(t, server)
	headers := http.Header{"X-Memos-Space": {"incoming"}, "Authorization": {"Bearer token"}}
	for _, args := range []map[string]any{{"pageSize": 7}, {"pageSize": 7, "space": ""}, {"pageSize": 7, "space": "work"}} {
		result := callMCPTool(t, server, headers, "memo_list_memos", args)
		require.NotEqual(t, true, result["isError"], result)
	}
	require.Equal(t, 1, lookups)
	require.Equal(t, 1, settings)
	duplicate := callMCPTool(t, server, headers, "memo_create_memo", map[string]any{"body": map[string]any{"content": "private", "space": "work"}})
	requireMCPToolError(t, duplicate, "body.space is not supported; pass top-level space instead")
	for _, invalid := range []string{"missing", "Work", " work", "work\r\n"} {
		result := callMCPTool(t, server, headers, "memo_create_memo", map[string]any{"space": invalid, "body": map[string]any{"content": "private"}})
		requireMCPToolError(t, result, "400 Bad Request: unknown personal space")
	}
	result := callMCPTool(t, server, nil, "memo_list_memos", map[string]any{"space": "work"})
	requireMCPToolError(t, result, "401 Unauthorized: authentication required")
	require.Equal(t, [][]string{nil, nil, {"work"}}, forwarded)
	require.Zero(t, writes)
}

func TestMCPListSpacesProjectsOnlyPersonalSpaces(t *testing.T) {
	spaces := map[string]string{"z": "First", "a": "Last"}
	server := echo.New()
	server.GET("/api/v1/auth/me", func(c *echo.Context) error {
		require.True(t, mcpaccess.IsRequest(c.Request().Context()))
		if c.Request().Header.Get("Authorization") == "" {
			return c.JSON(http.StatusOK, map[string]any{})
		}
		return c.JSON(http.StatusOK, map[string]any{"user": map[string]string{"name": "users/alice"}})
	})
	server.GET("/api/v1/users/alice/settings/GENERAL", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]any{"generalSetting": map[string]any{
			"spaces": spaces, "locale": "en", "commonWords": []string{"private"},
		}})
	})
	service, err := NewMCPService(nil, server)
	require.NoError(t, err)
	service.RegisterRoutes(server)
	initializeMCP(t, server)
	headers := http.Header{"Authorization": {"Bearer token"}}
	result := callMCPTool(t, server, headers, "space_list_spaces", map[string]any{})
	want := `{"spaces":[{"id":"","name":"Default","isDefault":true},{"id":"a","name":"Last","isDefault":false},{"id":"z","name":"First","isDefault":false}]}`
	data, err := json.Marshal(result["structuredContent"])
	require.NoError(t, err)
	require.JSONEq(t, want, string(data))
	content, ok := result["content"].([]any)
	require.True(t, ok)
	require.NotEmpty(t, content)
	block, ok := content[0].(map[string]any)
	require.True(t, ok)
	text, ok := block["text"].(string)
	require.True(t, ok)
	require.JSONEq(t, want, text)
	spaces[""] = "Home"
	result = callMCPTool(t, server, headers, "space_list_spaces", map[string]any{})
	data, err = json.Marshal(result["structuredContent"])
	require.NoError(t, err)
	require.JSONEq(t, strings.Replace(want, "Default", "Home", 1), string(data))
	requireMCPToolError(t, callMCPTool(t, server, nil, "space_list_spaces", map[string]any{}), "401 Unauthorized: authentication required")
	requireMCPToolError(t, callMCPTool(t, server, headers, "space_list_spaces", map[string]any{"space": "a"}), `unknown argument "space"`)
}

func TestMCPProtocolListsAvailableTools(t *testing.T) {
	echoServer := echo.New()

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	service.RegisterRoutes(echoServer)

	initializeMCP(t, echoServer)
	response := postMCP(t, echoServer, nil, map[string]any{
		"jsonrpc": "2.0",
		"id":      2,
		"method":  "tools/list",
	})

	result, ok := response["result"].(map[string]any)
	require.True(t, ok)
	tools, ok := result["tools"].([]any)
	require.True(t, ok)
	require.Len(t, tools, len(curatedOperationIDs)+1)

	names := map[string]struct{}{}
	for _, rawTool := range tools {
		tool, ok := rawTool.(map[string]any)
		require.True(t, ok)
		name, ok := tool["name"].(string)
		require.True(t, ok)
		names[name] = struct{}{}
		require.Contains(t, tool, "inputSchema")
		require.Contains(t, tool, "outputSchema")
		input, ok := tool["inputSchema"].(map[string]any)
		require.True(t, ok)
		props := schemaProperties(input["properties"])
		if strings.HasPrefix(name, "memo_") || strings.HasPrefix(name, "attachment_") {
			require.Equal(t, "string", schemaProperties(props["space"])["type"], name)
			require.NotContains(t, requiredNames(input["required"]), "space", name)
		} else {
			require.NotContains(t, props, "space", name)
		}
		require.Equal(t, false, input["additionalProperties"], name)
		if name == "memo_create_memo" || name == "memo_update_memo" || name == "memo_create_memo_comment" {
			body := schemaProperties(props["body"])
			require.NotContains(t, body["properties"], "space", name)
			require.NotContains(t, body, "propertyNames", name)
		} else if name == "space_list_spaces" {
			require.Empty(t, props)
			output, ok := tool["outputSchema"].(map[string]any)
			require.True(t, ok)
			require.Equal(t, []string{"spaces"}, requiredNames(output["required"]))
			require.Equal(t, false, output["additionalProperties"])
			require.NoError(t, validateArgumentsWithJSONSchema(output, map[string]any{
				"spaces": []any{map[string]any{"id": "", "name": "Default", "isDefault": true}},
			}))
			array := schemaProperties(schemaProperties(output["properties"])["spaces"])
			require.Equal(t, "array", array["type"])
			item := schemaProperties(array["items"])
			require.ElementsMatch(t, []string{"id", "name", "isDefault"}, requiredNames(item["required"]))
			require.Equal(t, false, item["additionalProperties"])
			data, err := json.Marshal([]any{input, output})
			require.NoError(t, err)
			require.NotContains(t, string(data), `"$ref"`)
			require.NotContains(t, string(data), `"format"`)
		}
	}
	require.Contains(t, names, "space_list_spaces")
	require.Contains(t, names, "memo_list_memos")
	require.Contains(t, names, "memo_create_memo")
	require.NotContains(t, names, "auth_sign_in")
	require.NotContains(t, names, "user_create_user")
}

func TestMCPToolCallReturnsObjectStructuredContent(t *testing.T) {
	echoServer := echo.New()
	echoServer.GET("/api/v1/memos", func(c *echo.Context) error {
		return c.JSON(http.StatusOK, map[string]any{
			"memos": []any{map[string]any{"name": "memos/abc123"}},
		})
	})

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	service.RegisterRoutes(echoServer)

	initializeMCP(t, echoServer)
	response := postMCP(t, echoServer, nil, map[string]any{
		"jsonrpc": "2.0",
		"id":      2,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "memo_list_memos",
			"arguments": map[string]any{
				"pageSize": 1,
			},
		},
	})

	result, ok := response["result"].(map[string]any)
	require.True(t, ok)
	require.Equal(t, map[string]any{
		"memos": []any{map[string]any{"name": "memos/abc123"}},
	}, result["structuredContent"])
}

func TestMCPToolCallAllowsGatewayToInferMemoUpdateMask(t *testing.T) {
	echoServer := echo.New()
	routeHits := 0
	echoServer.PATCH("/api/v1/memos/:memo", func(c *echo.Context) error {
		routeHits++
		require.Equal(t, "abc123", c.Param("memo"))
		require.Empty(t, c.QueryParam("updateMask"))

		body := map[string]any{}
		require.NoError(t, json.NewDecoder(c.Request().Body).Decode(&body))
		require.Equal(t, map[string]any{"content": "updated"}, body)
		return c.JSON(http.StatusOK, map[string]any{
			"name":    "memos/abc123",
			"content": "updated",
		})
	})

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	service.RegisterRoutes(echoServer)

	initializeMCP(t, echoServer)
	response := postMCP(t, echoServer, nil, map[string]any{
		"jsonrpc": "2.0",
		"id":      2,
		"method":  "tools/call",
		"params": map[string]any{
			"name": "memo_update_memo",
			"arguments": map[string]any{
				"memo": "memos/abc123",
				"body": map[string]any{"content": "updated"},
			},
		},
	})

	result, ok := response["result"].(map[string]any)
	require.True(t, ok)
	require.NotEqual(t, true, result["isError"])
	require.Equal(t, map[string]any{
		"name":    "memos/abc123",
		"content": "updated",
	}, result["structuredContent"])
	require.Equal(t, 1, routeHits)
}

func TestMCPToolCallBindsMemoFromPathForBodyStarOperations(t *testing.T) {
	register := func(e *echo.Echo, method, path string, handler func(*echo.Context) error) {
		switch method {
		case http.MethodPatch:
			e.PATCH(path, handler)
		case http.MethodPost:
			e.POST(path, handler)
		default:
			t.Fatalf("unsupported method %q", method)
		}
	}

	tests := []struct {
		name     string
		method   string
		path     string
		toolName string
		body     map[string]any
		response map[string]any
	}{
		{
			name:     "set attachments",
			method:   http.MethodPatch,
			path:     "/api/v1/memos/:memo/attachments",
			toolName: "memo_set_memo_attachments",
			body:     map[string]any{"attachments": []any{}},
			response: map[string]any{},
		},
		{
			name:     "set relations",
			method:   http.MethodPatch,
			path:     "/api/v1/memos/:memo/relations",
			toolName: "memo_set_memo_relations",
			body:     map[string]any{"relations": []any{}},
			response: map[string]any{},
		},
		{
			name:     "upsert reaction",
			method:   http.MethodPost,
			path:     "/api/v1/memos/:memo/reactions",
			toolName: "memo_upsert_memo_reaction",
			body: map[string]any{
				"reaction": map[string]any{
					"contentId":    "memos/abc123",
					"reactionType": "👍",
				},
			},
			response: map[string]any{"reactionType": "👍"},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			echoServer := echo.New()
			routeHits := 0
			register(echoServer, test.method, test.path, func(c *echo.Context) error {
				routeHits++
				// The memo must be bound from the path, and the omitted "name"
				// property must not reappear in the forwarded body.
				require.Equal(t, "abc123", c.Param("memo"))
				body := map[string]any{}
				require.NoError(t, json.NewDecoder(c.Request().Body).Decode(&body))
				require.NotContains(t, body, "name")
				return c.JSON(http.StatusOK, test.response)
			})

			service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
			require.NoError(t, err)
			service.RegisterRoutes(echoServer)

			initializeMCP(t, echoServer)
			response := postMCP(t, echoServer, nil, map[string]any{
				"jsonrpc": "2.0",
				"id":      2,
				"method":  "tools/call",
				"params": map[string]any{
					"name": test.toolName,
					"arguments": map[string]any{
						"memo": "memos/abc123",
						"body": test.body,
					},
				},
			})

			result, ok := response["result"].(map[string]any)
			require.True(t, ok)
			require.NotEqual(t, true, result["isError"], result)
			require.Equal(t, 1, routeHits)
		})
	}
}

func TestMCPToolCallRejectsInvalidArguments(t *testing.T) {
	echoServer := echo.New()
	routeHits := 0
	echoServer.GET("/api/v1/memos", func(c *echo.Context) error {
		routeHits++
		return c.JSON(http.StatusOK, map[string]any{"memos": []any{}})
	})
	echoServer.GET("/api/v1/memos/:memo", func(c *echo.Context) error {
		routeHits++
		return c.JSON(http.StatusOK, map[string]any{"name": c.Param("memo")})
	})

	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	service.RegisterRoutes(echoServer)

	initializeMCP(t, echoServer)

	tests := []struct {
		name      string
		toolName  string
		arguments map[string]any
		wantError string
	}{
		{
			name:      "unknown argument",
			toolName:  "memo_list_memos",
			arguments: map[string]any{"unexpected": true},
			wantError: `unknown argument "unexpected"`,
		},
		{
			name:      "missing required argument",
			toolName:  "memo_get_memo",
			arguments: map[string]any{},
			wantError: `missing required argument "memo"`,
		},
		{
			name:      "wrong primitive type",
			toolName:  "memo_list_memos",
			arguments: map[string]any{"pageSize": "ten"},
			wantError: `argument "pageSize" must be integer`,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			result := callMCPTool(t, echoServer, nil, test.toolName, test.arguments)
			requireMCPToolError(t, result, test.wantError)
		})
	}
	require.Zero(t, routeHits)
}

// TestMCPLoopbackBehindReverseProxy verifies that a loopback-bound instance
// served under a non-loopback Host (the reverse-proxy deployment shape) is no
// longer rejected by the SDK's DNS-rebinding guard, while memos' own Origin
// allowlist still rejects disallowed origins.
func TestMCPLoopbackBehindReverseProxy(t *testing.T) {
	echoServer := echo.New()
	service, err := NewMCPService(&profile.Profile{Version: "test-version"}, echoServer)
	require.NoError(t, err)
	service.RegisterRoutes(echoServer)

	initialize, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "initialize",
		"params": map[string]any{
			"protocolVersion": "2025-06-18",
			"capabilities":    map[string]any{},
			"clientInfo":      map[string]any{"name": "memos-test", "version": "1.0.0"},
		},
	})
	require.NoError(t, err)

	// Simulate the proxied deployment: the connection terminates on a loopback
	// address, but the public Host header is a real domain.
	newRequest := func() *http.Request {
		request := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(initialize))
		request.Host = "demo.usememos.com"
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Accept", "application/json, text/event-stream")
		loopback := &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 5230}
		ctx := context.WithValue(request.Context(), http.LocalAddrContextKey, loopback)
		return request.WithContext(ctx)
	}

	t.Run("allows non-loopback host with no origin", func(t *testing.T) {
		recorder := httptest.NewRecorder()
		echoServer.ServeHTTP(recorder, newRequest())
		require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())
	})

	t.Run("still rejects a disallowed origin", func(t *testing.T) {
		request := newRequest()
		request.Header.Set("Origin", "https://evil.example.com")
		recorder := httptest.NewRecorder()
		echoServer.ServeHTTP(recorder, request)
		require.Equal(t, http.StatusForbidden, recorder.Code)
	})
}

func initializeMCP(t *testing.T, echoServer *echo.Echo) {
	t.Helper()
	response := postMCP(t, echoServer, nil, map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "initialize",
		"params": map[string]any{
			"protocolVersion": "2025-06-18",
			"capabilities":    map[string]any{},
			"clientInfo": map[string]any{
				"name":    "memos-test",
				"version": "1.0.0",
			},
		},
	})
	require.NotNil(t, response["result"])
}

func callMCPTool(t *testing.T, server *echo.Echo, headers http.Header, name string, arguments map[string]any) map[string]any {
	t.Helper()
	response := postMCP(t, server, headers, map[string]any{
		"jsonrpc": "2.0",
		"id":      2,
		"method":  "tools/call",
		"params":  map[string]any{"name": name, "arguments": arguments},
	})
	result, ok := response["result"].(map[string]any)
	require.True(t, ok, "%v", response)
	return result
}

func requireMCPToolError(t *testing.T, result map[string]any, message string) {
	t.Helper()
	require.Equal(t, true, result["isError"])
	require.NotContains(t, result, "structuredContent")
	content, ok := result["content"].([]any)
	require.True(t, ok)
	require.NotEmpty(t, content)
	block, ok := content[0].(map[string]any)
	require.True(t, ok)
	require.Contains(t, block["text"], message)
}

func postMCP(t *testing.T, echoServer *echo.Echo, headers http.Header, payload map[string]any) map[string]any {
	t.Helper()
	data, err := json.Marshal(payload)
	require.NoError(t, err)

	request := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(data))
	for key, values := range headers {
		for _, value := range values {
			request.Header.Add(key, value)
		}
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json, text/event-stream")

	recorder := httptest.NewRecorder()
	echoServer.ServeHTTP(recorder, request)
	require.Equal(t, http.StatusOK, recorder.Code, recorder.Body.String())

	var response map[string]any
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &response))
	return response
}
