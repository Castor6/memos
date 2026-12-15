// Package amap proxies the small subset of the AMap JS API used by Memos.
package amap

import (
	"bytes"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"

	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/store"
)

const prefix = "/_AMapService"

var jsonpCallback = regexp.MustCompile(`^jsonp_[a-zA-Z0-9_]{1,100}$`)

// RegisterRoutes registers the same-origin endpoint expected by the JS SDK.
func RegisterRoutes(e *echo.Echo, db *store.Store, secret string) {
	registerRoutesWithTransport(e, db, secret, http.DefaultTransport)
}

func registerRoutesWithTransport(e *echo.Echo, db *store.Store, secret string, transport http.RoundTripper) {
	authenticator := auth.NewAuthenticator(db, secret)
	client := &http.Client{
		Transport:     transport,
		Timeout:       9 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	crossOrigin := http.NewCrossOriginProtection()
	e.POST(prefix+"/test", func(c *echo.Context) error {
		r := c.Request()
		c.Response().Header().Set("Cache-Control", "private, no-store")
		if crossOrigin.Check(r) != nil {
			return c.NoContent(http.StatusForbidden)
		}
		user, err := authenticator.AuthenticateToUser(r.Context(), r.Header.Get("Authorization"), r.Header.Get("Cookie"))
		if err != nil || user == nil {
			return c.NoContent(http.StatusUnauthorized)
		}
		if user.Role != store.RoleAdmin {
			return c.NoContent(http.StatusForbidden)
		}
		return testConnection(c, db, client)
	})
	e.GET(prefix+"/*", func(c *echo.Context) error {
		r := c.Request()
		c.Response().Header().Set("Cache-Control", "private, no-store")
		c.Response().Header().Set("X-Content-Type-Options", "nosniff")
		path := strings.TrimPrefix(r.URL.Path, prefix)
		switch path {
		case "/v3/log/init", "/v3/place/text", "/v3/place/around", "/v3/geocode/regeo", "/v5/place/text", "/v5/place/around":
		default:
			return c.NoContent(http.StatusNotFound)
		}
		if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" {
			return c.NoContent(http.StatusForbidden)
		}
		ctx := r.Context()
		user, err := authenticator.AuthenticateToUser(ctx, r.Header.Get("Authorization"), r.Header.Get("Cookie"))
		if err != nil || user == nil {
			return c.NoContent(http.StatusUnauthorized)
		}
		cfg, err := db.GetInstanceMapSetting(ctx)
		if err != nil || !cfg.GetAmapEnabled() || cfg.AmapJsKey == "" || cfg.AmapSecurityCode == "" {
			return c.NoContent(http.StatusServiceUnavailable)
		}
		query, err := url.ParseQuery(r.URL.RawQuery)
		if err != nil || query.Get("key") != cfg.AmapJsKey {
			return c.NoContent(http.StatusBadRequest)
		}
		callback := query.Get("callback")
		if callback != "" && !jsonpCallback.MatchString(callback) {
			return c.NoContent(http.StatusBadRequest)
		}
		// Ask for JSON and construct the SDK's JSONP wrapper locally. Never
		// serve arbitrary upstream scripts or proxy cookies and credentials.
		for key := range query {
			switch strings.ToLower(key) {
			case "key", "jscode", "callback", "output":
				delete(query, key)
			default:
				continue
			}
		}
		query.Set("key", cfg.AmapJsKey)
		query.Set("jscode", cfg.AmapSecurityCode)
		query.Set("output", "json")
		body, status := fetchJSON(client, r, path, query, siteRoot(r))
		if status != http.StatusOK {
			return c.NoContent(status)
		}
		if bytes.Contains(body, []byte(cfg.AmapSecurityCode)) {
			return c.NoContent(http.StatusBadGateway)
		}
		if callback != "" {
			return c.Blob(http.StatusOK, "application/javascript; charset=utf-8", []byte(callback+"("+string(body)+");"))
		}
		return c.Blob(http.StatusOK, "application/json; charset=utf-8", body)
	})
}

// Preserve domain restrictions without exposing private paths to AMap.
func siteRoot(r *http.Request) string {
	if ref, err := url.Parse(r.Referer()); err == nil && (ref.Scheme == "http" || ref.Scheme == "https") && ref.Host != "" {
		return ref.Scheme + "://" + ref.Host + "/"
	}
	return ""
}

func fetchJSON(client *http.Client, r *http.Request, path string, query url.Values, site string) ([]byte, int) {
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://restapi.amap.com"+path+"?"+query.Encode(), nil)
	if err != nil {
		return nil, http.StatusBadGateway
	}
	if site != "" {
		req.Header.Set("Referer", site)
	}
	resp, err := client.Do(req)
	if err != nil {
		// Transport errors may include the URL containing the security code.
		return nil, http.StatusBadGateway
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusTooManyRequests {
		return nil, resp.StatusCode
	}
	if resp.StatusCode != http.StatusOK {
		return nil, http.StatusBadGateway
	}
	const maxBody = 2 << 20
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil || len(body) > maxBody || !json.Valid(body) {
		return nil, http.StatusBadGateway
	}

	return body, http.StatusOK
}

// Test only the supplied draft. Never install it as the live SDK configuration.
func testConnection(c *echo.Context, db *store.Store, client *http.Client) error {
	r := c.Request()
	if mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mediaType != "application/json" {
		return c.NoContent(http.StatusUnsupportedMediaType)
	}
	var draft struct {
		Key  string `json:"key"`
		Code string `json:"securityCode"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(c.Response(), r.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&draft) != nil || decoder.Decode(new(any)) != io.EOF {
		return c.NoContent(http.StatusBadRequest)
	}
	draft.Key = strings.TrimSpace(draft.Key)
	draft.Code = strings.TrimSpace(draft.Code)
	if draft.Code == "" {
		return c.NoContent(http.StatusBadRequest)
	}
	if draft.Key == "" {
		cfg, err := db.GetInstanceMapSetting(r.Context())
		if err != nil {
			return c.NoContent(http.StatusServiceUnavailable)
		}
		draft.Key = cfg.GetAmapJsKey()
	}
	for _, value := range []string{draft.Key, draft.Code} {
		if value == "" || len(value) > 512 || strings.IndexFunc(value, func(r rune) bool { return r < '!' || r > '~' }) != -1 {
			return c.NoContent(http.StatusBadRequest)
		}
	}
	// Match the JS API geocoder's routing and use Hangzhou's Broken Bridge in GCJ-02.
	site := siteRoot(r)
	query := url.Values{
		"location": {"120.153990,30.257960"}, "extensions": {"base"}, "output": {"json"},
		"platform": {"JS"}, "s": {"rsv3"}, "logversion": {"2.0"}, "csid": {uuid.NewString()},
		"key": {draft.Key}, "jscode": {draft.Code},
	}
	if site != "" {
		query.Set("appname", site)
	}
	body, status := fetchJSON(client, r, "/v3/geocode/regeo", query, site)
	if status != http.StatusOK {
		return c.NoContent(status)
	}
	var result struct {
		Status    string `json:"status"`
		Regeocode struct {
			Address string `json:"formatted_address"`
		} `json:"regeocode"`
	}
	if json.Unmarshal(body, &result) != nil || result.Status != "1" || strings.TrimSpace(result.Regeocode.Address) == "" {
		return c.NoContent(http.StatusBadGateway)
	}
	return c.NoContent(http.StatusNoContent)
}
