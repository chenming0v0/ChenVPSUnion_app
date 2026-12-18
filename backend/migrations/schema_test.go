package migrations

import (
	"database/sql"
	_ "modernc.org/sqlite"
	"testing"
)

func TestUpgradeKeepsExistingToken(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	initial, err := scripts.ReadFile("001.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(string(initial)); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`PRAGMA user_version=1;
  INSERT INTO workgroups VALUES('g','核心');
  INSERT INTO users(id,name,email,password,role,group_id) VALUES('u','成员','member@example.org','fixture','Member','g');
  INSERT INTO api_tokens(id,issuer,digest,name,owner,purpose,task,expires_at,created_at)
  VALUES('t','u','digest','巡检','member@example.org','设备状态','巡检任务','2030-01-01','2026-01-01');`); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err = Apply(db); err != nil {
			t.Fatal(err)
		}
	}
	var owner, digest, status string
	var count int
	if err = db.QueryRow(`SELECT owner_id,digest,status,use_count FROM api_tokens WHERE id='t'`).Scan(&owner, &digest, &status, &count); err != nil {
		t.Fatal(err)
	}
	if owner != "u" || digest != "digest" || status != "active" || count != 0 {
		t.Fatal("升级后已有令牌状态不一致")
	}
}
