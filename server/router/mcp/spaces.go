package mcp

import (
	"cmp"
	"context"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"

	sdkmcp "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/pkg/errors"
)

func (a *apiAdapter) personalSpaces(ctx context.Context, authorization string) (map[string]string, error) {
	var identity struct {
		User struct {
			Name string `json:"name"`
		} `json:"user"`
	}
	if err := a.do(newAPIRequest(ctx, http.MethodGet, "/api/v1/auth/me", nil, authorization), &identity); err != nil {
		return nil, err
	}
	user, ok := strings.CutPrefix(identity.User.Name, "users/")
	if !ok || user == "" || strings.Contains(user, "/") || user == "." || user == ".." {
		return nil, errors.New("401 Unauthorized: authentication required")
	}

	var setting struct {
		GeneralSetting struct {
			Spaces map[string]string `json:"spaces"`
		} `json:"generalSetting"`
	}
	path := "/api/v1/users/" + url.PathEscape(user) + "/settings/GENERAL"
	if err := a.do(newAPIRequest(ctx, http.MethodGet, path, nil, authorization), &setting); err != nil {
		return nil, err
	}
	return setting.GeneralSetting.Spaces, nil
}

func (a *apiAdapter) registerSpaceList(server *sdkmcp.Server) {
	const title = "Space List Spaces"
	input := jsonSchema{"type": "object", "properties": map[string]any{}, "additionalProperties": false}
	item := jsonSchema{
		"type": "object",
		"properties": map[string]any{
			"id":        jsonSchema{"type": "string", "description": "Immutable personal space ID. The default space has an empty ID."},
			"name":      jsonSchema{"type": "string", "description": "Configured display name, or Default if the default space has not been named."},
			"isDefault": jsonSchema{"type": "boolean", "description": "True only for the default space."},
		},
		"required":             []string{"id", "name", "isDefault"},
		"additionalProperties": false,
	}
	output := jsonSchema{
		"type":                 "object",
		"properties":           map[string]any{"spaces": jsonSchema{"type": "array", "items": item}},
		"required":             []string{"spaces"},
		"additionalProperties": false,
	}
	server.AddTool(&sdkmcp.Tool{
		Name:         "space_list_spaces",
		Title:        title,
		Description:  `List the authenticated user's personal spaces, including the default space (id: ""). Use an ID as the space parameter on memo and attachment tools.`,
		Annotations:  annotationsForMethod(http.MethodGet, title),
		InputSchema:  input,
		OutputSchema: output,
	}, newMCPToolHandler(input, a.listSpaces))
}

func (a *apiAdapter) listSpaces(ctx context.Context, _ map[string]any, authorization string) (*sdkmcp.CallToolResult, error) {
	custom, err := a.personalSpaces(ctx, authorization)
	if err != nil {
		return newToolErrorResult(err.Error()), nil
	}
	spaces := make([]any, 0, len(custom)+1)
	spaces = append(spaces, map[string]any{"id": "", "name": cmp.Or(custom[""], "Default"), "isDefault": true})
	for _, id := range slices.Sorted(maps.Keys(custom)) {
		if id == "" {
			continue
		}
		spaces = append(spaces, map[string]any{"id": id, "name": custom[id], "isDefault": false})
	}
	return newStructuredToolResult(map[string]any{"spaces": spaces})
}
