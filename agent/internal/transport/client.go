package transport

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/agent/internal/engine"
	"github.com/chenming0v0/ChenVPSUnion_app/agent/internal/telemetry"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

type Client struct {
	BaseURL, ID, Key string
	Engine           *engine.Engine
	HTTP             *http.Client
}

func (c *Client) Run(ctx context.Context) {
	backoff := time.Second
	for ctx.Err() == nil {
		start := time.Now()
		err := c.Connect(ctx)
		if ctx.Err() != nil {
			return
		}
		if time.Since(start) > time.Minute {
			backoff = time.Second
		}
		log.Printf("探针连接中断，%s 后重连 (%v)", backoff, err)
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		backoff = min(60*time.Second, backoff*2)
	}
}
func (c *Client) Connect(parent context.Context) error {
	if !strings.HasPrefix(c.BaseURL, "https://") {
		return errors.New("控制端必须使用 HTTPS")
	}
	address := "wss://" + strings.TrimPrefix(c.BaseURL, "https://") + "/ws/agent/" + c.ID
	h := http.Header{}
	h.Set("Authorization", "Bearer "+c.Key)
	dial, stop := context.WithTimeout(parent, 15*time.Second)
	conn, _, err := websocket.Dial(dial, address, &websocket.DialOptions{HTTPHeader: h, HTTPClient: c.HTTP})
	stop()
	if err != nil {
		return err
	}
	log.Print("探针已连接")
	conn.SetReadLimit(1 << 20)
	ctx, cancel := context.WithCancel(parent)
	s := &session{ctx: ctx, conn: conn, engine: c.Engine, jobs: make(map[string]*job)}
	defer func() { cancel(); conn.CloseNow(); s.workers.Wait() }()
	s.workers.Go(func() { s.report(); cancel() })
	s.workers.Go(s.index)
	for {
		var f protocol.Frame
		if err = wsjson.Read(ctx, conn, &f); err != nil {
			return err
		}
		if f.ID == "" {
			continue
		}
		s.dispatch(f)
	}
}

type job struct {
	cancel context.CancelFunc
	input  chan protocol.Frame
}
type session struct {
	ctx     context.Context
	conn    *websocket.Conn
	engine  *engine.Engine
	mu      sync.Mutex
	jobs    map[string]*job
	workers sync.WaitGroup
}

func (s *session) send(f protocol.Frame) error {
	ctx, cancel := context.WithTimeout(s.ctx, 10*time.Second)
	defer cancel()
	return wsjson.Write(ctx, s.conn, f)
}
func (s *session) report() {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	sampler := telemetry.Sampler{}
	for {
		metrics, err := sampler.Read(s.ctx)
		if err != nil {
			if s.ctx.Err() == nil {
				log.Printf("读取主机指标失败 %v", err)
			}
		} else if s.send(protocol.Frame{Type: "sample", Metrics: &metrics}) != nil {
			return
		}
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (s *session) index() {
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		ctx, stop := context.WithTimeout(s.ctx, 8*time.Second)
		list, err := s.engine.Index(ctx)
		stop()
		if err != nil {
			list = []protocol.Container{}
		}
		if s.send(protocol.Frame{Type: "index", Inventory: &protocol.Inventory{Containers: list}}) != nil {
			return
		}
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
func (s *session) dispatch(f protocol.Frame) {
	s.mu.Lock()
	j := s.jobs[f.ID]
	s.mu.Unlock()
	switch f.Type {
	case "cancel":
		if j != nil {
			j.cancel()
		}
		return
	case "input", "resize":
		if j != nil {
			select {
			case j.input <- f:
			case <-s.ctx.Done():
			case <-time.After(2 * time.Second):
				j.cancel()
			}
		}
		return
	case "inventory", "action", "exec", "logs":
	default:
		return
	}
	if j != nil {
		return
	}
	ctx, cancel := context.WithCancel(s.ctx)
	j = &job{cancel: cancel, input: make(chan protocol.Frame, 64)}
	s.mu.Lock()
	s.jobs[f.ID] = j
	s.mu.Unlock()
	s.workers.Go(func() {
		defer cancel()
		defer func() { s.mu.Lock(); delete(s.jobs, f.ID); s.mu.Unlock() }()
		result := protocol.Frame{ID: f.ID, Type: "result"}
		var err error
		switch f.Type {
		case "inventory":
			result.Inventory, err = s.engine.Inventory(ctx)
		case "action":
			if f.Action == nil {
				err = errors.New("缺少操作")
			} else {
				err = s.engine.Run(ctx, *f.Action, f.RegistryAuth)
			}
		case "logs":
			result.Type = "end"
			err = s.engine.Logs(ctx, f.Container, output{s, f.ID})
		case "exec":
			result.Type = "end"
			err = s.engine.Exec(ctx, f.Container, f.Shell, j.input, output{s, f.ID})
		}
		if err != nil && ctx.Err() == nil {
			result.Error = err.Error()
		}
		if ctx.Err() == nil {
			_ = s.send(result)
		}
	})
}

type output struct {
	s  *session
	id string
}

func (w output) Write(p []byte) (int, error) {
	written := 0
	for len(p) > 0 {
		n := min(32<<10, len(p))
		if err := w.s.send(protocol.Frame{Type: "data", ID: w.id, Data: p[:n]}); err != nil {
			return written, err
		}
		written += n
		p = p[n:]
	}
	return written, nil
}
