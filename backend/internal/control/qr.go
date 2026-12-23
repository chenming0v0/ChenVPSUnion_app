package control

import (
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

const qrTTL = 2 * time.Minute
const qrPayloadPrefix = "cvu-qr:"

func normalizeQRToken(raw string) string {
	s := strings.TrimSpace(raw)
	if after, ok := strings.CutPrefix(s, qrPayloadPrefix); ok {
		return strings.TrimSpace(after)
	}
	return s
}

func friendlyDevice(ua string) string {
	low := strings.ToLower(ua)
	osName := "桌面设备"
	switch {
	case strings.Contains(low, "android"):
		osName = "Android 手机"
	case strings.Contains(low, "iphone"):
		osName = "iPhone"
	case strings.Contains(low, "ipad"):
		osName = "iPad"
	case strings.Contains(low, "windows nt 10"), strings.Contains(low, "windows nt 11"):
		osName = "Windows"
	case strings.Contains(low, "windows"):
		osName = "Windows"
	case strings.Contains(low, "macintosh"), strings.Contains(low, "mac os x"):
		osName = "macOS"
	case strings.Contains(low, "linux"):
		osName = "Linux"
	}
	client := "浏览器"
	switch {
	case strings.Contains(low, "edg/"):
		client = "Edge"
	case strings.Contains(low, "firefox/"):
		client = "Firefox"
	case strings.Contains(low, "chrome/"):
		client = "Chrome"
	case strings.Contains(low, "safari/"):
		client = "Safari"
	case strings.Contains(low, "android"):
		client = "辰林APP"
	}
	if strings.Contains(low, "android") && strings.Contains(low, "wv") {
		return "Android（辰林APP）"
	}
	return osName + " · " + client
}

func (a *App) qrCreate(_ http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		Remember *bool `json:"remember"`
	}
	if r.ContentLength > 0 {
		if err := decode(r, &f); err != nil {
			return nil, err
		}
	}
	var users int
	if err := a.db.QueryRow(`SELECT count(*) FROM users`).Scan(&users); err != nil {
		return nil, err
	}
	if users == 0 {
		return nil, conflict("系统尚未初始化，请先创建所有者账号")
	}
	remember := 1
	if f.Remember != nil && !*f.Remember {
		remember = 0
	}
	rawToken := security.Token()
	pollSecret := security.Token()
	code := strings.ToUpper(hex.EncodeToString(security.Random(3)))
	now := time.Now().Unix()
	expiresAt := now + int64(qrTTL.Seconds())
	device := shorten(r.UserAgent(), 240)
	ip := a.clientIP(r)
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(`DELETE FROM qr_login_sessions WHERE expires_at<=?`, now); e != nil {
			return e
		}
		_, e := tx.Exec(
			`INSERT INTO qr_login_sessions(digest,secret_digest,code,state,remember,created_at,expires_at,device,ip) VALUES(?,?,?,'waiting',?,?,?,?,?)`,
			security.Digest(rawToken), security.Digest(pollSecret), code, remember, now, expiresAt, device, ip,
		)
		return e
	})
	if err != nil {
		return nil, err
	}
	return M{
		"token":     rawToken,
		"secret":    pollSecret,
		"code":      code,
		"qrPayload": qrPayloadPrefix + rawToken,
		"expiresIn": int(qrTTL.Seconds()),
		"expiresAt": expiresAt,
	}, nil
}

func (a *App) qrPoll(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		Token    string `json:"token"`
		Secret   string `json:"secret"`
		Client   string `json:"client"`
		Remember *bool  `json:"remember"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	rawToken := normalizeQRToken(f.Token)
	if rawToken == "" || f.Secret == "" {
		return M{"status": "expired", "expiresIn": 0}, nil
	}
	digest := security.Digest(rawToken)
	secretDigest := security.Digest(f.Secret)
	now := time.Now().Unix()

	var storedSecret, state, scannerDevice string
	var userID sql.NullString
	var remember int
	var expiresAt int64
	err := a.db.QueryRow(
		`SELECT secret_digest,state,user_id,remember,expires_at,scanner_device FROM qr_login_sessions WHERE digest=?`,
		digest,
	).Scan(&storedSecret, &state, &userID, &remember, &expiresAt, &scannerDevice)
	if errors.Is(err, sql.ErrNoRows) || !security.Equal(storedSecret, secretDigest) {
		return M{"status": "expired", "expiresIn": 0}, nil
	}
	if err != nil {
		return nil, err
	}
	remaining := int(expiresAt - now)
	if remaining <= 0 {
		return M{"status": "expired", "expiresIn": 0}, nil
	}
	switch state {
	case "waiting":
		return M{"status": "waiting", "expiresIn": remaining}, nil
	case "scanned":
		return M{"status": "scanned", "expiresIn": remaining, "scannerDevice": scannerDevice}, nil
	case "rejected":
		return M{"status": "rejected", "expiresIn": 0}, nil
	case "consumed":
		return M{"status": "expired", "expiresIn": 0}, nil
	case "confirmed":
		if !userID.Valid || userID.String == "" {
			return M{"status": "expired", "expiresIn": 0}, nil
		}
		var out sessionResponse
		var consumed bool
		err = store.Update(a.db, func(tx *sql.Tx) error {
			res, e := tx.Exec(
				`UPDATE qr_login_sessions SET state='consumed' WHERE digest=? AND secret_digest=? AND state='confirmed' AND expires_at>?`,
				digest, storedSecret, now,
			)
			if e != nil {
				return e
			}
			affected, e := res.RowsAffected()
			if e != nil {
				return e
			}
			if affected != 1 {
				return nil
			}
			u, e := getUser(tx, userID.String)
			if e != nil || u.Status != "active" {
				return unauthorized
			}
			keepSession := remember != 0
			if f.Remember != nil && !*f.Remember {
				keepSession = false
			}
			out, e = a.newSessionWithRemember(tx, r, u, f.Client == "android", keepSession)
			if e != nil {
				return e
			}
			consumed = true
			return a.record(tx, r, principal{user: u}, "auth.login", u.ID, "")
		})
		if err != nil {
			return nil, err
		}
		if !consumed {
			return M{"status": "expired", "expiresIn": 0}, nil
		}
		if out.cookie != "" {
			a.setCookieWithAge(w, r, out.cookie, out.cookieMaxAge)
		}
		return M{"status": "confirmed", "session": out}, nil
	default:
		return M{"status": "expired", "expiresIn": 0}, nil
	}
}

func (a *App) qrScan(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		Token string `json:"token"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	rawToken := normalizeQRToken(f.Token)
	if rawToken == "" {
		return nil, bad("请提供有效的登录二维码")
	}
	digest := security.Digest(rawToken)
	now := time.Now().Unix()
	scanner := shorten(friendlyDevice(r.UserAgent()), 120)

	var code, device, ip string
	var createdAt, expiresAt int64
	var remember int
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var state string
		var uid sql.NullString
		e := tx.QueryRow(
			`SELECT code,state,user_id,remember,created_at,expires_at,device,ip FROM qr_login_sessions WHERE digest=?`,
			digest,
		).Scan(&code, &state, &uid, &remember, &createdAt, &expiresAt, &device, &ip)
		if errors.Is(e, sql.ErrNoRows) || expiresAt <= now {
			return failure{410, "二维码已过期，请刷新后重试", "qr_expired"}
		}
		if e != nil {
			return e
		}
		if state == "waiting" {
			_, e = tx.Exec(
				`UPDATE qr_login_sessions SET state='scanned',user_id=?,scanner_device=? WHERE digest=? AND state='waiting'`,
				p.ID, scanner, digest,
			)
			return e
		}
		if state == "scanned" && uid.Valid && uid.String == p.ID {
			return nil
		}
		return failure{409, "二维码已被使用或失效，请刷新二维码", "qr_used"}
	})
	if err != nil {
		return nil, err
	}
	return M{
		"status":    "scanned",
		"code":      code,
		"device":    friendlyDevice(device),
		"rawDevice": device,
		"ip":        ip,
		"createdAt": time.Unix(createdAt, 0).UTC().Format(time.RFC3339),
		"expiresIn": max(0, int(expiresAt-now)),
		"remember":  remember != 0,
	}, nil
}

func (a *App) qrConfirm(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		Token    string `json:"token"`
		Approve  bool   `json:"approve"`
		Remember *bool  `json:"remember"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	rawToken := normalizeQRToken(f.Token)
	if rawToken == "" {
		return nil, bad("请提供有效的登录二维码")
	}
	digest := security.Digest(rawToken)
	now := time.Now().Unix()
	nextState := "rejected"
	if f.Approve {
		nextState = "confirmed"
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var state string
		var uid sql.NullString
		var expiresAt int64
		var remember int
		e := tx.QueryRow(
			`SELECT state,user_id,expires_at,remember FROM qr_login_sessions WHERE digest=?`,
			digest,
		).Scan(&state, &uid, &expiresAt, &remember)
		if errors.Is(e, sql.ErrNoRows) || expiresAt <= now {
			return failure{410, "二维码已过期，请重新扫码", "qr_expired"}
		}
		if e != nil {
			return e
		}
		if state != "scanned" || !uid.Valid || uid.String != p.ID {
			return failure{409, "扫码请求状态已变化，请重新扫码", "qr_invalid"}
		}
		if f.Remember != nil {
			if *f.Remember {
				remember = 1
			} else {
				remember = 0
			}
		}
		_, e = tx.Exec(
			`UPDATE qr_login_sessions SET state=?,remember=? WHERE digest=? AND state='scanned' AND user_id=?`,
			nextState, remember, digest, p.ID,
		)
		return e
	})
	if err != nil {
		return nil, err
	}
	return M{"status": nextState}, nil
}
