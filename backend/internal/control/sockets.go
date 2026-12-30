package control

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

type ticket struct {
	digest string
	until  time.Time
	api    bool
}
type tickets struct {
	sync.Mutex
	values map[string]ticket
}

func (a *App) ticket(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	t := &a.tickets
	t.Lock()
	defer t.Unlock()
	if t.values == nil {
		t.values = make(map[string]ticket)
	}
	now := time.Now()
	for k, v := range t.values {
		if now.After(v.until) {
			delete(t.values, k)
		}
	}
	raw := security.Token()
	t.values[security.Digest(raw)] = ticket{p.Digest, now.Add(30 * time.Second), p.Token != ""}
	return M{"ticket": raw}, nil
}
func (a *App) socketIdentity(r *http.Request) (principal, error) {
	a.hub.mu.RLock()
	paused := a.hub.sharingPaused
	a.hub.mu.RUnlock()
	p, err := a.consumeTicket(r)
	if p.Role != "Owner" {
		p.sharingPaused = paused
	}
	return p, err
}
func (a *App) consumeTicket(r *http.Request) (principal, error) {
	raw := r.URL.Query().Get("ticket")
	if raw == "" {
		return a.authenticate(r)
	}
	key := security.Digest(raw)
	t := &a.tickets
	t.Lock()
	v, ok := t.values[key]
	delete(t.values, key)
	t.Unlock()
	if !ok || time.Now().After(v.until) {
		return principal{}, unauthorized
	}
	return a.identity(v.digest, v.api)
}

// 移动端会轮换访问令牌，已建立的连接绑定设备会话，撤销和权限收回始终生效。
func (a *App) revalidate(p principal) (principal, error) {
	if p.Token != "" {
		return a.identity(p.Digest, true)
	}
	var id string
	err := a.db.QueryRow(`SELECT user_id FROM sessions WHERE id=? AND coalesce(refresh_expires,expires)>?`, p.Session, time.Now().Unix()).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return principal{}, unauthorized
	}
	if err != nil {
		return principal{}, err
	}
	p.user, err = getUser(a.db, id)
	if err != nil || p.Status != "active" {
		return principal{}, unauthorized
	}
	return p, nil
}

func sameAccess(a, b principal) bool {
	return a.Role == b.Role && a.Future == b.Future && slices.Equal(a.ServerIDs, b.ServerIDs) && slices.Equal(a.Permissions, b.Permissions)
}

func (a *App) events(w http.ResponseWriter, r *http.Request) {
	p, err := a.socketIdentity(r)
	if err != nil {
		reject(w, err)
		return
	}
	conn, err := a.accept(w, r)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx := conn.CloseRead(r.Context())
	h := a.hub
	ch := make(chan notice, 32)
	h.mu.Lock()
	h.listeners[ch] = p.ID
	h.mu.Unlock()
	defer func() { h.mu.Lock(); delete(h.listeners, ch); h.mu.Unlock() }()
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		var n notice
		select {
		case <-ctx.Done():
			return
		case n = <-ch:
		case <-ticker.C:
		}
		old := p
		p, err = a.revalidate(p)
		if err != nil {
			_ = conn.Close(websocket.StatusPolicyViolation, "session expired")
			return
		}
		if !sameAccess(old, p) {
			if err = wsjson.Write(ctx, conn, M{"type": "permissions"}); err != nil {
				return
			}
		}
		if n.kind == "access" {
			continue
		}
		if n.kind == "auth_prompt" {
			write, cancel := context.WithTimeout(ctx, 5*time.Second)
			err = wsjson.Write(write, conn, M{"type": "auth_prompt"})
			cancel()
			if err != nil {
				return
			}
			continue
		}
		if n.kind != "" && (!p.host(n.host) || (n.kind == "notes" && !p.can("notes:read")) || (n.kind == "servers" && !p.can("server:read"))) {
			continue
		}
		write, cancel := context.WithTimeout(ctx, 5*time.Second)
		if n.kind == "" {
			err = conn.Ping(write)
		} else {
			err = wsjson.Write(write, conn, M{"type": n.kind})
		}
		cancel()
		if err != nil {
			return
		}
	}
}
func (a *App) watchAccess(ctx context.Context, cancel context.CancelFunc, p principal, host, permission string) {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-p.sharingPaused:
			cancel()
			return
		case <-ticker.C:
			fresh, e := a.revalidate(p)
			if e != nil || !fresh.host(host) || !fresh.can(permission) {
				cancel()
				return
			}
			var exists bool
			if e = a.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id=?)`, host).Scan(&exists); e != nil || !exists {
				cancel()
				return
			}
		}
	}
}
func inputLoop(ctx context.Context, conn *websocket.Conn, input func([]byte) error, resize func(protocol.Size) error) error {
	conn.SetReadLimit(256 << 10)
	for {
		typ, data, err := conn.Read(ctx)
		if err != nil {
			return err
		}
		if typ == websocket.MessageBinary {
			err = input(data)
		} else {
			var msg struct {
				Type string `json:"type"`
				protocol.Size
			}
			if json.Unmarshal(data, &msg) != nil || msg.Type != "resize" || !msg.Valid() {
				return bad("终端窗口尺寸无效")
			}
			err = resize(msg.Size)
		}
		if err != nil {
			return err
		}
	}
}
func socketError(ctx context.Context, conn *websocket.Conn, message string) {
	write, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	_ = conn.Write(write, websocket.MessageText, []byte(message))
}
