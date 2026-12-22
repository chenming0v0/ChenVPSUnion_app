package control

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestOnboardInventoryAndNote(t *testing.T) {
	api := fixture(t, true)
	form := M{"name": "new host", "ip": "node.example.invalid", "mode": "agent", "tag": "Tokyo", "osLabel": "Debian 12", "memTotal": "32GB", "diskTotal": "256GB", "cpuModel": "test", "cpuCores": 0, "initialNote": "initial note only"}
	api.call(t, "POST", "/servers", form, 400)
	form["cpuCores"] = 4
	created := api.call(t, "POST", "/servers", form, 200)
	id := created["server"].(map[string]any)["id"].(string)
	body := api.request("GET", "/servers", nil).Body
	var list []server
	if err := json.Unmarshal(body.Bytes(), &list); err != nil || len(list) != 1 || strings.Contains(body.String(), "initial note only") {
		t.Fatal("expected one server and no note content", err)
	}
	host := list[0]
	if host.ID != id || host.Tag != "Tokyo" || host.OSLabel != "Debian 12" || host.CPUCores == nil || *host.CPUCores != 4 || host.CPUModel != "test" || host.MemTotal != "32GB" || host.DiskTotal != "256GB" || host.Metrics != nil || host.Status != "pending" || host.NoteCount == nil || *host.NoteCount != 1 {
		t.Fatal("server inventory, status or note count missing")
	}
	var notes []note
	if err := json.Unmarshal(api.request("GET", "/notes?serverId="+id, nil).Body.Bytes(), &notes); err != nil || len(notes) != 1 || !notes[0].Pinned || notes[0].Content != form["initialNote"] || notes[0].Version != 1 {
		t.Fatal("initial note not found", err)
	}
}

func TestOnboardNoteRequiresPermission(t *testing.T) {
	api := fixture(t, true)
	email := "inventory@example.invalid"
	api.call(t, "POST", "/members", M{"email": email, "name": "主机管理员", "password": testPass, "permissions": []string{"server:all"}, "includeFutureHosts": true}, 200)
	member := &testApp{App: api.App, h: api.h}
	login := member.request("POST", "/auth/login", M{"email": email, "password": testPass})
	if login.Code != 200 {
		t.Fatal("member login failed", login.Code)
	}
	member.cookie = login.Result().Cookies()[0]
	form := M{"name": "inventory", "ip": "node.example.invalid", "mode": "agent", "initialNote": "must not be written"}
	member.call(t, "POST", "/servers", form, 403)
	if body := api.request("GET", "/servers", nil).Body; strings.TrimSpace(body.String()) != "[]" {
		t.Fatal("rejected note must not leave a host behind")
	}
	delete(form, "initialNote")
	member.call(t, "POST", "/servers", form, 200)
}
