package store

import (
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/migrations"
	_ "modernc.org/sqlite"
)

type Queryer interface {
	QueryRow(string, ...any) *sql.Row
	Query(string, ...any) (*sql.Rows, error)
	Exec(string, ...any) (sql.Result, error)
}

func Open(dir string) (*sql.DB, error) {
	file := filepath.ToSlash(filepath.Join(dir, "cvu.db"))
	if strings.ContainsAny(file, "?#") {
		return nil, fmt.Errorf("数据库目录含 URI 保留字符")
	}
	db, err := sql.Open("sqlite", file+"?_pragma=busy_timeout(10000)&_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	// 所有写事务共用连接，游标、权限和审计在同一次提交生效。
	db.SetMaxOpenConns(1)
	if err = migrations.Apply(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func Update(db *sql.DB, fn func(*sql.Tx) error) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func List[T any](q Queryer, query string, scan func(*sql.Rows, *T) error, args ...any) ([]T, error) {
	rows, err := q.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []T{}
	for rows.Next() {
		var value T
		if err = scan(rows, &value); err != nil {
			return nil, err
		}
		result = append(result, value)
	}
	return result, rows.Err()
}

func Strings(q Queryer, query string, args ...any) ([]string, error) {
	return List(q, query, func(r *sql.Rows, s *string) error { return r.Scan(s) }, args...)
}

func Meta(q Queryer, key string) (string, error) {
	var value string
	err := q.QueryRow(`SELECT value FROM system_meta WHERE key=?`, key).Scan(&value)
	return value, err
}

func SetMeta(q Queryer, key, value string) error {
	_, err := q.Exec(`INSERT INTO system_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value)
	return err
}
