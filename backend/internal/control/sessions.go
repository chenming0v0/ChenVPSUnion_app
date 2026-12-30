package control

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

const webTTL = 30 * 24 * time.Hour
const sessionWebTTL = 24 * time.Hour
const appTTL = 30 * 24 * time.Hour
const accessTTL = 30 * time.Minute

type sessionResponse struct {
	User          sessionUser     `json:"user"`
	SiteTitle     string          `json:"siteTitle"`
	Settings      json.RawMessage `json:"settings"`
	Access        string          `json:"accessToken,omitempty"`
	Refresh       string          `json:"refreshToken,omitempty"`
	TrustedDevice string          `json:"trustedDeviceToken,omitempty"`
	cookie        string
	cookieMaxAge  int
}

func (a *App) sessionInfo(q store.Queryer, u user) (sessionResponse, error) {
	profile, err := a.privateProfile(q, u.ID)
	if err != nil {
		return sessionResponse{}, err
	}
	title, err := store.Meta(q, "site_title")
	return sessionResponse{User: sessionUser{u, profile}, SiteTitle: title, Settings: u.Settings}, err
}
func (a *App) me(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	return a.sessionInfo(a.db, p.user)
}
func (a *App) newSession(tx *sql.Tx, r *http.Request, u user, android bool) (sessionResponse, error) {
	return a.newSessionWithRemember(tx, r, u, android, true)
}
func (a *App) newSessionWithRemember(tx *sql.Tx, r *http.Request, u user, android, remember bool) (sessionResponse, error) {
	out, err := a.sessionInfo(tx, u)
	if err != nil {
		return out, err
	}
	raw := security.Token()
	ttl := webTTL
	maxAge := int(webTTL.Seconds())
	if !remember {
		ttl = sessionWebTTL
		maxAge = 0
	}
	expires := time.Now().Add(ttl).Unix()
	var refreshHash, refreshExpires any
	if android {
		out.Access = raw
		out.Refresh = security.Token()
		refreshHash = security.Digest(out.Refresh)
		refreshExpires = time.Now().Add(appTTL).Unix()
		expires = time.Now().Add(accessTTL).Unix()
	} else {
		out.cookie = raw
		out.cookieMaxAge = maxAge
		if old, e := r.Cookie("cvu_session"); e == nil {
			if _, err = tx.Exec(`DELETE FROM sessions WHERE digest=?`, security.Digest(old.Value)); err != nil {
				return out, err
			}
		}
	}
	if _, err = tx.Exec(`DELETE FROM sessions WHERE coalesce(refresh_expires,expires)<=?`, time.Now().Unix()); err != nil {
		return out, err
	}
	nowUnix := time.Now().Unix()
	remInt := 0
	if remember {
		remInt = 1
	}
	_, err = tx.Exec(`INSERT INTO sessions(id,user_id,digest,refresh_digest,expires,refresh_expires,device,ip,created_at,remember,last_seen_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`, security.ID(), u.ID, security.Digest(raw), refreshHash, expires, refreshExpires, shorten(r.UserAgent(), 240), a.clientIP(r), stamp(), remInt, nowUnix)
	return out, err
}
func shorten(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n]
}
func (a *App) setCookie(w http.ResponseWriter, r *http.Request, raw string) {
	a.setCookieWithAge(w, r, raw, int(webTTL.Seconds()))
}
func (a *App) setCookieWithAge(w http.ResponseWriter, r *http.Request, raw string, age int) {
	if raw == "" {
		age = -1
	}
	http.SetCookie(w, &http.Cookie{Name: "cvu_session", Value: raw, Path: "/", HttpOnly: true, Secure: a.secure(r) || a.cfg.PublicURL != "", SameSite: http.SameSiteStrictMode, MaxAge: age})
}
func (a *App) finishSession(w http.ResponseWriter, r *http.Request, out sessionResponse, err error) (any, error) {
	if err != nil {
		return nil, err
	}
	if out.cookie != "" {
		a.setCookieWithAge(w, r, out.cookie, out.cookieMaxAge)
	}
	return out, nil
}
func (a *App) hashPassword(s string) string {
	a.passwords <- struct{}{}
	defer func() { <-a.passwords }()
	return security.Password(s)
}
func (a *App) passwordOK(password, hash string) bool {
	if len(password) > 512 {
		return false
	}
	a.passwords <- struct{}{}
	defer func() { <-a.passwords }()
	if hash == "" {
		security.Password(password)
		return false
	}
	return security.Verify(password, hash)
}
func (a *App) login(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		Email, Password, Code, Client string
		Remember                      *bool `json:"remember"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	remember := f.Remember == nil || *f.Remember
	f.Email = strings.TrimSpace(f.Email)
	var id, hash string
	err := a.db.QueryRow(`SELECT id,password FROM users WHERE email=? AND status='active'`, f.Email).Scan(&id, &hash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if !a.passwordOK(f.Password, hash) {
		if e := a.record(a.db, r, principal{user: user{Email: "匿名"}}, "auth.failed", id, ""); e != nil {
			return nil, e
		}
		return nil, failure{401, "邮箱或密码错误", "credentials"}
	}
	var out sessionResponse
	var challenge M
	var notifyUserID string
	var sendAlert bool
	var alertUser user
	var alertReasons []string
	risk := riskAssessment{Level: "low", Reasons: []string{}}
	err = store.Update(a.db, func(tx *sql.Tx) error {
		u, e := getUser(tx, id)
		if e != nil || u.Status != "active" {
			return unauthorized
		}
		// The login identifier or hash may have changed during password verification.
		var current bool
		if e = tx.QueryRow(`SELECT email=? AND password=? FROM users WHERE id=?`, f.Email, hash, id).Scan(&current); e != nil {
			return e
		}
		if !current {
			return failure{401, "邮箱或密码错误", "credentials"}
		}
		if u.TwoFactor {
			if f.Code == "" {
				risk = a.evaluateLoginRisk(tx, r, u)
				if risk.TrustedDeviceID != "" && risk.Level != "high" {
					_, _ = tx.Exec(`UPDATE trusted_devices SET last_used_at=?,ip=? WHERE id=?`, stamp(), a.clientIP(r), risk.TrustedDeviceID)
				} else {
					ch, ce := a.startLoginChallenge(tx, r, u, risk, remember, f.Client)
					if ce != nil {
						return ce
					}
					challenge = ch
					notifyUserID = u.ID
					if risk.Level == "high" {
						sendAlert = true
						alertUser = u
						alertReasons = risk.Reasons
						_ = a.record(tx, r, principal{user: u}, "auth.risk.alert", id, "")
					}
					return nil
				}
			} else if e = a.consumeCode(tx, id, f.Code); e != nil {
				if errors.Is(e, invalidCode) {
					return failure{401, invalidCode.message, invalidCode.code}
				}
				return e
			}
		}
		out, e = a.newSessionWithRemember(tx, r, u, f.Client == "android", remember)
		if e != nil {
			return e
		}
		return a.record(tx, r, principal{user: u}, "auth.login", id, "")
	})
	if err != nil {
		return nil, err
	}
	if challenge != nil {
		if notifyUserID != "" {
			a.hub.notifyUser(notifyUserID, "auth_prompt")
		}
		if sendAlert {
			go a.sendRiskAlertEmail(alertUser, friendlyDevice(r.UserAgent()), a.clientIP(r), alertReasons)
		}
		respond(w, 401, challenge)
		return nil, errWritten
	}
	return a.finishSession(w, r, out, nil)
}
func (a *App) refresh(_ http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct{ RefreshToken string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	var out sessionResponse
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var sid, uid string
		err := tx.QueryRow(`SELECT id,user_id FROM sessions WHERE refresh_digest=? AND refresh_expires>?`, security.Digest(f.RefreshToken), time.Now().Unix()).Scan(&sid, &uid)
		if errors.Is(err, sql.ErrNoRows) {
			return unauthorized
		}
		if err != nil {
			return err
		}
		u, err := getUser(tx, uid)
		if err != nil || u.Status != "active" {
			return unauthorized
		}
		out, err = a.sessionInfo(tx, u)
		if err != nil {
			return err
		}
		out.Access = security.Token()
		out.Refresh = security.Token()
		_, err = tx.Exec(`UPDATE sessions SET digest=?,refresh_digest=?,expires=?,refresh_expires=?,ip=? WHERE id=?`, security.Digest(out.Access), security.Digest(out.Refresh), time.Now().Add(accessTTL).Unix(), time.Now().Add(appTTL).Unix(), a.clientIP(r), sid)
		return err
	})
	return out, err
}
func (a *App) sessions(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	return store.List(a.db, `SELECT id,device,ip,created_at FROM sessions WHERE user_id=? AND coalesce(refresh_expires,expires)>? ORDER BY created_at DESC`, func(rows *sql.Rows, m *M) error {
		var id, device, ip, created string
		if err := rows.Scan(&id, &device, &ip, &created); err != nil {
			return err
		}
		*m = M{"id": id, "device": device, "ip": ip, "createdAt": created, "current": id == p.Session}
		return nil
	}, p.ID, time.Now().Unix())
}
func (a *App) logout(w http.ResponseWriter, r *http.Request, p principal) (any, error) {
	return a.revoke(w, r, p, p.Session)
}
func (a *App) dropSession(w http.ResponseWriter, r *http.Request, p principal) (any, error) {
	return a.revoke(w, r, p, param(r, "id"))
}
func (a *App) revoke(w http.ResponseWriter, r *http.Request, p principal, id string) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if err := tx.QueryRow(`DELETE FROM sessions WHERE id=? AND user_id=? RETURNING id`, id, p.ID).Scan(&id); err != nil {
			return err
		}
		return a.record(tx, r, p, "session.revoke", id, "")
	})
	if err == nil {
		a.hub.notify("access", "")
	}
	if err == nil && id == p.Session {
		a.setCookie(w, r, "")
	}
	return nil, err
}
func (a *App) settings(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var s struct {
		DefaultServerID string `json:"defaultServerId"`
		AutoOpen        bool   `json:"autoOpen"`
		FontSize        int    `json:"fontSize"`
	}
	if err := decode(r, &s); err != nil {
		return nil, err
	}
	if s.FontSize < 8 || s.FontSize > 36 {
		return nil, bad("终端字号应在 8 到 36 之间")
	}
	if s.DefaultServerID != "" {
		if !p.host(s.DefaultServerID) || !p.can("bash:exec") {
			return nil, forbidden
		}
		var exists bool
		if err := a.db.QueryRow(`SELECT EXISTS(SELECT 1 FROM servers WHERE id=? AND username<>'')`, s.DefaultServerID).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, bad("请选择已配置 SSH 的主机")
		}
	}
	encoded, err := json.Marshal(s)
	if err != nil {
		return nil, err
	}
	_, err = a.db.Exec(`UPDATE users SET settings=? WHERE id=?`, string(encoded), p.ID)
	return s, err
}
