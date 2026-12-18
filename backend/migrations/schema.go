package migrations

import (
	"database/sql"
	"embed"
	"fmt"
)

//go:embed *.sql
var scripts embed.FS

func Apply(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err = tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	entries, err := scripts.ReadDir(".")
	if err != nil {
		return err
	}
	if version > len(entries) {
		return fmt.Errorf("数据库版本 %d 高于当前程序版本", version)
	}
	for _, entry := range entries[version:] {
		sqlText, e := scripts.ReadFile(entry.Name())
		if e != nil {
			return e
		}
		if _, e = tx.Exec(string(sqlText)); e != nil {
			return fmt.Errorf("迁移 %s 失败: %w", entry.Name(), e)
		}
		version++
		if _, e = tx.Exec(fmt.Sprintf("PRAGMA user_version=%d", version)); e != nil {
			return e
		}
	}
	return tx.Commit()
}
