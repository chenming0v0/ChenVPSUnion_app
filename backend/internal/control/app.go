package control

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/config"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/site"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

type App struct {
	cfg       config.Config
	db        *sql.DB
	vault     *security.Vault
	limits    limiters
	hub       *hub
	passwords chan struct{}
	tickets   tickets
}

func New(cfg config.Config) (*App, error) {
	if err := os.MkdirAll(cfg.Dir, 0700); err != nil {
		return nil, err
	}
	vault, err := security.NewVault(cfg.Dir, cfg.MasterKey)
	if err != nil {
		return nil, err
	}
	db, err := store.Open(cfg.Dir)
	if err != nil {
		return nil, err
	}
	a := &App{cfg: cfg, db: db, vault: vault, hub: newHub(), passwords: make(chan struct{}, 3)}
	if err = a.initialize(); err != nil {
		db.Close()
		return nil, err
	}
	a.cfg.MasterKey = ""
	a.cfg.AdminPassword = ""
	a.cfg.SetupToken = ""
	return a, nil
}
func (a *App) Close() error { a.hub.close(); return a.db.Close() }

type M map[string]any
type failure struct {
	status        int
	message, code string
}

func (e failure) Error() string     { return e.message }
func bad(message string) error      { return failure{400, message, ""} }
func conflict(message string) error { return failure{409, message, ""} }

var forbidden = failure{403, "无权执行此操作", "forbidden"}
var unauthorized = failure{401, "登录已失效，请重新登录", "unauthorized"}
var missing = failure{404, "记录不存在", "not_found"}
var busy = failure{429, "操作过于频繁，请稍后再试", "rate_limited"}

func respond(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if body == nil {
		body = M{"ok": true}
	}
	if err := json.NewEncoder(w).Encode(body); err != nil {
		slog.Debug("响应发送中断", "error", err)
	}
}
func reject(w http.ResponseWriter, err error) {
	var f failure
	if errors.Is(err, sql.ErrNoRows) {
		f = missing
	} else if !errors.As(err, &f) {
		slog.Error("请求失败", "error", err)
		f = failure{500, "服务内部错误", "internal"}
	}
	respond(w, f.status, M{"error": f.message, "code": f.code})
}
func decode(r *http.Request, dst any) error {
	if strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0])) != "application/json" {
		return bad("请使用 JSON 请求")
	}
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil || dec.Decode(new(any)) != io.EOF {
		return bad("请求内容或字段格式有误")
	}
	return nil
}
func stamp() string                            { return time.Now().UTC().Format(time.RFC3339Nano) }
func param(r *http.Request, key string) string { return chi.URLParam(r, key) }

type endpoint func(http.ResponseWriter, *http.Request, principal) (any, error)

var errWritten = errors.New("response already written")

func (a *App) handle(fn endpoint, public bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var p principal
		var err error
		if !public {
			p, err = a.authenticate(r)
			if err != nil {
				reject(w, err)
				return
			}
			// 活跃 Web 30 天会话滑动续期（每 24 小时续期一次，永不无故掉登录）
			if p.interactive() && p.Remember && !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
				now := time.Now().Unix()
				if now-p.LastSeen > 86400 {
					nextExp := now + int64(webTTL.Seconds())
					if _, e := a.db.Exec(`UPDATE sessions SET expires=?,last_seen_at=? WHERE id=?`, nextExp, now, p.Session); e == nil {
						if c, ce := r.Cookie("cvu_session"); ce == nil && c.Value != "" {
							a.setCookieWithAge(w, r, c.Value, int(webTTL.Seconds()))
						}
					}
				}
			}
		}
		data, err := fn(w, r, p)
		if errors.Is(err, errWritten) {
			return
		}
		if err != nil {
			reject(w, err)
			return
		}
		respond(w, 200, data)
	}
}
func (a *App) Handler() http.Handler {
	r := chi.NewRouter()
	r.Use(middleware.Recoverer, a.protect)
	r.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := a.db.PingContext(r.Context()); err != nil {
			reject(w, err)
			return
		}
		respond(w, 200, nil)
	})
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/setup/status", a.handle(a.status, true))
		r.Post("/setup/init", a.handle(a.initOwner, true))
		r.Post("/auth/login", a.handle(a.login, true))
		r.Post("/auth/refresh", a.handle(a.refresh, true))
		r.Post("/auth/qr/create", a.handle(a.qrCreate, true))
		r.Post("/auth/qr/poll", a.handle(a.qrPoll, true))
		r.Post("/auth/2fa/verify", a.handle(a.verifyTwoFactor, true))
		r.Post("/auth/2fa/email/send", a.handle(a.sendEmailChallengeCode, true))
		r.Post("/auth/2fa/prompt/poll", a.handle(a.pollPromptChallenge, true))
		r.Post("/auth/passkey/login/begin", a.handle(a.passkeyLoginBegin, true))
		r.Post("/auth/passkey/login/finish", a.handle(a.passkeyLoginFinish, true))
		r.Post("/agent/enroll", a.handle(a.enroll, true))
		auth := func(fn endpoint) http.HandlerFunc { return a.handle(fn, false) }
		r.Post("/auth/logout", auth(a.logout))
		r.Post("/auth/qr/scan", auth(a.qrScan))
		r.Post("/auth/qr/confirm", auth(a.qrConfirm))
		r.Get("/auth/security", auth(a.securityOverview))
		r.Patch("/auth/security", auth(a.updateSecuritySettings))
		r.Get("/auth/2fa/prompts", auth(a.listPendingPrompts))
		r.Post("/auth/2fa/prompt/respond", auth(a.respondPromptChallenge))
		r.Get("/auth/offline-code/seed", auth(a.getOfflineCodeSeed))
		r.Post("/auth/offline-code/rotate", auth(a.rotateOfflineCodeSeed))
		r.Post("/auth/backup-codes/regenerate", auth(a.regenerateBackupCodes))
		r.Delete("/auth/trusted-devices", auth(a.clearTrustedDevices))
		r.Delete("/auth/trusted-devices/{id}", auth(a.removeTrustedDevice))
		r.Get("/auth/passkey", auth(a.listPasskeys))
		r.Post("/auth/passkey/register/begin", auth(a.passkeyRegisterBegin))
		r.Post("/auth/passkey/register/finish", auth(a.passkeyRegisterFinish))
		r.Delete("/auth/passkey/{id}", auth(a.deletePasskey))
		r.Get("/settings/mail", auth(a.getMailSettings))
		r.Put("/settings/mail", auth(a.saveMailSettings))
		r.Post("/settings/mail/test", auth(a.testMailSettings))
		r.Get("/me", auth(a.me))
		r.Patch("/me", auth(a.updateProfile))
		r.Get("/navigation", auth(a.navigation))
		r.Get("/sessions", auth(a.sessions))
		r.Delete("/sessions/{id}", auth(a.dropSession))
		r.Put("/settings", auth(a.settings))
		r.Post("/auth/totp/setup", auth(a.beginTOTP))
		r.Post("/auth/totp/enable", auth(a.enableTOTP))
		r.Post("/auth/totp/disable", auth(a.disableTOTP))
		r.Get("/groups", auth(a.groups))
		r.Post("/groups", auth(a.addGroup))
		r.Patch("/groups/{id}", auth(a.editGroup))
		r.Delete("/groups/{id}", auth(a.deleteGroup))
		r.Post("/groups/{id}/members", auth(a.assignGroupMembers))
		r.Get("/members", auth(a.members))
		r.Patch("/team/sharing", auth(a.setTeamSharing))
		r.Post("/members", auth(a.addMember))
		r.Patch("/members/{id}", auth(a.editMember))
		r.Delete("/members/{id}", auth(a.removeMember))
		r.Get("/tokens", auth(a.tokens))
		r.Post("/tokens", auth(a.issueToken))
		r.Patch("/tokens/{id}", auth(a.updateToken))
		r.Delete("/tokens/{id}", auth(a.updateToken))
		r.Get("/servers", auth(a.servers))
		r.Post("/servers", auth(a.addServer))
		r.Delete("/servers/{id}", auth(a.removeServer))
		r.Post("/servers/{id}/enrollment", auth(a.retryAgent))
		r.Get("/servers/directory", auth(a.directory))
		r.Get("/notes", auth(a.notes))
		r.Get("/notes/snapshot", auth(a.snapshot))
		r.Post("/notes", auth(a.writeNote))
		r.Put("/notes/{id}", auth(a.writeNote))
		r.Delete("/notes/{id}", auth(a.writeNote))
		r.Get("/search", auth(a.search))
		r.Get("/audit", auth(a.audit))
		r.Post("/ws-ticket", auth(a.ticket))
		r.Get("/docker/{id}", auth(a.docker))
		r.Put("/docker/{id}/mirrors", auth(a.mirrors))
		r.Post("/docker/{id}/action", auth(a.action))
		r.Get("/registries", auth(a.registries))
		r.Post("/registries", auth(a.addRegistry))
		r.Delete("/registries/{id}", auth(a.deleteRegistry))
	})
	r.Get("/ws/agent/{id}", a.agentSocket)
	r.Get("/ws/events", a.events)
	r.Get("/ws/ssh/{id}", a.sshSocket)
	r.Get("/ws/docker/{id}/{op}", a.dockerSocket)
	r.Get("/install/{file}", a.download)
	r.NotFound(site.Handler().ServeHTTP)
	return r
}
