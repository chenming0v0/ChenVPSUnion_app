package control

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strconv"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/coder/websocket"
	"golang.org/x/crypto/ssh"
)

type terminalOutput struct {
	ctx  context.Context
	conn *websocket.Conn
}

func (out terminalOutput) Write(data []byte) (int, error) {
	if err := out.conn.Write(out.ctx, websocket.MessageBinary, data); err != nil {
		return 0, err
	}
	return len(data), nil
}
func (a *App) dialSSH(ctx context.Context, id string) (*ssh.Client, error) {
	var host, name, fingerprint string
	var port int
	var box []byte
	if err := a.db.QueryRow(`SELECT ip,port,username,fingerprint,credentials FROM servers WHERE id=? AND username<>''`, id).Scan(&host, &port, &name, &fingerprint, &box); err != nil {
		return nil, err
	}
	plain, err := a.vault.Open("servers:"+id, box)
	if err != nil {
		return nil, err
	}
	var creds credentials
	if err = json.Unmarshal([]byte(plain), &creds); err != nil {
		return nil, err
	}
	method := ssh.Password(creds.Password)
	if creds.PrivateKey != "" {
		signer, e := ssh.ParsePrivateKey([]byte(creds.PrivateKey))
		if e != nil {
			return nil, e
		}
		method = ssh.PublicKeys(signer)
	}
	cfg := &ssh.ClientConfig{User: name, Auth: []ssh.AuthMethod{method}, HostKeyCallback: func(_ string, _ net.Addr, k ssh.PublicKey) error {
		if !security.Equal(ssh.FingerprintSHA256(k), fingerprint) {
			return errors.New("SSH 主机公钥指纹不匹配")
		}
		return nil
	}}
	addr := net.JoinHostPort(host, strconv.Itoa(port))
	dial := net.Dialer{Timeout: 10 * time.Second}
	tcp, err := dial.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	_ = tcp.SetDeadline(time.Now().Add(15 * time.Second))
	conn, ch, req, err := ssh.NewClientConn(tcp, addr, cfg)
	if err != nil {
		tcp.Close()
		return nil, err
	}
	_ = tcp.SetDeadline(time.Time{})
	return ssh.NewClient(conn, ch, req), nil
}
func (a *App) sshSocket(w http.ResponseWriter, r *http.Request) {
	p, e := a.socketIdentity(r)
	if e != nil {
		reject(w, e)
		return
	}
	id := param(r, "id")
	if !p.host(id) || !p.can("bash:exec") {
		reject(w, forbidden)
		return
	}
	if e = a.record(a.db, r, p, "ssh.connect", id, id); e != nil {
		reject(w, e)
		return
	}
	conn, err := a.accept(w, r)
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	go a.watchAccess(ctx, cancel, p, id, "bash:exec")
	client, e := a.dialSSH(ctx, id)
	if e != nil {
		socketError(ctx, conn, "SSH 连接失败，请核对地址、主机指纹与凭据")
		return
	}
	defer client.Close()
	stop := context.AfterFunc(ctx, func() { client.Close() })
	defer stop()
	session, err := client.NewSession()
	if err != nil {
		socketError(ctx, conn, "无法创建 SSH 会话")
		return
	}
	defer session.Close()
	input, err := session.StdinPipe()
	if err != nil {
		return
	}
	out := terminalOutput{ctx, conn}
	session.Stdout = out
	session.Stderr = out
	if err = session.RequestPty("xterm-256color", 24, 80, ssh.TerminalModes{ssh.ECHO: 1}); err != nil {
		socketError(ctx, conn, "无法分配 PTY")
		return
	}
	if err = session.Shell(); err != nil {
		socketError(ctx, conn, "启动 Shell 失败")
		return
	}
	go func() { _ = session.Wait(); cancel() }()
	_ = inputLoop(ctx, conn, func(data []byte) error { _, e := input.Write(data); return e }, func(size protocol.Size) error { return session.WindowChange(int(size.Rows), int(size.Cols)) })
}
