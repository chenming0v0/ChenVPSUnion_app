package control

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

var unavailable = failure{503, "探针未连接或采样已过期", "agent_offline"}

type notice struct{ kind, host string }
type hub struct {
	mu            sync.RWMutex
	peers         map[string]*agentPeer
	listeners     map[chan notice]string
	sharingPaused chan struct{}
}
type agentPeer struct {
	conn *websocket.Conn
	done chan struct{}
	// 以下字段由 hub.mu 保护。
	sample time.Time
	index  []protocol.Container
	calls  map[string]chan protocol.Frame
}

func newHub() *hub {
	return &hub{peers: make(map[string]*agentPeer), listeners: make(map[chan notice]string), sharingPaused: make(chan struct{})}
}

// 让已打开的非 Owner 终端立即退出，即使在下一次周期复核前又恢复共享。
func (h *hub) pauseSharing() {
	h.mu.Lock()
	defer h.mu.Unlock()
	close(h.sharingPaused)
	h.sharingPaused = make(chan struct{})
}
func (h *hub) status(id string, seen bool) string {
	h.mu.RLock()
	defer h.mu.RUnlock()
	p := h.peers[id]
	if p == nil {
		if seen {
			return "offline"
		}
		return "pending"
	}
	if p.sample.IsZero() {
		return "connecting"
	}
	if time.Since(p.sample) > 30*time.Second {
		return "offline"
	}
	return "online"
}
func (h *hub) containers(id string) []protocol.Container {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if p := h.peers[id]; p != nil {
		return p.index
	}
	return nil
}
func (h *hub) notify(kind, host string) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch := range h.listeners {
		select {
		case ch <- notice{kind, host}:
		default:
		}
	}
}
func (h *hub) notifyUser(userID, kind string) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for ch, uid := range h.listeners {
		if uid != userID {
			continue
		}
		select {
		case ch <- notice{kind, ""}:
		default:
		}
	}
}
func (h *hub) disconnect(id string) {
	h.mu.RLock()
	p := h.peers[id]
	h.mu.RUnlock()
	if p != nil {
		p.conn.CloseNow()
	}
}
func (h *hub) close() {
	h.mu.RLock()
	list := make([]*agentPeer, 0, len(h.peers))
	for _, p := range h.peers {
		list = append(list, p)
	}
	h.mu.RUnlock()
	for _, p := range list {
		p.conn.CloseNow()
	}
}
func (a *App) accept(w http.ResponseWriter, r *http.Request) (*websocket.Conn, error) {
	return websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: a.cfg.Origins})
}
func (a *App) agentSocket(w http.ResponseWriter, r *http.Request) {
	id := param(r, "id")
	raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || raw == "" || r.Header.Get("Origin") != "" {
		reject(w, unauthorized)
		return
	}
	var valid bool
	if e := a.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id=? AND mode='agent' AND enrolled=1 AND agent_digest=?)`, id, security.Digest(raw)).Scan(&valid); e != nil || !valid {
		reject(w, unauthorized)
		return
	}
	conn, err := a.accept(w, r)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	conn.SetReadLimit(16 << 20)
	p := &agentPeer{conn: conn, done: make(chan struct{}), calls: make(map[string]chan protocol.Frame)}
	h := a.hub
	h.mu.Lock()
	old := h.peers[id]
	h.peers[id] = p
	h.mu.Unlock()
	if old != nil {
		old.conn.CloseNow()
	}
	h.notify("servers", id)
	defer func() {
		h.mu.Lock()
		if h.peers[id] == p {
			delete(h.peers, id)
		}
		close(p.done)
		h.mu.Unlock()
		h.notify("servers", id)
	}()
	deadline := time.Now().Add(30 * time.Second)
	for {
		ctx, cancel := context.WithDeadline(r.Context(), deadline)
		var f protocol.Frame
		err = wsjson.Read(ctx, conn, &f)
		cancel()
		if err != nil {
			return
		}
		switch f.Type {
		case "sample":
			if f.Metrics == nil || !f.Metrics.Valid() {
				continue
			}
			data, e := json.Marshal(f.Metrics)
			if e != nil {
				return
			}
			res, e := a.db.Exec(`UPDATE servers SET sampled_at=?,metrics=? WHERE id=? AND agent_digest=?`, stamp(), string(data), id, security.Digest(raw))
			if e != nil {
				return
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return
			}
			deadline = time.Now().Add(30 * time.Second)
			h.mu.Lock()
			p.sample = time.Now()
			h.mu.Unlock()
			h.notify("servers", id)
		case "index":
			if f.Inventory == nil {
				continue
			}
			items := make([]protocol.Container, 0, len(f.Inventory.Containers))
			for _, c := range f.Inventory.Containers {
				items = append(items, protocol.Container{ID: c.ID, Name: c.Name, Image: c.Image, ServerID: id, Status: c.Status, ExitCode: c.ExitCode, Ports: c.Ports, CreatedAt: c.CreatedAt})
			}
			h.mu.Lock()
			p.index = items
			h.mu.Unlock()
		case "result", "data", "end":
			h.mu.RLock()
			ch := p.calls[f.ID]
			h.mu.RUnlock()
			if ch != nil {
				select {
				case ch <- f:
				case <-time.After(5 * time.Second):
					return
				}
			}
		}
	}
}

type call struct {
	id        string
	peer      *agentPeer
	responses chan protocol.Frame
	hub       *hub
}

func (h *hub) start(ctx context.Context, server string, frame protocol.Frame) (*call, error) {
	h.mu.Lock()
	p := h.peers[server]
	if p == nil || p.sample.IsZero() || time.Since(p.sample) > 30*time.Second {
		h.mu.Unlock()
		return nil, unavailable
	}
	c := &call{id: security.ID(), peer: p, responses: make(chan protocol.Frame, 64), hub: h}
	p.calls[c.id] = c.responses
	h.mu.Unlock()
	if err := c.send(ctx, frame); err != nil {
		c.finish(false)
		return nil, unavailable
	}
	return c, nil
}
func (c *call) send(ctx context.Context, f protocol.Frame) error {
	f.ID = c.id
	// 请求取消独立于公用探针连接，禁止将一次页面关闭传播给整个节点。
	if err := ctx.Err(); err != nil {
		return err
	}
	write, stop := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer stop()
	return wsjson.Write(write, c.peer.conn, f)
}
func (c *call) finish(cancel bool) {
	c.hub.mu.Lock()
	delete(c.peer.calls, c.id)
	c.hub.mu.Unlock()
	if cancel {
		_ = c.send(context.Background(), protocol.Frame{Type: "cancel"})
	}
}
func (h *hub) request(ctx context.Context, server string, frame protocol.Frame) (protocol.Frame, error) {
	c, err := h.start(ctx, server, frame)
	if err != nil {
		return protocol.Frame{}, err
	}
	defer c.finish(false)
	select {
	case result := <-c.responses:
		if result.Error != "" {
			return result, failure{502, result.Error, "docker"}
		}
		return result, nil
	case <-c.peer.done:
		return protocol.Frame{}, unavailable
	case <-ctx.Done():
		_ = c.send(context.Background(), protocol.Frame{Type: "cancel"})
		return protocol.Frame{}, failure{504, "探针响应超时", "timeout"}
	}
}
