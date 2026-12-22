package control

import (
	"database/sql"
	"net/http"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

type tokenForm struct {
	Name      string    `json:"name"`
	Owner     string    `json:"owner"`
	OwnerID   string    `json:"ownerId,omitempty"`
	Purpose   string    `json:"purpose"`
	Task      string    `json:"task"`
	ServerIDs []string  `json:"serverIds"`
	Scopes    []string  `json:"scopes"`
	ExpiresAt time.Time `json:"expiresAt"`
}
type apiToken struct {
	tokenForm
	ID         string  `json:"id"`
	CreatedAt  string  `json:"createdAt"`
	Status     string  `json:"status"`
	HostCount  int     `json:"hostCount"`
	IssuerID   string  `json:"issuerId"`
	LastUsedAt *string `json:"lastUsedAt"`
	UseCount   int64   `json:"useCount"`
}

func (a *App) tokens(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.can("token:manage") {
		return nil, forbidden
	}
	items, err := store.List(a.db, `SELECT id,name,owner,purpose,task,expires_at,created_at,status,
 issuer,coalesce(owner_id,''),last_used_at,use_count FROM api_tokens WHERE issuer=? OR ? ORDER BY created_at DESC`, func(r *sql.Rows, t *apiToken) error {
		var expiry string
		if err := r.Scan(&t.ID, &t.Name, &t.Owner, &t.Purpose, &t.Task, &expiry, &t.CreatedAt, &t.Status, &t.IssuerID, &t.OwnerID, &t.LastUsedAt, &t.UseCount); err != nil {
			return err
		}
		date, e := time.Parse(time.RFC3339Nano, expiry)
		if e != nil {
			return e
		}
		t.ExpiresAt = date
		if t.Status != "revoked" && !date.After(time.Now()) {
			t.Status = "expired"
		}
		return nil
	}, p.ID, p.Role == "Owner")
	if err != nil {
		return nil, err
	}
	for i := range items {
		t := &items[i]
		t.ServerIDs, err = store.Strings(a.db, `SELECT server_id FROM token_servers WHERE token_id=? ORDER BY server_id`, t.ID)
		if err != nil {
			return nil, err
		}
		t.HostCount = len(t.ServerIDs)
		t.Scopes, err = store.Strings(a.db, `SELECT permission FROM token_permissions WHERE token_id=? ORDER BY permission`, t.ID)
		if err != nil {
			return nil, err
		}
	}
	return M{"items": items, "totalHosts": p.HostCount}, nil
}
func (a *App) issueToken(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("token:manage") {
		return nil, forbidden
	}
	var f tokenForm
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if len(f.ServerIDs) == 0 || len(f.Scopes) == 0 {
		return nil, bad("至少选择一台主机和一项操作")
	}
	if strings.TrimSpace(f.Name) == "" || strings.TrimSpace(f.Owner) == "" || strings.TrimSpace(f.Purpose) == "" {
		return nil, bad("名称、负责人和用途为必填项")
	}
	if !f.ExpiresAt.After(time.Now()) {
		return nil, bad("到期时间须晚于当前时间")
	}
	t := apiToken{tokenForm: f, IssuerID: p.ID, ID: security.ID(), CreatedAt: stamp(), Status: "active", HostCount: len(f.ServerIDs)}
	secret := "cvu_api_" + security.Token()
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if e := validateGrant(tx, p, t.ServerIDs, t.Scopes, apiScopes); e != nil {
			return e
		}
		if t.OwnerID != "" {
			account, e := getGrantedUser(tx, t.OwnerID)
			if e != nil {
				return e
			}
			if account.ID != p.ID && (!p.can("team:admin") || !manageable(p, account)) {
				return forbidden
			}
			t.Owner = account.Name
		} else if p.can("team:admin") {
			var matched string
			if e := tx.QueryRow(`SELECT CASE WHEN count(*)=1 THEN max(id) ELSE '' END FROM users WHERE email=? OR name=?`, t.Owner, t.Owner).Scan(&matched); e != nil {
				return e
			}
			t.OwnerID = matched
		}
		if _, e := tx.Exec(`INSERT INTO api_tokens(id,issuer,digest,name,owner,purpose,task,expires_at,created_at,owner_id)
   VALUES(?,?,?,?,?,?,?,?,?,nullif(?,''))`, t.ID, p.ID, security.Digest(secret), t.Name, t.Owner, t.Purpose, t.Task,
			t.ExpiresAt.UTC().Format(time.RFC3339Nano), t.CreatedAt, t.OwnerID); e != nil {
			return e
		}
		if e := insertGrant(tx, t.ID, t.ServerIDs, t.Scopes, true); e != nil {
			return e
		}
		return a.record(tx, r, p, "token.issue", t.ID, "")
	})
	return M{"token": t, "secret": secret}, err
}
func (a *App) updateToken(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("token:manage") {
		return nil, forbidden
	}
	id := param(r, "id")
	var f struct{ Status string }
	if r.Method == http.MethodDelete {
		f.Status = "revoked"
	} else {
		if e := decode(r, &f); e != nil {
			return nil, e
		}
		if f.Status != "paused" && f.Status != "active" {
			return nil, bad("状态只能选暂停或恢复")
		}
	}
	return nil, store.Update(a.db, func(tx *sql.Tx) error {
		res, e := tx.Exec(`UPDATE api_tokens SET status=? WHERE id=? AND (issuer=? OR ?) AND status<>'revoked' AND (?='revoked' OR julianday(expires_at)>julianday('now'))`, f.Status, id, p.ID, p.Role == "Owner", f.Status)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return conflict("令牌不可操作、已吊销或已过期")
		}
		return a.record(tx, r, p, "token."+f.Status, id, "")
	})
}
