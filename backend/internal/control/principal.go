package control

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

type user struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Email       string          `json:"email"`
	Role        string          `json:"role"`
	GroupID     string          `json:"groupId"`
	Status      string          `json:"status"`
	ServerIDs   []string        `json:"serverIds"`
	Future      bool            `json:"includeFutureHosts"`
	Permissions []string        `json:"permissions"`
	TwoFactor   bool            `json:"twoFactorEnabled"`
	HostCount   int             `json:"hostCount"`
	Settings    json.RawMessage `json:"-"`
	Automations []automation    `json:"automations,omitempty"`
}
type principal struct {
	user
	Session       string
	Token         string
	Digest        string
	Remember      bool
	LastSeen      int64
	sharingPaused <-chan struct{}
}

var permissions = []string{"server:read", "server:all", "docker:read", "docker:restart", "docker:pull", "docker:all", "bash:exec", "notes:read", "notes:all", "token:manage", "team:admin", "audit:read"}
var apiScopes = []string{"server:read", "docker:read", "docker:restart", "docker:pull", "docker:all", "bash:exec", "notes:read", "notes:all"}

func allows(perms []string, perm string) bool {
	category, _, _ := strings.Cut(perm, ":")
	return slices.Contains(perms, perm) || slices.Contains(perms, category+":all")
}
func (p principal) can(perm string) bool {
	return p.Role == "Owner" && p.Token == "" || allows(p.Permissions, perm)
}
func (p principal) host(id string) bool {
	return id != "" && (p.Future || slices.Contains(p.ServerIDs, id))
}
func (p principal) actor() string {
	if p.Token != "" {
		return p.Email + " · Token " + p.Token
	}
	return p.Email
}
func (p principal) interactive() bool { return p.Session != "" && p.Token == "" }

// 会话、令牌及长连接复核均使用有效范围，不修改已保存的授权。
func getUser(q store.Queryer, id string) (user, error) {
	u, err := getGrantedUser(q, id)
	if err != nil || u.Role == "Owner" {
		return u, err
	}
	sharing, err := teamSharing(q)
	if !sharing {
		u.Future, u.ServerIDs, u.HostCount = false, []string{}, 0
	}
	return u, err
}

// 成员管理和委派校验必须使用原始授权，避免暂停期间覆盖或越权修改。
func getGrantedUser(q store.Queryer, id string) (user, error) {
	var u user
	var settings string
	err := q.QueryRow(`SELECT id,name,email,role,group_id,status,future,(two_factor_enabled!=0 OR totp IS NOT NULL),settings FROM users WHERE id=?`, id).Scan(&u.ID, &u.Name, &u.Email, &u.Role, &u.GroupID, &u.Status, &u.Future, &u.TwoFactor, &settings)
	if err != nil {
		return u, err
	}
	u.Settings = json.RawMessage(settings)
	u.ServerIDs, err = store.Strings(q, `SELECT server_id FROM user_server_scopes WHERE user_id=? ORDER BY server_id`, id)
	if err != nil {
		return u, err
	}
	u.Permissions, err = store.Strings(q, `SELECT permission FROM user_permissions WHERE user_id=? ORDER BY permission`, id)
	if err != nil {
		return u, err
	}
	if u.Role == "Owner" {
		u.Permissions = slices.Clone(permissions)
		u.Future = true
	}
	u.HostCount = len(u.ServerIDs)
	if u.Future {
		err = q.QueryRow(`SELECT count(*) FROM servers`).Scan(&u.HostCount)
	}
	return u, err
}
func (a *App) authenticate(r *http.Request) (principal, error) {
	var raw string
	bearer := r.Header.Get("Authorization")
	if strings.HasPrefix(bearer, "Bearer ") {
		raw = strings.TrimPrefix(bearer, "Bearer ")
	} else if c, e := r.Cookie("cvu_session"); e == nil {
		raw = c.Value
	}
	if raw == "" {
		return principal{}, unauthorized
	}
	p, err := a.identity(security.Digest(raw), strings.HasPrefix(raw, "cvu_api_"))
	if err != nil || p.Token == "" {
		return p, err
	}
	// 只计入真实请求，长连接的周期性鉴权不增加调用次数。
	_, err = a.db.Exec(`UPDATE api_tokens SET last_used_at=?,use_count=use_count+1 WHERE id=?`, stamp(), p.Token)
	return p, err
}
func (a *App) identity(digest string, api bool) (principal, error) {
	p := principal{Digest: digest}
	var id string
	var err error
	if api {
		err = a.db.QueryRow(`SELECT id,issuer FROM api_tokens WHERE digest=? AND status='active' AND julianday(expires_at)>julianday('now')`, digest).Scan(&p.Token, &id)
	} else {
		var rem int
		err = a.db.QueryRow(`SELECT id,user_id,remember,last_seen_at FROM sessions WHERE digest=? AND expires>?`, digest, time.Now().Unix()).Scan(&p.Session, &id, &rem, &p.LastSeen)
		p.Remember = rem != 0
	}
	if errors.Is(err, sql.ErrNoRows) {
		return p, unauthorized
	}
	if err != nil {
		return p, err
	}
	p.user, err = getUser(a.db, id)
	if err != nil || p.Status != "active" {
		return p, unauthorized
	}
	if !api {
		return p, nil
	}
	if !allows(p.Permissions, "token:manage") {
		return p, forbidden
	}
	hosts, err := store.Strings(a.db, `SELECT server_id FROM token_servers WHERE token_id=?`, p.Token)
	if err != nil {
		return p, err
	}
	scopes, err := store.Strings(a.db, `SELECT permission FROM token_permissions WHERE token_id=?`, p.Token)
	if err != nil {
		return p, err
	}
	// 发行人的权限收窄时，已签发的令牌也立即收窄。
	p.ServerIDs = slices.DeleteFunc(hosts, func(id string) bool { return !p.host(id) })
	p.Future = false
	p.Permissions = slices.DeleteFunc(scopes, func(s string) bool { return !allows(p.Permissions, s) })
	p.HostCount = len(p.ServerIDs)
	return p, nil
}
func (a *App) record(q store.Queryer, r *http.Request, p principal, action, target, server string) error {
	_, err := q.Exec(`INSERT INTO audit_logs(actor,action,target,server_id,ip,created_at) VALUES(?,?,?,?,?,?)`, p.actor(), action, target, server, a.clientIP(r), stamp())
	return err
}
