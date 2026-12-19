package control

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/config"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/pquerna/otp/totp"
)

const setupKey = "test-only-setup-key-0001"
const testPass = "initial-secret-2026!"
const ownerEmail = "owner@example.org"

type testApp struct {
	*App
	h      http.Handler
	cookie *http.Cookie
	bearer string
}

func fixture(t *testing.T, init bool) *testApp {
	t.Helper()
	app, err := New(config.Config{Dir: t.TempDir(), SetupToken: setupKey, Origins: []string{"https://localhost"}, Proxies: []netip.Prefix{netip.MustParsePrefix("127.0.0.1/32")}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { app.Close() })
	api := &testApp{App: app, h: app.Handler()}
	if init {
		api.owner(t)
	}
	return api
}
func setupData() M {
	return M{"email": ownerEmail, "name": "初始用户", "password": testPass, "setupToken": setupKey, "siteTitle": "测试站"}
}
func (a *testApp) request(method, path string, data any) *httptest.ResponseRecorder {
	raw, err := json.Marshal(data)
	if err != nil {
		panic(err)
	}
	r := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	if a.cookie != nil {
		r.AddCookie(a.cookie)
	}
	if a.bearer != "" {
		r.Header.Set("Authorization", "Bearer "+a.bearer)
	}
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	return w
}
func (a *testApp) call(t *testing.T, method, path string, data any, status int) M {
	t.Helper()
	w := a.request(method, path, data)
	if w.Code != status {
		t.Fatalf("%s %s 返回 %d，期望 %d: %s", method, path, w.Code, status, w.Body)
	}
	var result M
	if w.Body.Len() > 0 && w.Body.Bytes()[0] == '{' {
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
	}
	return result
}
func (a *testApp) owner(t *testing.T) {
	t.Helper()
	w := a.request("POST", "/setup/init", setupData())
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body)
	}
	a.cookie = w.Result().Cookies()[0]
	if !a.cookie.HttpOnly || a.cookie.SameSite != http.SameSiteStrictMode {
		t.Fatal("Cookie 保护缺失")
	}
}
func (a *testApp) hostID(t *testing.T, name string) string {
	t.Helper()
	res := a.call(t, "POST", "/servers", M{"name": name, "ip": "node.example.org", "mode": "agent"}, 200)
	return res["server"].(map[string]any)["id"].(string)
}
func TestSetupAtomicAndLocked(t *testing.T) {
	api := fixture(t, false)
	w := api.request("GET", "/setup/status", nil)
	if strings.TrimSpace(w.Body.String()) != `{"initialized":false}` {
		t.Fatal(w.Body)
	}
	invalid := setupData()
	invalid["setupToken"] = "bad"
	api.call(t, "POST", "/setup/init", invalid, 403)
	var wg sync.WaitGroup
	codes := make(chan int, 3)
	for range 3 {
		wg.Go(func() { codes <- api.request("POST", "/setup/init", setupData()).Code })
	}
	wg.Wait()
	close(codes)
	success := 0
	for code := range codes {
		if code == 200 {
			success++
		} else if code != 409 {
			t.Fatal(code)
		}
	}
	if success != 1 {
		t.Fatalf("产生了 %d 个初始化会话", success)
	}
	for _, table := range []string{"users", "workgroups", "audit_logs", "sessions"} {
		var n int
		if e := api.db.QueryRow("SELECT count(*) FROM " + table).Scan(&n); e != nil || n != 1 {
			t.Fatal(table, n, e)
		}
	}
	api.call(t, "POST", "/setup/init", nil, 409)
	if _, err := store.Meta(api.db, "setup_token_hash"); err == nil {
		t.Fatal("初始化令牌未销毁")
	}
}
func TestEnvironmentInitAndRestart(t *testing.T) {
	cfg := config.Config{Dir: filepath.Join(t.TempDir(), "db"), AdminEmail: ownerEmail, AdminPassword: testPass}
	app, e := New(cfg)
	if e != nil {
		t.Fatal(e)
	}
	app.Close()
	cfg.AdminPassword = "other-password-2027"
	app, e = New(cfg)
	if e != nil {
		t.Fatal(e)
	}
	defer app.Close()
	api := &testApp{App: app, h: app.Handler()}
	api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 200)
	api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": cfg.AdminPassword}, 401)
	cfg.MasterKey = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
	if wrong, e := New(cfg); e == nil {
		wrong.Close()
		t.Fatal("错误主密钥被接受")
	}
}
func TestMemberScopeNotesAndAudit(t *testing.T) {
	api := fixture(t, true)
	one := api.hostID(t, "visible")
	two := api.hostID(t, "hidden")
	secret := "only-private-note-content"
	create := func(id string) M {
		return api.call(t, "POST", "/notes", M{"serverId": id, "title": "test", "content": secret, "category": "密码", "pinned": true}, 200)
	}
	n := create(one)
	create(two)
	var encrypted []byte
	if err := api.db.QueryRow(`SELECT content_enc FROM notes WHERE id=?`, n["id"]).Scan(&encrypted); err != nil || bytes.Contains(encrypted, []byte(secret)) {
		t.Fatal("正文存储异常", err)
	}
	member := api.call(t, "POST", "/members", M{"email": "member@example.org", "name": "观察员", "password": testPass, "permissions": []string{"server:read", "notes:read"}, "serverIds": []string{}, "includeFutureHosts": false}, 200)
	path := "/members/" + member["id"].(string)
	other := &testApp{App: api.App, h: api.h}
	login := other.request("POST", "/auth/login", M{"email": "member@example.org", "password": testPass})
	if login.Code != 200 {
		t.Fatal(login.Body)
	}
	other.cookie = login.Result().Cookies()[0]
	if w := other.request("GET", "/servers", nil); strings.TrimSpace(w.Body.String()) != "[]" {
		t.Fatal("T08 空选泄漏", w.Body)
	}
	other.call(t, "GET", "/notes?serverId="+one, nil, 403)
	api.call(t, "PATCH", path, M{"serverIds": []string{one}}, 200)
	updated := api.call(t, "PATCH", path, M{"role": "Member"}, 200)
	if len(updated["permissions"].([]any)) != 2 || updated["hostCount"].(float64) != 1 {
		t.Fatal("T09 权限被覆盖", updated)
	}
	checkCount := func(want int) {
		t.Helper()
		var servers []server
		if err := json.Unmarshal(other.request("GET", "/servers", nil).Body.Bytes(), &servers); err != nil || len(servers) != 1 || servers[0].NoteCount == nil || *servers[0].NoteCount != want {
			t.Fatalf("主机备忘数量应为 %d", want)
		}
	}
	checkCount(1)
	other.call(t, "POST", "/notes", n, 403)
	other.call(t, "GET", "/members", nil, 403)
	other.call(t, "GET", "/notes?serverId="+two, nil, 403)
	result := other.call(t, "GET", "/search?q=private-note", nil, 200)
	if len(result["notes"].([]any)) != 1 {
		t.Fatal("跨主机检索未隔离", result)
	}
	snap := other.call(t, "GET", "/notes/snapshot?since=0", nil, 200)
	if len(snap["items"].([]any)) != 1 {
		t.Fatal(snap)
	}
	key := "/notes/" + n["id"].(string)
	n["content"] = "new value"
	api.call(t, "PUT", key, n, 200)
	api.call(t, "PUT", key, n, 409)
	api.call(t, "DELETE", key+"?version=1", nil, 409)
	api.call(t, "DELETE", key+"?version=2", nil, 200)
	checkCount(0)
	delta := other.call(t, "GET", fmt.Sprintf("/notes/snapshot?since=%.0f", snap["cursor"]), nil, 200)
	items := delta["items"].([]any)
	if len(items) != 1 {
		t.Fatal(delta)
	}
	tombstone := items[0].(map[string]any)
	if tombstone["deletedAt"] == nil || tombstone["content"] != "" || tombstone["version"] != float64(3) {
		t.Fatal(tombstone)
	}
	api.call(t, "PATCH", path, M{"status": "paused"}, 200)
	other.call(t, "GET", "/me", nil, 401)
	api.call(t, "PATCH", path, M{"status": "active"}, 200)
	other.call(t, "GET", "/me", nil, 401)
	all := api.request("GET", "/audit", nil).Body.String()
	if strings.Contains(all, secret) || !strings.Contains(all, "note.delete") {
		t.Fatal(all)
	}
	api.call(t, "DELETE", path, nil, 200)
}
func TestTokenScopeAndRevocation(t *testing.T) {
	api := fixture(t, true)
	one := api.hostID(t, "a")
	api.hostID(t, "b")
	form := M{"name": "只读", "owner": "ops", "purpose": "inventory", "expiresAt": time.Now().Add(time.Hour), "serverIds": []string{}, "scopes": []string{"server:read"}}
	api.call(t, "POST", "/tokens", form, 400)
	form["serverIds"] = []string{one}
	form["scopes"] = []string{}
	api.call(t, "POST", "/tokens", form, 400)
	form["scopes"] = []string{"team:admin"}
	api.call(t, "POST", "/tokens", form, 400)
	form["scopes"] = []string{"server:read"}
	issued := api.call(t, "POST", "/tokens", form, 200)
	path := "/tokens/" + issued["token"].(map[string]any)["id"].(string)
	token := &testApp{App: api.App, h: api.h, bearer: issued["secret"].(string)}
	w := token.request("GET", "/servers", nil)
	var list []server
	if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil || len(list) != 1 || list[0].ID != one {
		t.Fatal(w.Body)
	}
	if list[0].NoteCount != nil {
		t.Fatal("无备忘权限时不应返回备忘数量")
	}
	token.call(t, "GET", "/me", nil, 403)
	token.call(t, "GET", "/notes", nil, 403)
	token.call(t, "GET", "/tokens", nil, 403)
	listed := api.call(t, "GET", "/tokens", nil, 200)["items"].([]any)[0].(map[string]any)
	if listed["lastUsedAt"] == nil || listed["useCount"].(float64) < 1 {
		t.Fatal("令牌使用记录缺失")
	}
	if strings.Contains(api.request("GET", "/tokens", nil).Body.String(), token.bearer) {
		t.Fatal("令牌再次显示")
	}
	api.call(t, "PATCH", path, M{"status": "paused"}, 200)
	token.call(t, "GET", "/servers", nil, 401)
	api.call(t, "PATCH", path, M{"status": "active"}, 200)
	token.call(t, "GET", "/servers", nil, 200)
	api.call(t, "DELETE", path, nil, 200)
	token.call(t, "GET", "/servers", nil, 401)
	api.call(t, "PATCH", path, M{"status": "active"}, 409)
	var hash string
	if err := api.db.QueryRow("SELECT digest FROM api_tokens").Scan(&hash); err != nil || hash != security.Digest(token.bearer) {
		t.Fatal(err)
	}
}
func TestCORSProxyAndLimit(t *testing.T) {
	a := fixture(t, false)
	r := httptest.NewRequest("GET", "https://panel.example.org/api/v1/setup/status", nil)
	r.Header.Set("X-Forwarded-For", "192.0.2.10, 198.51.100.2")
	if a.clientIP(r) != "192.0.2.1" {
		t.Fatal("信任了直连请求的转发头")
	}
	r.RemoteAddr = "127.0.0.1:9090"
	if a.clientIP(r) != "198.51.100.2" {
		t.Fatal(a.clientIP(r))
	}
	r.Header.Set("Origin", "https://untrusted.example.org")
	w := httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	if w.Code != 403 || w.Header().Get("Content-Security-Policy") == "" {
		t.Fatal(w.Code, w.Header())
	}
	r.Header.Set("Origin", "https://localhost")
	r.Method = "OPTIONS"
	w = httptest.NewRecorder()
	a.h.ServeHTTP(w, r)
	if w.Code != 204 || w.Header().Get("Access-Control-Allow-Origin") != "https://localhost" {
		t.Fatal(w.Code, w.Header())
	}
	for range 15 {
		a.call(t, "POST", "/setup/init", M{}, 403)
	}
	a.call(t, "POST", "/setup/init", M{}, 429)
}
func TestMobileSessionRotationAndRecovery(t *testing.T) {
	api := fixture(t, true)
	seed := api.call(t, "POST", "/auth/totp/setup", M{"password": testPass}, 200)
	code := currentCode(t, seed["secret"].(string))
	result := api.call(t, "POST", "/auth/totp/enable", M{"code": code}, 200)
	codes := result["backupCodes"].([]any)
	f := M{"email": ownerEmail, "password": testPass, "client": "android"}
	if api.call(t, "POST", "/auth/login", f, 401)["code"] != "totp_required" {
		t.Fatal("两步验证未生效")
	}
	f["code"] = code
	api.call(t, "POST", "/auth/login", f, 401)
	f["code"] = codes[0]
	login := api.call(t, "POST", "/auth/login", f, 200)
	api.call(t, "POST", "/auth/login", f, 401)
	app := &testApp{App: api.App, h: api.h, bearer: login["accessToken"].(string)}
	app.call(t, "GET", "/me", nil, 200)
	refresh := M{"refreshToken": login["refreshToken"]}
	active, err := api.identity(security.Digest(app.bearer), false)
	if err != nil {
		t.Fatal(err)
	}
	next := app.call(t, "POST", "/auth/refresh", refresh, 200)
	if _, err = api.revalidate(active); err != nil {
		t.Fatal("正常轮换不应打断终端", err)
	}
	app.call(t, "POST", "/auth/refresh", refresh, 401)
	app.call(t, "GET", "/me", nil, 401)
	app.bearer = next["accessToken"].(string)
	app.call(t, "GET", "/me", nil, 200)
	w := api.request("GET", "/sessions", nil)
	raw, _ := io.ReadAll(w.Result().Body)
	var devices []struct {
		ID      string
		Current bool
	}
	if e := json.Unmarshal(raw, &devices); e != nil || len(devices) != 2 {
		t.Fatalf("%s: %v", raw, e)
	}
	for _, d := range devices {
		if !d.Current {
			api.call(t, "DELETE", "/sessions/"+d.ID, nil, 200)
		}
	}
	app.call(t, "GET", "/me", nil, 401)
	if _, err = api.revalidate(active); err == nil {
		t.Fatal("撤销后连接仍有效")
	}
	api.call(t, "POST", "/auth/totp/disable", M{"password": testPass, "code": "invalid"}, 400)
	api.call(t, "POST", "/auth/totp/disable", M{"password": testPass, "code": codes[1]}, 200)
}
func currentCode(t *testing.T, secret string) string {
	t.Helper()
	value, err := totp.GenerateCode(secret, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return value
}
