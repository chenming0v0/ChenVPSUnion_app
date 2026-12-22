package control

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

type note struct {
	ID        string  `json:"id"`
	ServerID  string  `json:"serverId"`
	Title     string  `json:"title"`
	Content   string  `json:"content"`
	Category  string  `json:"category"`
	Pinned    bool    `json:"pinned"`
	Version   int     `json:"version"`
	UpdatedAt string  `json:"updatedAt"`
	DeletedAt *string `json:"deletedAt,omitempty"`
}

func (a *App) loadNotes(q store.Queryer, p principal, host string, since int64, deleted bool) ([]note, error) {
	if !p.can("notes:read") || host != "" && !p.host(host) {
		return nil, forbidden
	}
	hosts, err := json.Marshal(p.ServerIDs)
	if err != nil {
		return nil, err
	}
	return store.List(q, `SELECT id,server_id,title,content_enc,category,pinned,version,updated_at,deleted_at FROM notes
 WHERE (? OR server_id IN (SELECT value FROM json_each(?))) AND (?='' OR server_id=?) AND cursor>? AND (? OR deleted_at IS NULL)
 ORDER BY pinned DESC,cursor DESC`, func(rows *sql.Rows, n *note) error {
		var box []byte
		if err := rows.Scan(&n.ID, &n.ServerID, &n.Title, &box, &n.Category, &n.Pinned, &n.Version, &n.UpdatedAt, &n.DeletedAt); err != nil {
			return err
		}
		if n.DeletedAt != nil {
			return nil
		}
		plain, err := a.vault.Open("notes:"+n.ID, box)
		if err != nil {
			return err
		}
		n.Content = plain
		return nil
	}, p.Future, string(hosts), host, host, since, deleted)
}
func cursorValue(s string) (int64, error) {
	if s == "" {
		return 0, nil
	}
	v, e := strconv.ParseInt(s, 10, 64)
	if e != nil || v < 0 {
		return 0, bad("游标格式无效")
	}
	return v, nil
}
func (a *App) notes(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	q := r.URL.Query()
	since, e := cursorValue(q.Get("updated_since"))
	if e != nil {
		return nil, e
	}
	return a.loadNotes(a.db, p, q.Get("serverId"), since, q.Has("updated_since"))
}
func (a *App) snapshot(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	since, err := cursorValue(r.URL.Query().Get("since"))
	if err != nil {
		return nil, err
	}
	var cursor int64
	var items []note
	err = store.Update(a.db, func(tx *sql.Tx) error {
		if e := tx.QueryRow(`SELECT value FROM system_meta WHERE key='cursor'`).Scan(&cursor); e != nil {
			return e
		}
		if since > cursor {
			return conflict("游标已失效，请重新同步")
		}
		var e error
		items, e = a.loadNotes(tx, p, "", since, true)
		return e
	})
	return M{"items": items, "cursor": cursor}, err
}
func nextCursor(tx *sql.Tx) (int64, error) {
	var cursor int64
	err := tx.QueryRow(`UPDATE system_meta SET value=CAST(value AS INTEGER)+1 WHERE key='cursor' RETURNING value`).Scan(&cursor)
	return cursor, err
}
func (a *App) insertNote(tx *sql.Tx, n *note, cursor int64) error {
	n.ID = security.ID()
	n.Version = 1
	_, err := tx.Exec(`INSERT INTO notes(id,server_id,title,content_enc,category,pinned,updated_at,cursor) VALUES(?,?,?,?,?,?,?,?)`, n.ID, n.ServerID, n.Title, a.vault.Seal("notes:"+n.ID, n.Content), n.Category, n.Pinned, n.UpdatedAt, cursor)
	return err
}

func (a *App) writeNote(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.can("notes:all") {
		return nil, forbidden
	}
	var n note
	deleting := r.Method == http.MethodDelete
	if deleting {
		v, e := strconv.Atoi(r.URL.Query().Get("version"))
		if e != nil || v < 1 {
			return nil, bad("删除需要当前版本号")
		}
		n.Version = v
	} else {
		if e := decode(r, &n); e != nil {
			return nil, e
		}
		n.Title = strings.TrimSpace(n.Title)
		if n.Title == "" || len(n.Title) > 512 || len(n.Content) > 1<<20 {
			return nil, bad("请检查标题和正文长度")
		}
		if !p.host(n.ServerID) {
			return nil, forbidden
		}
	}
	n.ID = param(r, "id")
	n.UpdatedAt = stamp()
	n.DeletedAt = nil
	err := store.Update(a.db, func(tx *sql.Tx) error {
		cursor, e := nextCursor(tx)
		if e != nil {
			return e
		}
		action := "note.create"
		if r.Method == http.MethodPost {
			var found bool
			if e = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id=?)`, n.ServerID).Scan(&found); e != nil {
				return e
			}
			if !found {
				return missing
			}
			e = a.insertNote(tx, &n, cursor)
		} else {
			var host string
			var version int
			if e = tx.QueryRow(`SELECT server_id,version FROM notes WHERE id=? AND deleted_at IS NULL`, n.ID).Scan(&host, &version); e != nil {
				return e
			}
			if !p.host(host) {
				return forbidden
			}
			if n.Version != version {
				return conflict("备忘已被更新，请刷新后重试")
			}
			n.Version++
			if deleting {
				action = "note.delete"
				n.ServerID = host
				n.DeletedAt = &n.UpdatedAt
				_, e = tx.Exec(`UPDATE notes SET title='',content_enc=x'',category='',pinned=0,version=?,updated_at=?,deleted_at=?,cursor=? WHERE id=?`, n.Version, n.UpdatedAt, n.UpdatedAt, cursor, n.ID)
			} else {
				if host != n.ServerID {
					return bad("不能跨主机修改备忘")
				}
				action = "note.update"
				_, e = tx.Exec(`UPDATE notes SET title=?,content_enc=?,category=?,pinned=?,version=?,updated_at=?,cursor=? WHERE id=?`, n.Title, a.vault.Seal("notes:"+n.ID, n.Content), n.Category, n.Pinned, n.Version, n.UpdatedAt, cursor, n.ID)
			}
		}
		if e != nil {
			return e
		}
		return a.record(tx, r, p, action, n.ID, n.ServerID)
	})
	if err == nil {
		a.hub.notify("notes", n.ServerID)
	}
	return n, err
}
