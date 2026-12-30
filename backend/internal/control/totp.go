package control

import (
	"database/sql"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/pquerna/otp/totp"
)

var invalidCode = failure{400, "验证码无效或已使用", "invalid_code"}

func (a *App) confirmPassword(p principal, password string) error {
	_, err := a.verifiedPasswordHash(p, password)
	return err
}
func (a *App) verifiedPasswordHash(p principal, password string) (string, error) {
	if !p.interactive() {
		return "", forbidden
	}
	var hash string
	if err := a.db.QueryRow(`SELECT password FROM users WHERE id=?`, p.ID).Scan(&hash); err != nil {
		return "", err
	}
	if !a.passwordOK(password, hash) {
		return "", failure{400, "当前密码错误", "credentials"}
	}
	return hash, nil
}
func (a *App) beginTOTP(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	var f struct{ Password string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if err := a.confirmPassword(p, f.Password); err != nil {
		return nil, err
	}
	key, err := totp.Generate(totp.GenerateOpts{Issuer: "ChenVPSUnion", AccountName: p.Email, SecretSize: 20})
	if err != nil {
		return nil, err
	}
	result, err := a.db.Exec(`UPDATE users SET pending_totp=?,pending_until=? WHERE id=? AND totp IS NULL`, a.vault.Seal("totp:"+p.ID, key.Secret()), time.Now().Add(10*time.Minute).Unix(), p.ID)
	if err != nil {
		return nil, err
	}
	if n, _ := result.RowsAffected(); n != 1 {
		return nil, conflict("两步验证已开启")
	}
	return M{"secret": key.Secret(), "uri": key.URL()}, nil
}
func (a *App) validStep(id string, box []byte, code string, last int64) (int64, error) {
	key, err := a.vault.Open("totp:"+id, box)
	if err != nil {
		return -1, err
	}
	now := time.Now().Unix() / 30
	for _, step := range []int64{now, now - 1, now + 1} {
		if step <= last {
			continue
		}
		expected, e := totp.GenerateCode(key, time.Unix(step*30, 0))
		if e != nil {
			return -1, e
		}
		if security.Equal(expected, strings.TrimSpace(code)) {
			return step, nil
		}
	}
	return -1, invalidCode
}
func (a *App) enableTOTP(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct{ Code string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	codes := make([]string, 10)
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var box []byte
		err := tx.QueryRow(`SELECT pending_totp FROM users WHERE id=? AND totp IS NULL AND pending_until>?`, p.ID, time.Now().Unix()).Scan(&box)
		if err == sql.ErrNoRows {
			return conflict("请重新生成密钥")
		}
		if err != nil {
			return err
		}
		step, err := a.validStep(p.ID, box, f.Code, -1)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(`UPDATE users SET totp=pending_totp,pending_totp=NULL,pending_until=NULL,last_step=?,two_factor_enabled=1,two_factor_since=CASE WHEN two_factor_since='' THEN ? ELSE two_factor_since END WHERE id=?`, step, stamp(), p.ID); err != nil {
			return err
		}
		if _, err = tx.Exec(`DELETE FROM recovery_codes WHERE user_id=?`, p.ID); err != nil {
			return err
		}
		for i := range codes {
			digits := fmt.Sprintf("%08d", randIntRange(0, 99999999))
			codes[i] = digits[:4] + " " + digits[4:]
			if _, err = tx.Exec(`INSERT INTO recovery_codes(user_id,hash) VALUES(?,?)`, p.ID, security.Digest(digits)); err != nil {
				return err
			}
		}
		return a.record(tx, r, p, "totp.enable", p.ID, "")
	})
	if err == nil {
		_, _, _ = a.ensureOfflineSeed(p.ID)
	}
	return M{"backupCodes": codes}, err
}
func (a *App) consumeCode(tx *sql.Tx, id, code string) error {
	clean := strings.ReplaceAll(strings.ReplaceAll(strings.ToUpper(strings.TrimSpace(code)), "-", ""), " ", "")
	if len(clean) == 16 || len(clean) == 8 {
		res, err := tx.Exec(`DELETE FROM recovery_codes WHERE user_id=? AND hash=?`, id, security.Digest(clean))
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return nil
		}
		return invalidCode
	}
	if len(clean) == 10 {
		return a.verifyOfflineCode(tx, id, clean)
	}
	var box []byte
	var last int64
	if err := tx.QueryRow(`SELECT totp,last_step FROM users WHERE id=? AND totp IS NOT NULL`, id).Scan(&box, &last); err != nil {
		if err == sql.ErrNoRows {
			return invalidCode
		}
		return err
	}
	step, err := a.validStep(id, box, clean, last)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`UPDATE users SET last_step=? WHERE id=?`, step, id)
	return err
}
func (a *App) disableTOTP(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	var f struct{ Password, Code string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if err := a.confirmPassword(p, f.Password); err != nil {
		return nil, err
	}
	return nil, store.Update(a.db, func(tx *sql.Tx) error {
		if err := a.consumeCode(tx, p.ID, f.Code); err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE users SET totp=NULL,pending_totp=NULL,pending_until=NULL,last_step=-1 WHERE id=?`, p.ID); err != nil {
			return err
		}
		var pkCount, emailEn int
		_ = tx.QueryRow(`SELECT count(*) FROM passkeys WHERE user_id=?`, p.ID).Scan(&pkCount)
		_ = tx.QueryRow(`SELECT email_2fa_enabled FROM users WHERE id=?`, p.ID).Scan(&emailEn)
		if pkCount == 0 && emailEn == 0 {
			if _, err := tx.Exec(`UPDATE users SET two_factor_enabled=0,two_factor_since='' WHERE id=?`, p.ID); err != nil {
				return err
			}
			if _, err := tx.Exec(`DELETE FROM recovery_codes WHERE user_id=?`, p.ID); err != nil {
				return err
			}
		}
		return a.record(tx, r, p, "totp.disable", p.ID, "")
	})
}
