package control

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func TestAgentLifecycleAndTicket(t *testing.T) {
	api := fixture(t, true)
	created := api.call(t, "POST", "/servers", M{"name": "linux", "ip": "node.example.org", "mode": "agent"}, 200)
	id := created["server"].(map[string]any)["id"].(string)
	command := strings.Fields(created["installCommand"].(string))
	oneTime := strings.Trim(command[len(command)-1], "'")
	key := security.Token()
	enroll := M{"id": id, "token": oneTime, "agentDigest": security.Digest(key)}
	api.call(t, "POST", "/agent/enroll", enroll, 200)
	api.call(t, "POST", "/agent/enroll", enroll, 403)
	httpServer := httptest.NewTLSServer(api.h)
	defer httpServer.Close()
	ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
	defer stop()
	base := "wss" + strings.TrimPrefix(httpServer.URL, "https")
	dial := func(path string, h http.Header) (*websocket.Conn, error) {
		c, _, err := websocket.Dial(ctx, base+path, &websocket.DialOptions{HTTPClient: httpServer.Client(), HTTPHeader: h})
		return c, err
	}
	ticket := api.call(t, "POST", "/ws-ticket", nil, 200)["ticket"].(string)
	events, e := dial("/ws/events?ticket="+ticket, http.Header{"Origin": []string{"https://localhost"}})
	if e != nil {
		t.Fatal(e)
	}
	defer events.CloseNow()
	if c, e := dial("/ws/events?ticket="+ticket, nil); e == nil {
		c.CloseNow()
		t.Fatal("重复使用了票据")
	}
	check := func(want string) {
		t.Helper()
		for {
			w := api.request("GET", "/servers", nil)
			var items []server
			if e := json.Unmarshal(w.Body.Bytes(), &items); e != nil || len(items) != 1 {
				t.Fatal(w.Body)
			}
			if items[0].Status == want {
				if (want == "online") != (items[0].Metrics != nil) {
					t.Fatal("非在线状态显示了指标")
				}
				return
			}
			select {
			case <-ctx.Done():
				t.Fatalf("期待 %s，实为 %s", want, items[0].Status)
			case <-time.After(40 * time.Millisecond):
			}
		}
	}
	check("pending")
	agent, e := dial("/ws/agent/"+id, http.Header{"Authorization": []string{"Bearer " + key}})
	if e != nil {
		t.Fatal(e)
	}
	defer agent.CloseNow()
	check("connecting")
	if e = wsjson.Write(ctx, agent, protocol.Frame{Type: "sample", Metrics: &protocol.Metrics{CPU: 120}}); e != nil {
		t.Fatal(e)
	}
	check("connecting")
	m := protocol.Metrics{CPU: 33.5, Mem: 12, MemTotal: 8589934592, CPUCores: 4, OS: "Linux", Disks: []protocol.Disk{{Mount: "/", Total: 100, Used: 15, Pct: 15}, {Mount: "/data", Total: 100, Used: 30, Pct: 30}}}
	if e = wsjson.Write(ctx, agent, protocol.Frame{Type: "sample", Metrics: &m}); e != nil {
		t.Fatal(e)
	}
	var event M
	if e = wsjson.Read(ctx, events, &event); e != nil || event["type"] != "servers" {
		t.Fatal(e, event)
	}
	check("online")
	path := "/docker/" + id
	api.call(t, "PUT", path+"/mirrors", M{"draft": []string{"https://draft.example.org"}}, 200)
	ready := make(chan *httptest.ResponseRecorder, 1)
	go func() { ready <- api.request("GET", path, nil) }()
	var f protocol.Frame
	if e = wsjson.Read(ctx, agent, &f); e != nil || f.Type != "inventory" {
		t.Fatal(e, f)
	}
	data := protocol.Inventory{Settings: protocol.Settings{RegistryMirrors: []string{"https://actual.example.org"}}}
	if e = wsjson.Write(ctx, agent, protocol.Frame{ID: f.ID, Type: "result", Inventory: &data}); e != nil {
		t.Fatal(e)
	}
	w := <-ready
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"registryMirrors":["https://actual.example.org"]`) || !strings.Contains(w.Body.String(), `"draft":["https://draft.example.org"]`) {
		t.Fatal(w.Body)
	}
	reset := api.call(t, "POST", "/servers/"+id+"/enrollment", M{}, 200)
	if reset["installCommand"] == created["installCommand"] {
		t.Fatal("重置探针未轮换令牌")
	}
	check("offline")
	if c, e := dial("/ws/agent/"+id, http.Header{"Authorization": []string{"Bearer " + key}}); e == nil {
		c.CloseNow()
		t.Fatal("旧密钥仍可接入")
	}
	api.call(t, "POST", "/agent/enroll", enroll, 403)
	api.call(t, "GET", path, nil, 503)
}
