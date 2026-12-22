package control

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"
)

func TestTeamSharing(t *testing.T) {
	owner := fixture(t, true)
	host := owner.hostID(t, "shared")
	owner.call(t, "POST", "/notes", M{"serverId": host, "title": "shared", "content": "shared", "category": "配置"}, 200)
	const path = "/team/sharing"
	if owner.call(t, "GET", "/members", nil, 200)["sharing"] != true {
		t.Fatal("默认共享状态错误")
	}
	for _, data := range []M{{}, {"sharing": nil}, {"sharing": "false"}} {
		owner.call(t, "PATCH", path, data, 400)
	}
	member := func(email string, future bool) *testApp {
		t.Helper()
		owner.call(t, "POST", "/members", M{"email": email, "name": "管理员", "password": testPass, "role": "Admin", "serverIds": []string{host}, "includeFutureHosts": future, "permissions": []string{"team:admin", "token:manage", "server:all", "docker:read", "notes:read", "bash:exec", "audit:read"}}, 200)
		client := &testApp{App: owner.App, h: owner.h}
		login := client.request("POST", "/auth/login", M{"email": email, "password": testPass})
		if login.Code != 200 {
			t.Fatal(login.Body)
		}
		client.cookie = login.Result().Cookies()[0]
		return client
	}
	admin := member("admin@example.org", true)
	limited := member("limited@example.org", false)
	issue := func(client *testApp) *testApp {
		t.Helper()
		response := client.call(t, "POST", "/tokens", M{"name": "巡检", "owner": "测试", "purpose": "测试", "serverIds": []string{host}, "scopes": []string{"server:read", "docker:read", "notes:read"}, "expiresAt": time.Now().Add(time.Hour)}, 200)
		return &testApp{App: owner.App, h: owner.h, bearer: response["secret"].(string)}
	}
	token, ownerToken := issue(admin), issue(owner)
	for _, client := range []*testApp{admin, limited, token, ownerToken} {
		client.call(t, "PATCH", path, M{"sharing": false}, 403)
	}
	check := func(client *testApp, count int) {
		t.Helper()
		for _, endpoint := range []string{"/servers", "/servers/directory"} {
			w := client.request("GET", endpoint, nil)
			var hosts []server
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &hosts) != nil || len(hosts) != count || (count == 1 && hosts[0].ID != host) {
				t.Fatalf("%s 预期 %d 台: %s", endpoint, count, w.Body)
			}
		}
	}
	check(admin, 1)
	check(limited, 1)
	check(token, 1)
	socket := func(client *testApp) principal {
		t.Helper()
		ticket := client.call(t, "POST", "/ws-ticket", nil, 200)["ticket"].(string)
		p, err := owner.socketIdentity(httptest.NewRequest("GET", "/ws/events?ticket="+ticket, nil))
		if err != nil || !p.host(host) {
			t.Fatal(err)
		}
		return p
	}
	p, op := socket(admin), socket(owner)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go owner.watchAccess(ctx, cancel, p, host, "bash:exec")
	if owner.call(t, "PATCH", path, M{"sharing": false}, 200)["sharing"] != false {
		t.Fatal("暂停失败")
	}
	select {
	case <-ctx.Done():
	case <-time.After(time.Second):
		t.Fatal("未及时中断在用终端")
	}
	select {
	case <-op.sharingPaused:
		t.Fatal("误中断 Owner 终端")
	default:
	}
	if fresh, err := owner.revalidate(p); err != nil || fresh.host(host) || sameAccess(p, fresh) {
		t.Fatal("事件连接权限未更新", err)
	}
	for _, client := range []*testApp{admin, limited, token} {
		check(client, 0)
		client.call(t, "GET", "/docker/"+host, nil, 403)
		client.call(t, "GET", "/notes?serverId="+host, nil, 403)
		if len(client.call(t, "GET", "/notes/snapshot", nil, 200)["items"].([]any)) != 0 || len(client.call(t, "GET", "/search?q=shared", nil, 200)["servers"].([]any)) != 0 {
			t.Fatal("暂停期间返回共享内容")
		}
	}
	admin.call(t, "POST", "/servers", M{"name": "denied", "ip": "node.example.org", "mode": "agent"}, 403)
	admin.call(t, "GET", "/audit?serverId="+host, nil, 403)
	admin.call(t, "PATCH", path, M{"sharing": true}, 403)
	check(owner, 1)
	check(ownerToken, 1)
	if owner.call(t, "GET", "/members", nil, 200)["sharing"] != false {
		t.Fatal("未保存暂停状态")
	}
	owner.hostID(t, "new")
	if owner.call(t, "PATCH", path, M{"sharing": true}, 200)["sharing"] != true {
		t.Fatal("恢复失败")
	}
	check(admin, 2)
	check(limited, 1)
	check(token, 1)
	var count int
	if err := owner.db.QueryRow(`SELECT count(*) FROM audit_logs WHERE action IN ('team.sharing.pause','team.sharing.resume')`).Scan(&count); err != nil || count != 2 {
		t.Fatal("共享审计异常", err, count)
	}
}
