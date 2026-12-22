package control

import (
	"database/sql"
	"errors"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"unicode/utf8"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

type setupForm struct {
	Workgroup  string `json:"workgroup"`
	SetupToken string `json:"setupToken"`
	Name       string `json:"name"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	Title      string `json:"siteTitle"`
	Client     string `json:"client"`
}

func validateAccount(name, email, password string) error {
	if err := validateAccountEmail(email); err != nil {
		return err
	}
	if err := validateAccountName(name); err != nil {
		return err
	}
	return validateAccountPassword(password)
}
func validateAccountEmail(email string) error {
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email || len(email) > 254 {
		return bad("邮箱格式有误")
	}
	return nil
}
func validateAccountName(name string) error {
	if strings.TrimSpace(name) == "" || utf8.RuneCountInString(name) > 64 {
		return bad("昵称长度应为 1 到 64 个字符")
	}
	return nil
}
func validateAccountPassword(password string) error {
	if utf8.RuneCountInString(strings.TrimSpace(password)) < 12 || len(password) > 512 {
		return bad("密码至少 12 个字符，最多 512 字节")
	}
	return nil
}
func initialized(q store.Queryer) (bool, error) {
	var yes bool
	err := q.QueryRow(`SELECT EXISTS(SELECT 1 FROM users) OR (SELECT value FROM system_meta WHERE key='initialized')='1'`).Scan(&yes)
	return yes, err
}
func (a *App) initialize() error {
	ready, err := initialized(a.db)
	if err != nil {
		return err
	}
	// 启动时验证主密钥，避免换错密钥后继续写入不可恢复的混合密文。
	check, err := store.Meta(a.db, "key_check")
	if errors.Is(err, sql.ErrNoRows) {
		err = store.SetMeta(a.db, "key_check", string(a.vault.Seal("key_check", "cvu")))
	} else if err == nil {
		if value, e := a.vault.Open("key_check", []byte(check)); e != nil || value != "cvu" {
			return errors.New("主密钥与数据库不匹配")
		}
	}
	if err != nil || ready {
		return err
	}
	if a.cfg.AdminEmail != "" || a.cfg.AdminPassword != "" {
		f := setupForm{Name: "Owner", Email: strings.TrimSpace(a.cfg.AdminEmail), Password: a.cfg.AdminPassword}
		if err = validateAccount(f.Name, f.Email, f.Password); err != nil {
			return err
		}
		r, _ := http.NewRequest("POST", "http://localhost/", nil)
		r.RemoteAddr = "127.0.0.1:0"
		hash := security.Password(f.Password)
		return store.Update(a.db, func(tx *sql.Tx) error { _, e := a.createOwner(tx, r, f, hash, true); return e })
	}
	token := a.cfg.SetupToken
	if token == "" {
		token = security.Token()
		log.Printf("首次建号 Setup Token（本次启动有效） %s", token)
	}
	if len(token) < 16 {
		return errors.New("CVU_SETUP_TOKEN 至少 16 个字符")
	}
	return store.SetMeta(a.db, "setup_token_hash", security.Digest(token))
}
func (a *App) status(_ http.ResponseWriter, _ *http.Request, _ principal) (any, error) {
	ok, err := initialized(a.db)
	return M{"initialized": ok}, err
}
func checkSetup(q store.Queryer, token string, auto bool) error {
	ready, err := initialized(q)
	if err != nil {
		return err
	}
	if ready {
		return conflict("站点已经初始化")
	}
	if !auto {
		hash, e := store.Meta(q, "setup_token_hash")
		if e != nil {
			return e
		}
		if !security.Equal(hash, security.Digest(token)) {
			return failure{403, "初始化令牌无效", "setup_token"}
		}
	}
	return nil
}
func (a *App) createOwner(tx *sql.Tx, r *http.Request, f setupForm, hash string, auto bool) (principal, error) {
	if err := checkSetup(tx, f.SetupToken, auto); err != nil {
		return principal{}, err
	}
	group, id := security.ID(), security.ID()
	f.Workgroup = strings.TrimSpace(f.Workgroup)
	if f.Workgroup == "" {
		f.Workgroup = "辰林核心运维组"
	}
	if len(f.Workgroup) > 192 {
		return principal{}, bad("工作组名称过长")
	}
	if _, err := tx.Exec(`INSERT INTO workgroups(id,name) VALUES(?,?)`, group, f.Workgroup); err != nil {
		return principal{}, err
	}
	if _, err := tx.Exec(`INSERT INTO users(id,name,email,password,role,group_id,future) VALUES(?,?,?,?,'Owner',?,1)`, id, f.Name, f.Email, hash, group); err != nil {
		return principal{}, err
	}
	if _, err := tx.Exec(`DELETE FROM system_meta WHERE key='setup_token_hash'`); err != nil {
		return principal{}, err
	}
	if err := store.SetMeta(tx, "initialized", "1"); err != nil {
		return principal{}, err
	}
	if f.Title != "" {
		if err := store.SetMeta(tx, "site_title", f.Title); err != nil {
			return principal{}, err
		}
	}
	u, err := getUser(tx, id)
	if err != nil {
		return principal{}, err
	}
	p := principal{user: u}
	return p, a.record(tx, r, p, "setup.init", id, "")
}
func (a *App) initOwner(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	if ready, err := initialized(a.db); err != nil {
		return nil, err
	} else if ready {
		return nil, conflict("站点已经初始化")
	}
	var f setupForm
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	f.Email = strings.TrimSpace(f.Email)
	f.Name = strings.TrimSpace(f.Name)
	f.Title = strings.TrimSpace(f.Title)
	if err := checkSetup(a.db, f.SetupToken, false); err != nil {
		return nil, err
	}
	if err := validateAccount(f.Name, f.Email, f.Password); err != nil {
		return nil, err
	}
	if utf8.RuneCountInString(f.Title) > 80 {
		return nil, bad("站点标题最多 80 字符")
	}
	hash := a.hashPassword(f.Password)
	var out sessionResponse
	err := store.Update(a.db, func(tx *sql.Tx) error {
		p, e := a.createOwner(tx, r, f, hash, false)
		if e != nil {
			return e
		}
		out, e = a.newSession(tx, r, p.user, f.Client == "android")
		return e
	})
	return a.finishSession(w, r, out, err)
}
