package control

import (
	"database/sql"
	"net/http"
	"slices"
	"strings"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

func (a *App) groups(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	return store.List(a.db, `SELECT id,name FROM workgroups ORDER BY name`, func(r *sql.Rows, m *M) error {
		var id, name string
		if err := r.Scan(&id, &name); err != nil {
			return err
		}
		*m = M{"id": id, "name": name}
		return nil
	})
}
func (a *App) addGroup(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	var f struct{ Name string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	f.Name = strings.TrimSpace(f.Name)
	if f.Name == "" || len(f.Name) > 192 {
		return nil, bad("请填写工作组名称")
	}
	id := security.ID()
	err := store.Update(a.db, func(tx *sql.Tx) error {
		res, e := tx.Exec(`INSERT INTO workgroups(id,name) VALUES(?,?) ON CONFLICT(name) DO NOTHING`, id, f.Name)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return conflict("工作组名称重复")
		}
		return a.record(tx, r, p, "group.create", id, "")
	})
	return M{"id": id, "name": f.Name}, err
}

type automation struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Task   string `json:"task"`
	Issued bool   `json:"issued"`
}

func (a *App) members(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	ids, err := store.Strings(a.db, `SELECT id FROM users ORDER BY role='Owner' DESC,name`)
	if err != nil {
		return nil, err
	}
	items := []user{}
	for _, id := range ids {
		u, e := getGrantedUser(a.db, id)
		if e != nil {
			return nil, e
		}
		if p.Role == "Owner" || id == p.ID || manageable(p, u) {
			u.Automations, e = store.List(a.db, `SELECT id,name,task,issuer=? FROM api_tokens
    WHERE (issuer=? OR owner_id=?) AND status<>'revoked' AND julianday(expires_at)>julianday('now')`,
				func(r *sql.Rows, item *automation) error {
					return r.Scan(&item.ID, &item.Name, &item.Task, &item.Issued)
				}, id, id, id)
			if e != nil {
				return nil, e
			}
			items = append(items, u)
		}
	}
	sharing, err := teamSharing(a.db)
	return M{"items": items, "totalHosts": p.HostCount, "sharing": sharing}, err
}

func teamSharing(q store.Queryer) (bool, error) {
	value, err := store.Meta(q, "team_sharing")
	return value == "1", err
}

func (a *App) setTeamSharing(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if p.Role != "Owner" || !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		Sharing *bool `json:"sharing"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if f.Sharing == nil {
		return nil, bad("请指定共享状态")
	}
	value, action := "0", "team.sharing.pause"
	if *f.Sharing {
		value, action = "1", "team.sharing.resume"
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if e := store.SetMeta(tx, "team_sharing", value); e != nil {
			return e
		}
		return a.record(tx, r, p, action, "team", "")
	})
	if err == nil {
		if !*f.Sharing {
			a.hub.pauseSharing()
		}
		a.hub.notify("access", "")
	}
	return M{"sharing": *f.Sharing}, err
}

type memberChange struct {
	Name        *string   `json:"name"`
	Email       *string   `json:"email"`
	Password    *string   `json:"password"`
	Role        *string   `json:"role"`
	GroupID     *string   `json:"groupId"`
	Status      *string   `json:"status"`
	ServerIDs   *[]string `json:"serverIds"`
	Future      *bool     `json:"includeFutureHosts"`
	Permissions *[]string `json:"permissions"`
}

func (m memberChange) merge(u *user) {
	if m.Name != nil {
		u.Name = strings.TrimSpace(*m.Name)
	}
	if m.Email != nil {
		u.Email = strings.TrimSpace(*m.Email)
	}
	if m.Role != nil {
		u.Role = *m.Role
	}
	if m.GroupID != nil {
		u.GroupID = *m.GroupID
	}
	if m.Status != nil {
		u.Status = *m.Status
	}
	if m.Future != nil {
		u.Future = *m.Future
	}
	if m.ServerIDs != nil {
		u.ServerIDs = *m.ServerIDs
	}
	if m.Permissions != nil {
		u.Permissions = *m.Permissions
	}
	if u.Future {
		u.ServerIDs = []string{}
	}
}
func manageable(p principal, u user) bool {
	if u.Role == "Owner" || u.ID == p.ID {
		return false
	}
	if p.Role == "Owner" {
		return true
	}
	if u.Future && !p.Future || slices.Contains(u.Permissions, "team:admin") {
		return false
	}
	for _, id := range u.ServerIDs {
		if !p.host(id) {
			return false
		}
	}
	for _, perm := range u.Permissions {
		if !p.can(perm) {
			return false
		}
	}
	return true
}
func validateGrant(q store.Queryer, p principal, hosts, perms, allowed []string) error {
	seen := map[string]bool{}
	for _, id := range hosts {
		if seen[id] || id == "" {
			return bad("主机重复或为空")
		}
		seen[id] = true
		if !p.host(id) {
			return forbidden
		}
		var found bool
		if err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id=?)`, id).Scan(&found); err != nil {
			return err
		}
		if !found {
			return bad("所选主机已不存在")
		}
	}
	for _, perm := range perms {
		if !slices.Contains(allowed, perm) || seen[perm] {
			return bad("权限名称无效或重复")
		}
		if !p.can(perm) {
			return forbidden
		}
		seen[perm] = true
	}
	return nil
}
func validateMember(tx *sql.Tx, p principal, u user) error {
	if !slices.Contains([]string{"Admin", "Member", "Viewer"}, u.Role) || !slices.Contains([]string{"active", "paused"}, u.Status) {
		return bad("角色或状态无效")
	}
	if !manageable(p, u) {
		return forbidden
	}
	var found bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM workgroups WHERE id=?)`, u.GroupID).Scan(&found); err != nil {
		return err
	}
	if !found {
		return bad("请选择有效工作组")
	}
	return validateGrant(tx, p, u.ServerIDs, u.Permissions, permissions)
}
func insertGrant(tx *sql.Tx, id string, hosts, perms []string, token bool) error {
	hostSQL := `INSERT INTO user_server_scopes(user_id,server_id) VALUES(?,?)`
	permSQL := `INSERT INTO user_permissions(user_id,permission) VALUES(?,?)`
	if token {
		hostSQL = `INSERT INTO token_servers(token_id,server_id) VALUES(?,?)`
		permSQL = `INSERT INTO token_permissions(token_id,permission) VALUES(?,?)`
	}
	for _, host := range hosts {
		if _, err := tx.Exec(hostSQL, id, host); err != nil {
			return err
		}
	}
	for _, perm := range perms {
		if _, err := tx.Exec(permSQL, id, perm); err != nil {
			return err
		}
	}
	return nil
}
func (a *App) addMember(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	var f memberChange
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	u := user{ID: security.ID(), Status: "active", Role: "Viewer", GroupID: p.GroupID}
	f.merge(&u)
	if f.Password == nil {
		return nil, bad("请输入初始密码")
	}
	if err := validateAccount(u.Name, u.Email, *f.Password); err != nil {
		return nil, err
	}
	hash := a.hashPassword(*f.Password)
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if err := validateMember(tx, p, u); err != nil {
			return err
		}
		res, err := tx.Exec(`INSERT INTO users(id,name,email,password,role,group_id,status,future) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING`, u.ID, u.Name, u.Email, hash, u.Role, u.GroupID, u.Status, u.Future)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return conflict("该邮箱已有账号")
		}
		if err = insertGrant(tx, u.ID, u.ServerIDs, u.Permissions, false); err != nil {
			return err
		}
		if err = a.record(tx, r, p, "member.create", u.ID, ""); err != nil {
			return err
		}
		u, err = getGrantedUser(tx, u.ID)
		return err
	})
	return u, err
}
func (a *App) editMember(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	var f memberChange
	if e := decode(r, &f); e != nil {
		return nil, e
	}
	if f.Password != nil || f.Email != nil {
		return nil, bad("权限编辑不接受登录凭据")
	}
	var u user
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var e error
		u, e = getGrantedUser(tx, param(r, "id"))
		if e != nil {
			return e
		}
		if !manageable(p, u) {
			return forbidden
		}
		f.merge(&u)
		if u.Name == "" || len(u.Name) > 192 {
			return bad("请填写成员昵称")
		}
		if e = validateMember(tx, p, u); e != nil {
			return e
		}
		if _, e = tx.Exec(`UPDATE users SET name=?,role=?,group_id=?,status=?,future=? WHERE id=?`, u.Name, u.Role, u.GroupID, u.Status, u.Future, u.ID); e != nil {
			return e
		}
		if _, e = tx.Exec(`DELETE FROM user_server_scopes WHERE user_id=?`, u.ID); e != nil {
			return e
		}
		if _, e = tx.Exec(`DELETE FROM user_permissions WHERE user_id=?`, u.ID); e != nil {
			return e
		}
		if e = insertGrant(tx, u.ID, u.ServerIDs, u.Permissions, false); e != nil {
			return e
		}
		if u.Status == "paused" {
			if _, e = tx.Exec(`DELETE FROM sessions WHERE user_id=?`, u.ID); e != nil {
				return e
			}
		}
		if e = a.record(tx, r, p, "member.update."+u.Status, u.ID, ""); e != nil {
			return e
		}
		u, e = getGrantedUser(tx, u.ID)
		return e
	})
	if err == nil {
		a.hub.notify("access", "")
	}
	return u, err
}
func (a *App) removeMember(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("team:admin") {
		return nil, forbidden
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		u, err := getGrantedUser(tx, param(r, "id"))
		if err != nil {
			return err
		}
		if !manageable(p, u) {
			return forbidden
		}
		if _, err = tx.Exec(`DELETE FROM users WHERE id=?`, u.ID); err != nil {
			return err
		}
		return a.record(tx, r, p, "member.remove", u.ID, "")
	})
	if err == nil {
		a.hub.notify("access", "")
	}
	return nil, err
}
