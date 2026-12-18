package control

import (
	"context"
	"encoding/json"
	"net/http"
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
	h.listeners[ch] = struct{}{}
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
		p, err = a.identity(p.Digest, p.Token != "")
		if err != nil {
			return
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
		case <-ticker.C:
			fresh, e := a.identity(p.Digest, p.Token != "")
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
