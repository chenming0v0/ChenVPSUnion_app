package control

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"golang.org/x/crypto/ssh"
)

type serverForm struct {
	Name        string   `json:"name"`
	IP          string   `json:"ip"`
	Mode        string   `json:"mode"`
	Port        int      `json:"port"`
	Username    string   `json:"username"`
	Fingerprint string   `json:"fingerprint"`
	Tag         string   `json:"tag,omitempty"`
	OSLabel     string   `json:"osLabel,omitempty"`
	CPUCores    *int     `json:"cpuCores,omitempty"`
	CPUModel    string   `json:"cpuModel,omitempty"`
	MemTotal    string   `json:"memTotal,omitempty"`
	DiskTotal   string   `json:"diskTotal,omitempty"`
	Region      string   `json:"region"`
	Provider    string   `json:"provider"`
	ExpireDate  string   `json:"expireDate"`
	Lat         *float64 `json:"lat,omitempty"`
	Lng         *float64 `json:"lng,omitempty"`
}
type credentials struct {
	Password   string `json:"password"`
	PrivateKey string `json:"privateKey"`
}
type server struct {
	ContainerCount *int `json:"containerCount,omitempty"`
	RunningCount   *int `json:"runningCount,omitempty"`
	NoteCount      *int `json:"noteCount,omitempty"`
	serverForm
	ID        string            `json:"id"`
	Status    string            `json:"status"`
	SampledAt *string           `json:"sampledAt,omitempty"`
	Metrics   *protocol.Metrics `json:"metrics,omitempty"`
}

func (a *App) visibleServers(p principal) ([]server, error) {
	hosts, err := json.Marshal(p.ServerIDs)
	if err != nil {
		return nil, err
	}
	return store.List(a.db, `SELECT id,name,ip,mode,port,username,fingerprint,region,provider,expire_date,lat,lng,sampled_at,metrics,
 tag,os_label,cpu_cores,cpu_model,mem_total,disk_total,
 CASE WHEN ? THEN (SELECT count(*) FROM notes WHERE server_id=servers.id AND deleted_at IS NULL) END
 FROM servers WHERE ? OR id IN (SELECT value FROM json_each(?)) ORDER BY rowid`, func(rows *sql.Rows, s *server) error {
		var raw *string
		if err := rows.Scan(&s.ID, &s.Name, &s.IP, &s.Mode, &s.Port, &s.Username, &s.Fingerprint, &s.Region, &s.Provider, &s.ExpireDate, &s.Lat, &s.Lng, &s.SampledAt, &raw, &s.Tag, &s.OSLabel, &s.CPUCores, &s.CPUModel, &s.MemTotal, &s.DiskTotal, &s.NoteCount); err != nil {
			return err
		}
		if s.Mode == "ssh" {
			s.Status = "ssh-only"
			return nil
		}
		s.Status = a.hub.status(s.ID, s.SampledAt != nil)
		if s.Status == "online" && p.can("docker:read") {
			if items := a.hub.containers(s.ID); items != nil {
				total, running := len(items), 0
				for _, item := range items {
					if item.Status == "running" {
						running++
					}
				}
				s.ContainerCount, s.RunningCount = &total, &running
			}
		}
		if s.Status == "online" && raw != nil {
			return json.Unmarshal([]byte(*raw), &s.Metrics)
		}
		return nil
	}, p.can("notes:read"), p.Future, string(hosts))
}
func (a *App) servers(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("server:read") {
		return nil, forbidden
	}
	return a.visibleServers(p)
}
func (a *App) directory(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("notes:read") && !p.can("server:read") {
		return nil, forbidden
	}
	list, err := a.visibleServers(p)
	if err != nil {
		return nil, err
	}
	items := make([]M, 0, len(list))
	for _, s := range list {
		items = append(items, M{"id": s.ID, "name": s.Name, "ip": s.IP})
	}
	return items, nil
}

var hostPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,252}$`)

func validateServer(s *serverForm, c credentials) error {
	s.IP = strings.TrimSpace(s.IP)
	s.Name = strings.TrimSpace(s.Name)
	s.Username = strings.TrimSpace(s.Username)
	if s.Name == "" || len(s.Name) > 256 || (!hostPattern.MatchString(s.IP) && net.ParseIP(s.IP) == nil) {
		return bad("主机名或地址无效")
	}
	if s.Mode != "ssh" && s.Mode != "agent" {
		return bad("请选择接入模式")
	}
	if s.CPUCores != nil && (*s.CPUCores < 1 || *s.CPUCores > 65535) {
		return bad("CPU 核心数应为 1 至 65535 的整数")
	}
	if len(s.Tag) > 128 || len(s.OSLabel) > 256 || len(s.CPUModel) > 512 || len(s.MemTotal) > 128 || len(s.DiskTotal) > 128 {
		return bad("分组标签或硬件规格过长")
	}
	if s.Port == 0 {
		s.Port = 22
	}
	if s.Port < 1 || s.Port > 65535 {
		return bad("SSH 端口无效")
	}
	if (s.Lat == nil) != (s.Lng == nil) || s.Lat != nil && (*s.Lat > 90 || *s.Lat < -90 || *s.Lng > 180 || *s.Lng < -180) {
		return bad("经纬度无效")
	}
	if s.Mode == "agent" && s.Username == "" && c.Password == "" && c.PrivateKey == "" && s.Fingerprint == "" {
		return nil
	}
	if s.Username == "" || (c.Password == "") == (c.PrivateKey == "") {
		return bad("请填写 SSH 用户名并选择密码或私钥")
	}
	if c.PrivateKey != "" {
		if _, e := ssh.ParsePrivateKey([]byte(c.PrivateKey)); e != nil {
			return bad("请选择有效的 SSH 私钥")
		}
	}
	key, e := base64.RawStdEncoding.DecodeString(strings.TrimPrefix(s.Fingerprint, "SHA256:"))
	if e != nil || len(key) != 32 || !strings.HasPrefix(s.Fingerprint, "SHA256:") {
		return bad("请填写 SSH 主机公钥 SHA256 指纹")
	}
	return nil
}
func (a *App) addServer(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("server:all") || !p.Future {
		return nil, forbidden
	}
	var f struct {
		serverForm
		credentials
		InitialNote string `json:"initialNote"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if err := validateServer(&f.serverForm, f.credentials); err != nil {
		return nil, err
	}
	f.InitialNote = strings.TrimSpace(f.InitialNote)
	if f.InitialNote != "" && !p.can("notes:all") {
		return nil, forbidden
	}
	if len(f.InitialNote) > 1<<20 {
		return nil, bad("初始备忘内容过长")
	}
	s := server{serverForm: f.serverForm, ID: security.ID(), Status: "ssh-only"}
	var box []byte
	var digest any
	if s.Username != "" {
		raw, err := json.Marshal(f.credentials)
		if err != nil {
			return nil, err
		}
		box = a.vault.Seal("servers:"+s.ID, string(raw))
	}
	out := M{}
	if s.Mode == "agent" {
		s.Status = "pending"
		token := security.Token()
		digest = security.Digest(token)
		command, e := a.installCommand(r, s.ID, token)
		if e != nil {
			return nil, e
		}
		out["installCommand"] = command
	}
	out["server"] = s
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, err := tx.Exec(`INSERT INTO servers(id,name,ip,mode,port,username,fingerprint,credentials,region,provider,expire_date,lat,lng,agent_digest,
 tag,os_label,cpu_cores,cpu_model,mem_total,disk_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, s.ID, s.Name, s.IP, s.Mode, s.Port, s.Username, s.Fingerprint, box, s.Region, s.Provider, s.ExpireDate, s.Lat, s.Lng, digest,
			s.Tag, s.OSLabel, s.CPUCores, s.CPUModel, s.MemTotal, s.DiskTotal); err != nil {
			return err
		}
		if err := a.record(tx, r, p, "server.add", s.ID, s.ID); err != nil || f.InitialNote == "" {
			return err
		}
		cursor, err := nextCursor(tx)
		if err != nil {
			return err
		}
		n := note{ServerID: s.ID, Title: "接入初始运维备忘", Content: f.InitialNote, Category: "配置", Pinned: true, UpdatedAt: stamp()}
		if err := a.insertNote(tx, &n, cursor); err != nil {
			return err
		}
		return a.record(tx, r, p, "note.create", n.ID, s.ID)
	})
	if err == nil {
		a.hub.notify("servers", s.ID)
		if f.InitialNote != "" {
			a.hub.notify("notes", s.ID)
		}
	}
	return out, err
}
func (a *App) installCommand(r *http.Request, id, token string) (string, error) {
	base := a.cfg.PublicURL
	if base == "" {
		base = "https://" + r.Host
	}
	u, err := url.Parse(base)
	if err != nil || u.Hostname() == "" || (!hostPattern.MatchString(u.Hostname()) && net.ParseIP(u.Hostname()) == nil) || strings.Contains(base, "'") {
		return "", bad("请先设置有效的公开站点地址")
	}
	return fmt.Sprintf("curl -fsS '%s/install/install-agent.sh' -o cvu-install.sh && sudo sh cvu-install.sh '%s' '%s' '%s'", base, base, id, token), nil
}

func (a *App) retryAgent(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := param(r, "id")
	if !p.can("server:all") || !p.host(id) {
		return nil, forbidden
	}
	token := security.Token()
	command, err := a.installCommand(r, id, token)
	if err != nil {
		return nil, err
	}
	err = store.Update(a.db, func(tx *sql.Tx) error {
		res, e := tx.Exec(`UPDATE servers SET enrolled=0,agent_digest=? WHERE id=? AND mode='agent'`, security.Digest(token), id)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return missing
		}
		return a.record(tx, r, p, "agent.reset", id, id)
	})
	if err == nil {
		a.hub.disconnect(id)
		a.hub.notify("servers", id)
	}
	return M{"installCommand": command}, err
}

func (a *App) removeServer(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := param(r, "id")
	if !p.can("server:all") || !p.host(id) {
		return nil, forbidden
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var active bool
		if e := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM notes WHERE server_id=? AND deleted_at IS NULL)`, id).Scan(&active); e != nil {
			return e
		}
		if active {
			return conflict("请先处理这台主机的备忘")
		}
		if e := tx.QueryRow(`DELETE FROM servers WHERE id=? RETURNING id`, id).Scan(&id); e != nil {
			return e
		}
		if _, e := tx.Exec(`UPDATE users SET settings=json_set(settings,'$.defaultServerId','') WHERE json_extract(settings,'$.defaultServerId')=?`, id); e != nil {
			return e
		}
		return a.record(tx, r, p, "server.remove", id, id)
	})
	if err == nil {
		a.hub.disconnect(id)
		a.hub.notify("servers", id)
	}
	return nil, err
}
func (a *App) enroll(_ http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct{ ID, Token, AgentDigest string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	raw, e := base64.RawURLEncoding.DecodeString(f.AgentDigest)
	if e != nil || len(raw) != 32 {
		return nil, bad("探针密钥格式有误")
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		res, e := tx.Exec(`UPDATE servers SET agent_digest=?,enrolled=1 WHERE id=? AND mode='agent' AND enrolled=0 AND agent_digest=?`, f.AgentDigest, f.ID, security.Digest(f.Token))
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return forbidden
		}
		return a.record(tx, r, principal{user: user{Email: "cvu-agent"}}, "agent.enroll", f.ID, f.ID)
	})
	return nil, err
}
func (a *App) download(w http.ResponseWriter, r *http.Request) {
	file := param(r, "file")
	switch file {
	case "install-agent.sh", "cvu-agent-linux-amd64", "cvu-agent-linux-arm64", "SHA256SUMS":
	default:
		http.NotFound(w, r)
		return
	}
	f, e := os.Open(filepath.Join(a.cfg.AgentDir, file))
	if e != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeContent(w, r, file, time.Time{}, f)
}
