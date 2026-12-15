package amap

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/stretchr/testify/require"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/usememos/memos/internal/profile"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/server/auth"
	"github.com/usememos/memos/server/router/frontend"
	"github.com/usememos/memos/store"
	teststore "github.com/usememos/memos/store/test"
)

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(req *http.Request) (*http.Response, error) {
	return f(req)
}

func sessionToken(t *testing.T, db *store.Store, secret string, role store.Role) string {
	t.Helper()
	ctx := t.Context()
	user, err := db.CreateUser(ctx, &store.User{Username: "test-" + strings.ToLower(string(role)), Role: role})
	require.NoError(t, err)
	require.NoError(t, db.AddUserRefreshToken(ctx, user.ID, &storepb.RefreshTokensUserSetting_RefreshToken{
		TokenId: "session", ExpiresAt: timestamppb.New(time.Now().Add(time.Hour)), CreatedAt: timestamppb.Now(),
	}))
	token, _, err := auth.GenerateRefreshToken(user.ID, "session", []byte(secret))
	require.NoError(t, err)
	return token
}

func TestAMapProxy(t *testing.T) {
	ctx := t.Context()
	db := teststore.NewTestingStore(ctx, t)
	defer db.Close()
	const secret = "test-signing-secret"
	const code = "test-security-code"
	const search = "/_AMapService/v3/place/text?key=browser-key"
	token := sessionToken(t, db, secret, store.RoleUser)
	save := func(enabled bool) {
		t.Helper()
		_, err := db.UpsertInstanceSetting(ctx, &storepb.InstanceSetting{
			Key: storepb.InstanceSettingKey_MAP,
			Value: &storepb.InstanceSetting_MapSetting{MapSetting: &storepb.InstanceMapSetting{
				AmapJsKey: "browser-key", AmapSecurityCode: code, AmapEnabled: enabled,
			}},
		})
		require.NoError(t, err)
	}

	e := echo.New()
	frontend.NewFrontendService(&profile.Profile{}, db).Serve(ctx, e)
	var requests []*http.Request
	status, body := http.StatusOK, `{"status":"1"}`
	registerRoutesWithTransport(e, db, secret, transportFunc(func(r *http.Request) (*http.Response, error) {
		requests = append(requests, r)
		return &http.Response{
			StatusCode: status,
			Header:     http.Header{"Location": {"https://invalid.example/?jscode=" + code}, "Set-Cookie": {"private=" + code}},
			Body:       io.NopCloser(strings.NewReader(body)),
		}, nil
	}))
	get := func(path string, loggedIn bool, site string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if loggedIn {
			req.AddCookie(&http.Cookie{Name: auth.RefreshTokenCookieName, Value: token})
		}
		req.Header.Set("Sec-Fetch-Site", site)
		req.Header.Set("Referer", "https://site.example/memos/private-id?foo=bar")
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, want, rec.Code, path)
		require.NotContains(t, rec.Body.String(), code)
		require.Empty(t, rec.Header().Get("Set-Cookie"))
		require.Empty(t, rec.Header().Get("Location"))
		return rec
	}

	save(false)
	get(search, true, "same-origin", http.StatusServiceUnavailable)
	save(true)
	get(search, false, "same-origin", http.StatusUnauthorized)
	get(search, true, "cross-site", http.StatusForbidden)
	get("/_AMapService/v3/batch?key=browser-key", true, "", http.StatusNotFound)
	get("/_AMapService/v3/place/../batch?key=browser-key", true, "", http.StatusNotFound)
	get("/_AMapService/v3/place/text?key=wrong", true, "", http.StatusBadRequest)
	get(search+"&callback=invalid()", true, "", http.StatusBadRequest)
	require.Empty(t, requests)

	rec := get(search+"&key=other&JSCODE=extra&jscode=extra&keywords=lake&callback=jsonp_123_456_", true, "same-origin", http.StatusOK)
	require.Equal(t, `jsonp_123_456_({"status":"1"});`, rec.Body.String())
	require.Contains(t, rec.Header().Get("Content-Type"), "application/javascript")
	require.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
	require.Len(t, requests, 1)
	upstream := requests[0]
	require.Equal(t, "https", upstream.URL.Scheme)
	require.Equal(t, "restapi.amap.com", upstream.URL.Host)
	require.Equal(t, "/v3/place/text", upstream.URL.Path)
	require.Equal(t, "jscode="+code+"&key=browser-key&keywords=lake&output=json", upstream.URL.RawQuery)
	require.Empty(t, upstream.Header.Get("Cookie"))
	require.Empty(t, upstream.Header.Get("Authorization"))
	require.Equal(t, "https://site.example/", upstream.Referer())

	for _, path := range []string{"/v3/log/init", "/v3/place/around", "/v3/geocode/regeo", "/v5/place/text", "/v5/place/around"} {
		rec = get(prefix+path+"?key=browser-key", true, "", http.StatusOK)
		require.JSONEq(t, body, rec.Body.String())
		require.Contains(t, rec.Header().Get("Content-Type"), "application/json")
	}
	count := len(requests)
	status = http.StatusFound
	get(search, true, "", http.StatusBadGateway)
	require.Len(t, requests, count+1)
	status = http.StatusTooManyRequests
	get(search, true, "", http.StatusTooManyRequests)
	status = http.StatusOK
	body = `{"reflected":"` + code + `"}`
	get(search, true, "", http.StatusBadGateway)
	body = "not JSON"
	get(search, true, "", http.StatusBadGateway)
	save(false)
	get(search, true, "", http.StatusServiceUnavailable)
}

func TestDraftConnection(t *testing.T) {
	ctx := t.Context()
	db := teststore.NewTestingStore(ctx, t)
	defer db.Close()
	const secret = "test-signing-secret"
	admin := sessionToken(t, db, secret, store.RoleAdmin)
	member := sessionToken(t, db, secret, store.RoleUser)
	const draft = `{"key":" draft-key ","securityCode":" draft-code "}`
	const codeOnly = `{"securityCode":"draft-code"}`
	const success = `{"status":"1","regeocode":{"formatted_address":"Hangzhou"}}`
	e := echo.New()
	frontend.NewFrontendService(&profile.Profile{}, db).Serve(ctx, e)
	var requests []*http.Request
	status, body := http.StatusOK, success
	registerRoutesWithTransport(e, db, secret, transportFunc(func(r *http.Request) (*http.Response, error) {
		requests = append(requests, r)
		return &http.Response{
			StatusCode: status,
			Header:     http.Header{"Location": {"https://invalid.example/?jscode=draft-code"}},
			Body:       io.NopCloser(strings.NewReader(body)),
		}, nil
	}))
	post := func(token, payload string, want int, headers ...string) {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, prefix+"/test", strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Referer", "https://site.example/setting?private")
		if token != "" {
			req.AddCookie(&http.Cookie{Name: auth.RefreshTokenCookieName, Value: token})
		}
		for i := 0; i < len(headers); i += 2 {
			req.Header.Set(headers[i], headers[i+1])
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		require.Equal(t, want, rec.Code)
		require.Empty(t, rec.Body.String())
		require.Empty(t, rec.Header().Get("Location"))
		require.Contains(t, rec.Header().Get("Cache-Control"), "no-store")
	}
	post("", draft, http.StatusUnauthorized)
	post(member, draft, http.StatusForbidden)
	post(admin, draft, http.StatusForbidden, "Sec-Fetch-Site", "same-site")
	post(admin, draft, http.StatusForbidden, "Origin", "https://other.example")
	post(admin, draft, http.StatusUnsupportedMediaType, "Content-Type", "text/plain")
	post(admin, codeOnly, http.StatusBadRequest)
	for _, invalid := range []string{"", "{}", draft + "{}", draft + strings.Repeat(" ", 4096),
		`{"key":"a b","securityCode":"test"}`, `{"key":"a","securityCode":" "}`, `{"securityCode":"a","key":"b","location":"1,2"}`} {
		post(admin, invalid, http.StatusBadRequest)
	}
	require.Empty(t, requests)

	post(admin, draft, http.StatusNoContent, "Sec-Fetch-Site", "same-origin")
	require.Len(t, requests, 1)
	upstream := requests[0]
	require.Equal(t, "https://restapi.amap.com/v3/geocode/regeo", upstream.URL.Scheme+"://"+upstream.Host+upstream.URL.Path)
	require.Equal(t, "https://site.example/", upstream.Referer())
	require.Empty(t, upstream.Header.Get("Cookie"))
	require.Empty(t, upstream.Header.Get("Authorization"))
	q := upstream.URL.Query()
	require.Equal(t, "draft-key", q.Get("key"))
	require.Equal(t, "draft-code", q.Get("jscode"))
	require.Equal(t, "JS", q.Get("platform"))
	require.Equal(t, "rsv3", q.Get("s"))
	require.Equal(t, "https://site.example/", q.Get("appname"))
	require.Equal(t, "120.153990,30.257960", q.Get("location"))
	cfg, err := db.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.Empty(t, cfg.AmapJsKey)
	require.Empty(t, cfg.AmapSecurityCode)

	_, err = db.UpsertInstanceSetting(ctx, &storepb.InstanceSetting{
		Key: storepb.InstanceSettingKey_MAP,
		Value: &storepb.InstanceSetting_MapSetting{MapSetting: &storepb.InstanceMapSetting{
			AmapJsKey: "saved-key", AmapSecurityCode: "saved-code",
		}},
	})
	require.NoError(t, err)
	post(admin, `{"key":"other"}`, http.StatusBadRequest)
	post(admin, codeOnly, http.StatusNoContent)
	require.Len(t, requests, 2)
	require.Equal(t, "saved-key", requests[1].URL.Query().Get("key"))
	require.Equal(t, "draft-code", requests[1].URL.Query().Get("jscode"))
	status = http.StatusFound
	post(admin, draft, http.StatusBadGateway)
	require.Len(t, requests, 3)
	status = http.StatusTooManyRequests
	post(admin, draft, http.StatusTooManyRequests)
	status = http.StatusOK
	for _, body = range []string{"invalid", `{"status":"0","info":"draft-code","regeocode":{"formatted_address":"unexpected"}}`, `{"status":"1"}`} {
		post(admin, draft, http.StatusBadGateway)
	}
	cfg, err = db.GetInstanceMapSetting(ctx)
	require.NoError(t, err)
	require.False(t, cfg.AmapEnabled)
	require.Equal(t, "saved-key", cfg.AmapJsKey)
	require.Equal(t, "saved-code", cfg.AmapSecurityCode)
}
