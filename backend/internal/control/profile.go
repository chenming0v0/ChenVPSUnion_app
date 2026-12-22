package control

import (
	"bytes"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"image/jpeg"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

// Only interactive session responses include private contact information, never team listings.
type sessionUser struct {
	user
	profileDetails
}
type profileDetails struct {
	Phone       string `json:"phone,omitempty"`
	BackupEmail string `json:"backupEmail,omitempty"`
	Avatar      string `json:"avatar,omitempty"`
	Timezone    string `json:"timezone,omitempty"`
	Language    string `json:"language,omitempty"`
}

func (a *App) privateProfile(q store.Queryer, id string) (profileDetails, error) {
	var d profileDetails
	var box []byte
	if err := q.QueryRow(`SELECT profile_enc FROM users WHERE id=?`, id).Scan(&box); err != nil || box == nil {
		return d, err
	}
	raw, err := a.vault.Open("profile:"+id, box)
	if err != nil {
		return d, err
	}
	err = json.Unmarshal([]byte(raw), &d)
	return d, err
}

var phoneFormat = regexp.MustCompile(`^\+?[0-9 ()-]{6,32}$`)

func validAvatar(value string) bool {
	raw, ok := strings.CutPrefix(value, "data:image/jpeg;base64,")
	if !ok || len(value) > 48<<10 {
		return false
	}
	data, err := base64.StdEncoding.Strict().DecodeString(raw)
	if err != nil {
		return false
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width > 1024 || cfg.Height > 1024 {
		return false
	}
	_, err = jpeg.Decode(bytes.NewReader(data))
	return err == nil
}
func (d *profileDetails) change(key, value string) error {
	switch key {
	case "phone":
		digits := strings.NewReplacer("+", "", " ", "", "-", "", "(", "", ")", "").Replace(value)
		if value != "" && (!phoneFormat.MatchString(value) || len(digits) < 6 || len(digits) > 20) {
			return bad("手机号格式有误")
		}
		d.Phone = value
	case "backupEmail":
		if value != "" {
			if err := validateAccountEmail(value); err != nil {
				return err
			}
		}
		d.BackupEmail = value
	case "avatar":
		if value != "" && !validAvatar(value) {
			return bad("请使用不超过 48 KiB、1024×1024 的 JPEG 头像")
		}
		d.Avatar = value
	case "timezone":
		switch value {
		case "UTC", "Asia/Shanghai", "Asia/Hong_Kong", "Asia/Tokyo", "Asia/Singapore", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney":
			d.Timezone = value
		default:
			return bad("不支持该时区")
		}
	case "language":
		switch value {
		case "zh-CN", "zh-TW", "en-US":
			d.Language = value
		default:
			return bad("不支持该语言")
		}
	default:
		return bad("不支持该资料字段")
	}
	return nil
}

func (a *App) updateProfile(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var form map[string]*string
	if err := decode(r, &form); err != nil {
		return nil, err
	}
	var key, value, password, code, verifiedHash string
	for field, v := range form {
		if v == nil {
			return nil, bad("资料字段不能为空值")
		}
		switch field {
		case "password":
			password = *v
		case "code":
			code = *v
		default:
			if key != "" || field == "" {
				return nil, bad("一次只能修改一项资料")
			}
			key, value = field, *v
		}
	}
	if key == "" {
		return nil, bad("请选择要修改的资料")
	}
	if key != "newPassword" {
		value = strings.TrimSpace(value)
	}
	sensitive := key == "email" || key == "newPassword"
	if sensitive {
		if !a.limits.allow("profile/"+p.ID, 0.25, 15) {
			return nil, busy
		}
		var err error
		verifiedHash, err = a.verifiedPasswordHash(p, password)
		if err != nil {
			return nil, err
		}
		if key == "newPassword" {
			if err := validateAccountPassword(value); err != nil {
				return nil, err
			}
			if value == password {
				return nil, bad("新密码不能与当前密码相同")
			}
			value = a.hashPassword(value)
		} else if err := validateAccountEmail(value); err != nil {
			return nil, err
		}
	}
	var out sessionResponse
	err := store.Update(a.db, func(tx *sql.Tx) error {
		// A concurrent credential change can revoke this session while hashing.
		var active bool
		if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM sessions WHERE id=? AND user_id=? AND digest=? AND expires>?)`, p.Session, p.ID, p.Digest, time.Now().Unix()).Scan(&active); err != nil {
			return err
		}
		if !active {
			return unauthorized
		}
		u, err := getUser(tx, p.ID)
		if err != nil {
			return err
		}
		if u.Status != "active" {
			return unauthorized
		}
		if sensitive {
			var current bool
			if err = tx.QueryRow(`SELECT password=? FROM users WHERE id=?`, verifiedHash, p.ID).Scan(&current); err != nil {
				return err
			}
			if !current {
				return conflict("密码已变更，请重新确认")
			}
			if u.TwoFactor {
				if code == "" {
					return failure{400, "请输入动态验证码或备用码", "totp_required"}
				}
				if err = a.consumeCode(tx, p.ID, code); err != nil {
					return err
				}
			}
			if _, err = tx.Exec(`DELETE FROM sessions WHERE user_id=? AND id<>?`, p.ID, p.Session); err != nil {
				return err
			}
		}
		switch key {
		case "name":
			if err = validateAccountName(value); err != nil {
				return err
			}
			_, err = tx.Exec(`UPDATE users SET name=? WHERE id=?`, value, p.ID)
			u.Name = value
		case "email":
			var used bool
			if err = tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM users WHERE email=? AND id<>?)`, value, p.ID).Scan(&used); err != nil {
				return err
			}
			if used {
				return conflict("邮箱已被使用")
			}
			_, err = tx.Exec(`UPDATE users SET email=?,pending_totp=NULL,pending_until=NULL WHERE id=?`, value, p.ID)
			u.Email = value
		case "newPassword":
			_, err = tx.Exec(`UPDATE users SET password=?,pending_totp=NULL,pending_until=NULL WHERE id=?`, value, p.ID)
		default:
			details, e := a.privateProfile(tx, p.ID)
			if e != nil {
				return e
			}
			if e = details.change(key, value); e != nil {
				return e
			}
			raw, e := json.Marshal(details)
			if e != nil {
				return e
			}
			_, err = tx.Exec(`UPDATE users SET profile_enc=? WHERE id=?`, a.vault.Seal("profile:"+p.ID, string(raw)), p.ID)
		}
		if err != nil {
			return err
		}
		if err = a.record(tx, r, p, "profile."+key, p.ID, ""); err != nil {
			return err
		}
		out, err = a.sessionInfo(tx, u)
		return err
	})
	if err == nil && sensitive {
		a.hub.notify("access", "")
	}
	return out, err
}
