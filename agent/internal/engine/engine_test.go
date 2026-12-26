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

func TestLiveDockerResources(t *testing.T) {
	id := os.Getenv("CVU_TEST_CONTAINER")
	volume := os.Getenv("CVU_TEST_VOLUME")
	if id == "" || volume == "" {
		t.Skip("需要挂载专用测试卷的临时容器")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
	defer cancel()
	e, err := New()
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	inventory, err := e.Inventory(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var current *protocol.Container
	for i := range inventory.Containers {
		if inventory.Containers[i].ID == id {
			current = &inventory.Containers[i]
			break
		}
	}
	if current == nil || current.Status != "running" || len(current.Mounts) == 0 || current.Mem == nil {
		t.Fatal("缺少测试容器、挂载或内存信息")
	}
	if err = removable(inventory.Volumes, volume); err == nil {
		t.Fatal("引用中的卷被误判为空闲")
	}
	var matched bool
	for _, v := range inventory.Volumes {
		if v.ID == volume && len(v.UsedBy) > 0 {
			matched = true
		}
	}
	if !matched {
		t.Fatal("测试容器挂载引用缺失")
	}
	for _, v := range inventory.Networks {
		if v.Name == "bridge" && !v.System {
			t.Fatal("未识别系统网络")
		}
	}
	for _, action := range []string{"pause", "unpause", "restart", "kill", "start"} {
		if err = e.Run(ctx, protocol.Action{ID: id, Kind: "containers", Action: action}, ""); err != nil {
			t.Fatal(action, err)
		}
		items, err := e.Index(ctx)
		if err != nil {
			t.Fatal(err)
		}
		expected := "running"
		switch action {
		case "pause":
			expected = "paused"
		case "kill":
			expected = "exited"
		}
		found := false
		for _, c := range items {
			if c.ID == id && action == "kill" {
				// 轻量索引没有退出码，读取详情确认进程被强制终止。
				e.detail(ctx, &c)
				if c.ExitCode != 137 {
					t.Fatalf("强制停止后退出码为 %d", c.ExitCode)
				}
			}
			if c.ID == id && c.Status == expected {
				found = true
			}
		}
		if !found {
			t.Fatalf("%s 后状态错误", action)
		}
	}
}
