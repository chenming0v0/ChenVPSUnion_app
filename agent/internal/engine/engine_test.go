package engine

import (
	"context"
	"io"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
)

func TestContainerStatesAndRemoval(t *testing.T) {
	for _, test := range []struct {
		state string
		code  int
		want  string
	}{{"running", 0, "running"}, {"paused", 0, "paused"}, {"exited", 0, "stopped"}, {"exited", 137, "exited"}, {"created", 0, "stopped"}, {"dead", 0, "exited"}} {
		if got := state(test.state, test.code); got != test.want {
			t.Errorf("%s (%d) => %s", test.state, test.code, got)
		}
	}
	resources := []protocol.Resource{{ID: "bridge", System: true}, {ID: "in-use", UsedBy: []string{"db"}}, {ID: "spare"}}
	for _, id := range []string{"bridge", "in-use", "unknown"} {
		if removable(resources, id) == nil {
			t.Fatalf("接受删除 %s", id)
		}
	}
	if err := removable(resources, "spare"); err != nil {
		t.Fatal(err)
	}
}

func TestLiveContainerPTY(t *testing.T) {
	id := os.Getenv("CVU_TEST_CONTAINER")
	if id == "" {
		t.Skip("需要专用测试容器")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 25*time.Second)
	defer cancel()
	engine, err := New()
	if err != nil {
		t.Fatal(err)
	}
	defer engine.Close()
	input := make(chan protocol.Frame, 4)
	reader, writer := io.Pipe()
	defer reader.Close()
	go func() { err := engine.Exec(ctx, id, "/bin/sh", input, writer); writer.CloseWithError(err) }()
	input <- protocol.Frame{Type: "resize", Size: &protocol.Size{Cols: 92, Rows: 31}}
	input <- protocol.Frame{Type: "input", Data: []byte("printf 'cvu-%s-ok\\n' pty; stty size; exit\n")}
	raw, err := io.ReadAll(reader)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), "cvu-pty-ok") || !strings.Contains(string(raw), "31 92") {
		t.Fatalf("PTY 未回显或尺寸不符 %q", raw)
	}
}
