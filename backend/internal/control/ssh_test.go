package control

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func TestLiveOpenSSH(t *testing.T) {
	port, err := strconv.Atoi(os.Getenv("CVU_TEST_SSH_PORT"))
	if err != nil {
		t.Skip("需要独立的 OpenSSH 测试进程")
	}
	key, err := os.ReadFile(os.Getenv("CVU_TEST_SSH_KEY"))
	if err != nil {
		t.Fatal(err)
	}
	a := fixture(t, true)
	data := M{"name": "ssh-fixture", "mode": "ssh", "ip": "127.0.0.1", "port": port, "username": os.Getenv("CVU_TEST_SSH_USER"), "fingerprint": os.Getenv("CVU_TEST_SSH_FINGERPRINT"), "privateKey": string(key)}
	host := a.call(t, "POST", "/servers", data, 200)["server"].(map[string]any)
	if host["status"] != "ssh-only" || host["privateKey"] != nil {
		t.Fatal("SSH 主机响应错误")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	server := httptest.NewTLSServer(a.h)
	defer server.Close()
	url := "wss" + strings.TrimPrefix(server.URL, "https") + "/ws/ssh/" + host["id"].(string)
	conn, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPClient: server.Client(), HTTPHeader: http.Header{"Cookie": []string{a.cookie.String()}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	if err = wsjson.Write(ctx, conn, M{"type": "resize", "cols": 98, "rows": 33}); err != nil {
		t.Fatal(err)
	}
	if err = conn.Write(ctx, websocket.MessageBinary, []byte("printf 'cvu-%s-ok\\n' ssh; stty size\n")); err != nil {
		t.Fatal(err)
	}
	var output strings.Builder
	for !strings.Contains(output.String(), "cvu-ssh-ok") || !strings.Contains(output.String(), "33 98") {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("读取 SSH 回显失败 %s (%v)", output.String(), err)
		}
		if kind == websocket.MessageText {
			t.Fatal(string(data))
		}
		output.Write(data)
	}
	data["fingerprint"] = "SHA256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
	wrong := a.call(t, "POST", "/servers", data, 200)["server"].(map[string]any)
	if c, e := a.dialSSH(ctx, wrong["id"].(string)); e == nil {
		c.Close()
		t.Fatal("错误的主机指纹被接受")
	}
	a.call(t, "POST", "/auth/logout", nil, 200)
	_, _, err = conn.Read(ctx)
	for err == nil {
		_, _, err = conn.Read(ctx)
	}
	if ctx.Err() != nil {
		t.Fatal("撤销登录后终端仍保持连接")
	}
}
