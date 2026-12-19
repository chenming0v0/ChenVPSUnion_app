package control

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
)

func (a *App) search(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	query := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	matches := func(values ...string) bool {
		for _, v := range values {
			if strings.Contains(strings.ToLower(v), query) {
				return true
			}
		}
		return false
	}
	hosts := []server{}
	notes := []note{}
	containers := []protocol.Container{}
	if query != "" {
		if p.can("server:read") || p.can("docker:read") {
			list, e := a.visibleServers(p)
			if e != nil {
				return nil, e
			}
			for _, s := range list {
				if p.can("server:read") && matches(s.Name, s.IP, s.Provider, s.Region) {
					hosts = append(hosts, s)
				}
				if p.can("docker:read") && s.Status == "online" {
					for _, c := range a.hub.containers(s.ID) {
						if matches(c.Name, c.Image, c.ID) {
							containers = append(containers, c)
						}
					}
				}
			}
		}
		if p.can("notes:read") {
			list, e := a.loadNotes(a.db, p, "", 0, false)
			if e != nil {
				return nil, e
			}
			for _, n := range list {
				if matches(n.Title, n.Content, n.Category) {
					notes = append(notes, n)
				}
			}
		}
	}
	return M{"servers": hosts, "notes": notes, "containers": containers}, nil
}
func (a *App) audit(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	id := r.URL.Query().Get("serverId")
	if !p.can("audit:read") || id != "" && !p.host(id) {
		return nil, forbidden
	}
	hosts, err := json.Marshal(p.ServerIDs)
	if err != nil {
		return nil, err
	}
	return store.List(a.db, `SELECT CAST(id AS TEXT),actor,action,target,server_id,ip,created_at FROM audit_logs
 WHERE (?='' OR server_id=?) AND (? OR server_id IN (SELECT value FROM json_each(?)) OR (server_id='' AND actor=?)) ORDER BY id DESC LIMIT 500`, func(rows *sql.Rows, m *M) error {
		var key, actor, action, target, server, ip, created string
		if e := rows.Scan(&key, &actor, &action, &target, &server, &ip, &created); e != nil {
			return e
		}
		*m = M{"id": key, "actor": actor, "action": action, "target": target, "serverId": server, "ip": ip, "createdAt": created}
		return nil
	}, id, id, p.Role == "Owner" || p.Future, string(hosts), p.Email)
}

// 只统计当前账号有权查看的记录，避免为侧栏下载完整列表。
func (a *App) navigation(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	counts := M{}
	count := func(key, query string, args ...any) error {
		var n int
		if err := a.db.QueryRow(query, args...).Scan(&n); err != nil {
			return err
		}
		counts[key] = n
		return nil
	}
	if p.can("team:admin") {
		if err := count("team", "SELECT count(*) FROM users"); err != nil {
			return nil, err
		}
	}
	if p.can("token:manage") {
		if err := count("tokens", "SELECT count(*) FROM api_tokens WHERE issuer=? OR ?", p.ID, p.Role == "Owner"); err != nil {
			return nil, err
		}
	}
	if p.can("audit:read") {
		ids, err := json.Marshal(p.ServerIDs)
		if err != nil {
			return nil, err
		}
		if err = count("logs", `SELECT count(*) FROM (SELECT 1 FROM audit_logs WHERE ? OR server_id IN (SELECT value FROM json_each(?)) OR (server_id='' AND actor=?) LIMIT 500)`, p.Role == "Owner" || p.Future, string(ids), p.Email); err != nil {
			return nil, err
		}
	}
	return counts, nil
}
