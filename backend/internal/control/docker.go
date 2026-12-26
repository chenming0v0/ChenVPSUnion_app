package control

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
)

func (a *App) docker(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := param(r, "id")
	if !p.host(id) || !p.can("docker:read") {
		return nil, forbidden
	}
	ctx, cancel := context.WithTimeout(r.Context(), 40*time.Second)
	defer cancel()
	result, e := a.hub.request(ctx, id, protocol.Frame{Type: "inventory"})
	if e != nil {
		return nil, e
	}
	inv := result.Inventory
	if inv == nil {
		return nil, unavailable
	}
	for i := range inv.Containers {
		inv.Containers[i].ServerID = id
		if !p.can("docker:all") {
			inv.Containers[i].Env = []string{}
		}
	}
	for _, resources := range [][]protocol.Resource{inv.Images, inv.Networks, inv.Volumes} {
		for i := range resources {
			resources[i].ServerID = id
		}
	}
	inv.Settings.Draft = []string{}
	var draft string
	e = a.db.QueryRow(`SELECT draft FROM docker_host_settings WHERE server_id=?`, id).Scan(&draft)
	if e == nil {
		e = json.Unmarshal([]byte(draft), &inv.Settings.Draft)
	}
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return nil, e
	}
	return inv, nil
}
func (a *App) mirrors(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := param(r, "id")
	if !p.host(id) || !p.can("docker:all") {
		return nil, forbidden
	}
	var f struct {
		Draft []string `json:"draft"`
	}
	if e := decode(r, &f); e != nil {
		return nil, e
	}
	if f.Draft == nil {
		return nil, bad("缺少镜像加速草稿")
	}
	for _, raw := range f.Draft {
		u, e := url.Parse(raw)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
			return nil, bad("镜像加速地址应为 HTTPS 地址")
		}
	}
	encoded, e := json.Marshal(f.Draft)
	if e != nil {
		return nil, e
	}
	return f, store.Update(a.db, func(tx *sql.Tx) error {
		var found bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE mode='agent' AND id=?)`, id).Scan(&found); err != nil {
			return err
		}
		if !found {
			return missing
		}
		if _, err := tx.Exec(`INSERT INTO docker_host_settings(server_id,draft) VALUES(?,?) ON CONFLICT(server_id) DO UPDATE SET draft=excluded.draft`, id, string(encoded)); err != nil {
			return err
		}
		return a.record(tx, r, p, "docker.mirrors.draft", id, id)
	})
}
func dockerPermission(op protocol.Action) string {
	switch op.Kind {
	case "containers":
		switch op.Action {
		case "restart":
			return "docker:restart"
		case "start", "stop", "kill", "pause", "unpause", "remove", "create":
			return "docker:all"
		}
	case "images":
		if op.Action == "pull" {
			return "docker:pull"
		}
		if op.Action == "remove" {
			return "docker:all"
		}
	case "networks", "volumes":
		if op.Action == "remove" || op.Action == "create" {
			return "docker:all"
		}
	}
	return ""
}
func (a *App) action(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := param(r, "id")
	var op protocol.Action
	if err := decode(r, &op); err != nil {
		return nil, err
	}
	perm := dockerPermission(op)
	if perm == "" || op.ID == "" || len(op.ID) > 512 {
		return nil, bad("无效的 Docker 操作")
	}
	if !p.host(id) || !p.can(perm) {
		return nil, forbidden
	}
	if op.Action == "create" && !p.interactive() {
		return nil, forbidden
	}
	frame := protocol.Frame{Type: "action", Action: &op}
	if op.RegistryID != "" {
		if op.Action != "pull" || p.Role != "Owner" || p.Token != "" {
			return nil, forbidden
		}
		auth, e := a.registryAuth(op.RegistryID, op.ID)
		if e != nil {
			return nil, e
		}
		frame.RegistryAuth = auth
	}
	action := "docker." + op.Kind + "." + op.Action
	if e := a.record(a.db, r, p, action+".request", op.ID, id); e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	_, err := a.hub.request(ctx, id, frame)
	if err != nil {
		action += ".failed"
	} else {
		action += ".success"
	}
	if e := a.record(a.db, r, p, action, op.ID, id); e != nil {
		return nil, e
	}
	return nil, err
}
func (a *App) dockerSocket(w http.ResponseWriter, r *http.Request) {
	p, e := a.socketIdentity(r)
	if e != nil {
		reject(w, e)
		return
	}
	server := r.URL.Query().Get("serverId")
	op := param(r, "op")
	id := param(r, "id")
	perm := "docker:read"
	if op == "exec" {
		perm = "docker:all"
	} else if op != "logs" {
		reject(w, missing)
		return
	}
	if !p.host(server) || !p.can(perm) {
		reject(w, forbidden)
		return
	}
	shell := r.URL.Query().Get("shell")
	if shell == "" {
		shell = "/bin/sh"
	}
	if shell != "/bin/sh" && shell != "/bin/bash" {
		reject(w, bad("请选择 sh 或 bash"))
		return
	}
	if e = a.record(a.db, r, p, "docker."+op, id, server); e != nil {
		reject(w, e)
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	c, err := a.hub.start(ctx, server, protocol.Frame{Type: op, Container: id, Shell: shell})
	if err != nil {
		reject(w, err)
		return
	}
	defer c.finish(true)
	conn, err := a.accept(w, r)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	go a.watchAccess(ctx, cancel, p, server, perm)
	if op == "exec" {
		go func() {
			defer cancel()
			_ = inputLoop(ctx, conn, func(data []byte) error { return c.send(ctx, protocol.Frame{Type: "input", Data: data}) }, func(size protocol.Size) error { return c.send(ctx, protocol.Frame{Type: "resize", Size: &size}) })
		}()
	} else {
		ctx = conn.CloseRead(ctx)
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-c.peer.done:
			socketError(ctx, conn, "探针已断开")
			return
		case f := <-c.responses:
			if f.Error != "" {
				socketError(ctx, conn, f.Error)
				return
			}
			if f.Type == "end" {
				return
			}
			if len(f.Data) > 0 {
				if err = conn.Write(ctx, websocket.MessageBinary, f.Data); err != nil {
					return
				}
			}
		}
	}
}

type registry struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	URL    string `json:"url"`
	User   string `json:"user"`
	Remark string `json:"remark"`
}

func (a *App) registries(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("docker:read") || !p.interactive() || (!p.Future && p.HostCount == 0) {
		return nil, forbidden
	}
	return store.List(a.db, `SELECT id,name,url,user,remark FROM docker_registries ORDER BY name`, func(rows *sql.Rows, reg *registry) error {
		return rows.Scan(&reg.ID, &reg.Name, &reg.URL, &reg.User, &reg.Remark)
	})
}
func (a *App) addRegistry(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if p.Role != "Owner" || !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		registry
		Password string
	}
	if e := decode(r, &f); e != nil {
		return nil, e
	}
	f.URL = strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(f.URL), "https://"), "/")
	u, e := url.Parse("https://" + f.URL)
	if e != nil || u.Hostname() == "" || u.Host != f.URL || u.User != nil || f.Name == "" {
		return nil, bad("请填写仓库名称和域名")
	}
	f.ID = security.ID()
	return f.registry, store.Update(a.db, func(tx *sql.Tx) error {
		res, e := tx.Exec(`INSERT INTO docker_registries(id,name,url,user,password_enc,remark) VALUES(?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING`, f.ID, f.Name, f.URL, f.User, a.vault.Seal("registry:"+f.ID, f.Password), f.Remark)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return conflict("仓库地址重复")
		}
		return a.record(tx, r, p, "registry.add", f.ID, "")
	})
}
func (a *App) deleteRegistry(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if p.Role != "Owner" || !p.interactive() {
		return nil, forbidden
	}
	id := param(r, "id")
	return nil, store.Update(a.db, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`DELETE FROM docker_registries WHERE id=? RETURNING id`, id).Scan(&id); err != nil {
			return err
		}
		return a.record(tx, r, p, "registry.remove", id, "")
	})
}
func (a *App) registryAuth(id, image string) (string, error) {
	var host, user string
	var box []byte
	if e := a.db.QueryRow(`SELECT url,user,password_enc FROM docker_registries WHERE id=?`, id).Scan(&host, &user, &box); e != nil {
		return "", e
	}
	if !strings.HasPrefix(image, host+"/") {
		return "", bad("镜像名称须包含所选仓库域名")
	}
	password, e := a.vault.Open("registry:"+id, box)
	if e != nil {
		return "", e
	}
	raw, e := json.Marshal(M{"username": user, "password": password, "serveraddress": host})
	if e != nil {
		return "", e
	}
	return base64.URLEncoding.EncodeToString(raw), nil
}
