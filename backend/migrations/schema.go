package migrations

import (
	"database/sql"
	_ "embed"
	"fmt"
)

//go:embed 001.sql
var initial string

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
	switch version {
	case 0:
		if _, err = tx.Exec(initial); err != nil {
			return err
		}
		if _, err = tx.Exec("PRAGMA user_version=1"); err != nil {
			return err
		}
	case 1:
	default:
		return fmt.Errorf("数据库版本 %d 高于当前程序版本", version)
	}
	return tx.Commit()
}
