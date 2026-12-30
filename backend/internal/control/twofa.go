package control

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

const trustedDeviceTTL = 30 * 24 * time.Hour
const challengeTTL = 5 * time.Minute
const trustedCookieName = "cvu_trusted_device"

type riskAssessment struct {
	Score           int      `json:"riskScore"`
	Level           string   `json:"riskLevel"`
	Reasons         []string `json:"riskReasons"`
	TrustedDeviceID string   `json:"-"`
}

func ipPrefix(raw string) string {
	addr, err := netip.ParseAddr(strings.TrimSpace(raw))
	if err != nil {
		return raw
	}
	addr = addr.Unmap()
	if addr.Is4() {
		if p, e := addr.Prefix(24); e == nil {
			return p.String()
		}
	} else {
		if p, e := addr.Prefix(48); e == nil {
			return p.String()
		}
	}
	return addr.String()
}

func deviceFamily(ua string) string {
	low := strings.ToLower(ua)
	switch {
	case strings.Contains(low, "android"):
		return "android"
	case strings.Contains(low, "iphone"), strings.Contains(low, "ipad"):
		return "ios"
	case strings.Contains(low, "windows"):
		return "windows"
	case strings.Contains(low, "macintosh"), strings.Contains(low, "mac os x"):
		return "macos"
	case strings.Contains(low, "linux"):
		return "linux"
	default:
		return "other"
	}
}

func maskEmailHint(email string) string {
	local, domain, ok := strings.Cut(email, "@")
	if !ok || local == "" {
		return email
	}
	if len(local) <= 2 {
		return local[:1] + "***@" + domain
	}
	return local[:2] + "***@" + domain
}

func randIntRange(minVal, maxVal int) int {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(maxVal-minVal+1)))
	if err != nil {
		return minVal
	}
	return minVal + int(n.Int64())
}

func makePromptChoices(target int) []int {
	set := []int{target}
	for len(set) < 3 {
		cand := randIntRange(10, 99)
		if !slices.Contains(set, cand) {
			set = append(set, cand)
		}
	}
	// Shuffle
	for i := len(set) - 1; i > 0; i-- {
		j := randIntRange(0, i)
		set[i], set[j] = set[j], set[i]
	}
	return set
}

func (a *App) trustedDeviceToken(r *http.Request) string {
	if tok := strings.TrimSpace(r.Header.Get("X-CVU-Trusted-Device")); tok != "" {
		return tok
	}
	if c, err := r.Cookie(trustedCookieName); err == nil && c.Value != "" {
		return c.Value
	}
	return ""
}

func (a *App) issueTrustedDevice(tx *sql.Tx, w http.ResponseWriter, r *http.Request, userID string, android bool) (string, error) {
	raw := security.Token()
	now := time.Now()
	expires := now.Add(trustedDeviceTTL).Unix()
	id := security.ID()
	_, _ = tx.Exec(`DELETE FROM trusted_devices WHERE expires_at<=?`, now.Unix())
	if _, err := tx.Exec(
		`INSERT INTO trusted_devices(id,user_id,token_digest,device,ip,created_at,last_used_at,expires_at) VALUES(?,?,?,?,?,?,?,?)`,
		id, userID, security.Digest(raw), shorten(friendlyDevice(r.UserAgent()), 120), a.clientIP(r), now.UTC().Format(time.RFC3339Nano), now.UTC().Format(time.RFC3339Nano), expires,
	); err != nil {
		return "", err
	}
	if !android && w != nil {
		http.SetCookie(w, &http.Cookie{
			Name:     trustedCookieName,
			Value:    raw,
			Path:     "/",
			HttpOnly: true,
			Secure:   a.secure(r) || a.cfg.PublicURL != "",
			SameSite: http.SameSiteStrictMode,
			MaxAge:   int(trustedDeviceTTL.Seconds()),
		})
	}
	return raw, nil
}

func (a *App) evaluateLoginRisk(q store.Queryer, r *http.Request, u user) riskAssessment {
	risk := riskAssessment{Score: 0, Level: "low", Reasons: []string{}}
	now := time.Now().Unix()
	ip := a.clientIP(r)
	curPrefix := ipPrefix(ip)
	curFamily := deviceFamily(r.UserAgent())

	if tok := a.trustedDeviceToken(r); tok != "" {
		var tid string
		err := q.QueryRow(`SELECT id FROM trusted_devices WHERE user_id=? AND token_digest=? AND expires_at>?`, u.ID, security.Digest(tok), now).Scan(&tid)
		if err == nil && tid != "" {
			risk.TrustedDeviceID = tid
		}
	}

	var knownIP, knownFamily bool
	var historyCount int
	rows, err := q.Query(`SELECT ip,device FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 20`, u.ID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var sip, sdev string
			if rows.Scan(&sip, &sdev) == nil {
				historyCount++
				if ipPrefix(sip) == curPrefix {
					knownIP = true
				}
				if deviceFamily(sdev) == curFamily {
					knownFamily = true
				}
			}
		}
	}
	if historyCount > 0 {
		if !knownIP {
			risk.Score += 35
			risk.Reasons = append(risk.Reasons, "新网络地址段")
		}
		if !knownFamily {
			risk.Score += 25
			risk.Reasons = append(risk.Reasons, "新设备类型")
		}
	}

	cutoff := time.Now().Add(-30 * time.Minute).UTC().Format(time.RFC3339Nano)
	var failCount int
	_ = q.QueryRow(`SELECT count(*) FROM audit_logs WHERE action='auth.failed' AND created_at>=? AND (target=? OR ip=?)`, cutoff, u.ID, ip).Scan(&failCount)
	if failCount >= 3 {
		risk.Score += 40
		risk.Reasons = append(risk.Reasons, "近期连续登录失败")
	}

	switch {
	case risk.Score >= 60:
		risk.Level = "high"
	case risk.Score >= 30:
		risk.Level = "medium"
	default:
		risk.Level = "low"
	}
	return risk
}

type twoFactorFlags struct {
	Enabled      bool
	Since        string
	SkipPassword bool
	EmailEnabled bool
	PromptEnable bool
	HasTOTP      bool
	HasOffline   bool
	PasskeyCount int
	BackupCount  int
	PromptDevs   int
}

func (a *App) loadTwoFactorFlags(q store.Queryer, userID string) (twoFactorFlags, error) {
	var f twoFactorFlags
	var totpEn, skip, emailEn, promptEn int
	var hasTOTP, hasOffline bool
	err := q.QueryRow(
		`SELECT two_factor_enabled,two_factor_since,skip_password,email_2fa_enabled,prompt_2fa_enabled,totp IS NOT NULL,offline_seed_enc IS NOT NULL FROM users WHERE id=?`,
		userID,
	).Scan(&totpEn, &f.Since, &skip, &emailEn, &promptEn, &hasTOTP, &hasOffline)
	if err != nil {
		return f, err
	}
	f.Enabled = totpEn != 0 || hasTOTP
	f.SkipPassword = skip != 0
	f.EmailEnabled = emailEn != 0
	f.PromptEnable = promptEn != 0
	f.HasTOTP = hasTOTP
	f.HasOffline = hasOffline
	_ = q.QueryRow(`SELECT count(*) FROM passkeys WHERE user_id=?`, userID).Scan(&f.PasskeyCount)
	_ = q.QueryRow(`SELECT count(*) FROM recovery_codes WHERE user_id=?`, userID).Scan(&f.BackupCount)
	_ = q.QueryRow(`SELECT count(*) FROM sessions WHERE user_id=? AND coalesce(refresh_expires,expires)>?`, userID, time.Now().Unix()).Scan(&f.PromptDevs)
	return f, nil
}

func (a *App) availableMethods(q store.Queryer, u user, f twoFactorFlags) ([]string, string) {
	methods := make([]string, 0, 6)
	if f.PromptEnable && f.PromptDevs > 0 {
		methods = append(methods, "prompt")
	}
	if f.PasskeyCount > 0 {
		methods = append(methods, "passkey")
	}
	if f.HasTOTP {
		methods = append(methods, "totp")
	}
	if f.HasOffline {
		methods = append(methods, "offline_code")
	}
	if f.EmailEnabled && a.smtpReady(q) {
		methods = append(methods, "email")
	}
	if f.BackupCount > 0 {
		methods = append(methods, "backup")
	}
	if len(methods) == 0 {
		if f.HasTOTP {
			methods = append(methods, "totp")
		} else {
			methods = append(methods, "offline_code")
		}
	}
	return methods, methods[0]
}

func (a *App) startLoginChallenge(tx *sql.Tx, r *http.Request, u user, risk riskAssessment, remember bool, client string) (M, error) {
	flags, err := a.loadTwoFactorFlags(tx, u.ID)
	if err != nil {
		return nil, err
	}
	methods, defaultMethod := a.availableMethods(tx, u, flags)
	rawToken := security.Token()
	promptNum := randIntRange(10, 99)
	choices := makePromptChoices(promptNum)
	choicesJSON, _ := json.Marshal(choices)
	reasonsJSON, _ := json.Marshal(risk.Reasons)
	now := time.Now().Unix()
	expires := now + int64(challengeTTL.Seconds())
	id := security.ID()
	remInt := 0
	if remember {
		remInt = 1
	}
	_, _ = tx.Exec(`DELETE FROM login_challenges WHERE expires_at<=?`, now)
	if _, err := tx.Exec(
		`INSERT INTO login_challenges(id,token_digest,user_id,state,prompt_number,prompt_choices,risk_score,risk_reasons,remember,trust_device,client,device,ip,created_at,expires_at) VALUES(?,?,?,'pending',?,?,?,?,?,1,?,?,?,?,?)`,
		id, security.Digest(rawToken), u.ID, promptNum, string(choicesJSON), risk.Score, string(reasonsJSON), remInt, client, shorten(friendlyDevice(r.UserAgent()), 120), a.clientIP(r), now, expires,
	); err != nil {
		return nil, err
	}

	targetEmail := u.Email
	if prof, e := a.privateProfile(tx, u.ID); e == nil && prof.BackupEmail != "" {
		targetEmail = prof.BackupEmail
	}
	promptDevices := make([]string, 0)
	if rows, e := tx.Query(`SELECT device FROM sessions WHERE user_id=? AND coalesce(refresh_expires,expires)>? ORDER BY created_at DESC LIMIT 4`, u.ID, now); e == nil {
		defer rows.Close()
		for rows.Next() {
			var dev string
			if rows.Scan(&dev) == nil {
				d := friendlyDevice(dev)
				if !slices.Contains(promptDevices, d) {
					promptDevices = append(promptDevices, d)
				}
			}
		}
	}

	return M{
		"error":          "请完成两步验证以继续登录",
		"code":           "totp_required",
		"challengeToken": rawToken,
		"methods":        methods,
		"defaultMethod":  defaultMethod,
		"promptNumber":   promptNum,
		"promptDevices":  promptDevices,
		"emailHint":      maskEmailHint(targetEmail),
		"riskLevel":      risk.Level,
		"riskScore":      risk.Score,
		"riskReasons":    risk.Reasons,
		"expiresIn":      int(challengeTTL.Seconds()),
	}, nil
}

func (a *App) verifyTwoFactor(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		ChallengeToken string `json:"challengeToken"`
		Method         string `json:"method"`
		Code           string `json:"code"`
		TrustDevice    *bool  `json:"trustDevice"`
		Client         string `json:"client"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if strings.TrimSpace(f.ChallengeToken) == "" {
		return nil, failure{401, "验证会话无效，请重新登录", "challenge_expired"}
	}
	digest := security.Digest(f.ChallengeToken)
	trust := f.TrustDevice == nil || *f.TrustDevice
	now := time.Now().Unix()
	var out sessionResponse
	var verifyErr error
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var cid, uid, state, client, emailHash string
		var remember, attempts int
		var emailExp, expiresAt int64
		e := tx.QueryRow(
			`SELECT id,user_id,state,remember,client,attempts,email_code_hash,email_code_expires,expires_at FROM login_challenges WHERE token_digest=?`,
			digest,
		).Scan(&cid, &uid, &state, &remember, &client, &attempts, &emailHash, &emailExp, &expiresAt)
		if errors.Is(e, sql.ErrNoRows) || state != "pending" || expiresAt <= now {
			verifyErr = failure{401, "验证会话已过期，请重新登录", "challenge_expired"}
			return nil
		}
		if e != nil {
			return e
		}
		if attempts >= 5 {
			_, _ = tx.Exec(`UPDATE login_challenges SET state='rejected' WHERE id=?`, cid)
			verifyErr = failure{401, "尝试次数过多，请重新登录", "challenge_locked"}
			return nil
		}
		var errCode error
		switch f.Method {
		case "email":
			clean := cleanDigits(f.Code)
			if len(clean) != 6 || emailHash == "" || emailExp <= now || !security.Equal(emailHash, security.Digest(clean)) {
				errCode = invalidCode
			}
		case "offline_code":
			errCode = a.verifyOfflineCode(tx, uid, f.Code)
		case "totp", "backup":
			errCode = a.consumeCode(tx, uid, f.Code)
		default:
			errCode = a.consumeCode(tx, uid, f.Code)
		}
		if errCode != nil {
			_, _ = tx.Exec(`UPDATE login_challenges SET attempts=attempts+1 WHERE id=?`, cid)
			if errors.Is(errCode, invalidCode) {
				verifyErr = failure{401, invalidCode.message, invalidCode.code}
				return nil
			}
			return errCode
		}
		u, e := getUser(tx, uid)
		if e != nil || u.Status != "active" {
			return unauthorized
		}
		if _, e = tx.Exec(`UPDATE login_challenges SET state='consumed',email_code_hash='' WHERE id=?`, cid); e != nil {
			return e
		}
		android := f.Client == "android" || client == "android"
		out, e = a.newSessionWithRemember(tx, r, u, android, remember != 0)
		if e != nil {
			return e
		}
		if trust {
			tok, e := a.issueTrustedDevice(tx, w, r, u.ID, android)
			if e != nil {
				return e
			}
			out.TrustedDevice = tok
		}
		method := f.Method
		if method == "" {
			method = "totp"
		}
		return a.record(tx, r, principal{user: u}, "auth.2fa."+method, uid, "")
	})
	if err != nil {
		return nil, err
	}
	if verifyErr != nil {
		return nil, verifyErr
	}
	return a.finishSession(w, r, out, nil)
}

func (a *App) sendEmailChallengeCode(_ http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		ChallengeToken string `json:"challengeToken"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	digest := security.Digest(f.ChallengeToken)
	now := time.Now().Unix()
	var cid, uid, targetEmail, userName string
	var lastSent, exp int64
	var state string
	err := a.db.QueryRow(
		`SELECT id,user_id,email_sent_at,expires_at,state FROM login_challenges WHERE token_digest=?`,
		digest,
	).Scan(&cid, &uid, &lastSent, &exp, &state)
	if errors.Is(err, sql.ErrNoRows) || state != "pending" || exp <= now {
		return nil, failure{401, "验证会话已过期，请重新登录", "challenge_expired"}
	}
	if err != nil {
		return nil, err
	}
	if now-lastSent < 60 {
		return nil, failure{429, fmt.Sprintf("请 %d 秒后再重新发送", 60-(now-lastSent)), "cooldown"}
	}
	u, err := getUser(a.db, uid)
	if err != nil {
		return nil, err
	}
	userName = u.Name
	targetEmail = u.Email
	if prof, e := a.privateProfile(a.db, uid); e == nil && prof.BackupEmail != "" {
		targetEmail = prof.BackupEmail
	}
	code := fmt.Sprintf("%06d", randIntRange(0, 999999))
	if err := a.sendVerificationCodeEmail(targetEmail, userName, code); err != nil {
		return nil, err
	}
	_, err = a.db.Exec(
		`UPDATE login_challenges SET email_code_hash=?,email_code_expires=?,email_sent_at=? WHERE id=?`,
		security.Digest(code), now+600, now, cid,
	)
	if err != nil {
		return nil, err
	}
	return M{"ok": true, "emailHint": maskEmailHint(targetEmail), "cooldown": 60}, nil
}

func (a *App) pollPromptChallenge(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		ChallengeToken string `json:"challengeToken"`
		TrustDevice    *bool  `json:"trustDevice"`
		Client         string `json:"client"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if f.ChallengeToken == "" {
		return M{"status": "expired"}, nil
	}
	digest := security.Digest(f.ChallengeToken)
	now := time.Now().Unix()
	var cid, uid, state, client string
	var remember int
	var expiresAt int64
	err := a.db.QueryRow(
		`SELECT id,user_id,state,remember,client,expires_at FROM login_challenges WHERE token_digest=?`,
		digest,
	).Scan(&cid, &uid, &state, &remember, &client, &expiresAt)
	if errors.Is(err, sql.ErrNoRows) || expiresAt <= now {
		return M{"status": "expired"}, nil
	}
	if err != nil {
		return nil, err
	}
	switch state {
	case "pending":
		return M{"status": "pending", "expiresIn": max(0, int(expiresAt-now))}, nil
	case "rejected":
		return M{"status": "rejected"}, nil
	case "consumed":
		return M{"status": "expired"}, nil
	case "approved":
		trust := f.TrustDevice == nil || *f.TrustDevice
		android := f.Client == "android" || client == "android"
		var out sessionResponse
		var consumed bool
		err = store.Update(a.db, func(tx *sql.Tx) error {
			res, e := tx.Exec(`UPDATE login_challenges SET state='consumed' WHERE id=? AND state='approved' AND expires_at>?`, cid, now)
			if e != nil {
				return e
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return nil
			}
			u, e := getUser(tx, uid)
			if e != nil || u.Status != "active" {
				return unauthorized
			}
			out, e = a.newSessionWithRemember(tx, r, u, android, remember != 0)
			if e != nil {
				return e
			}
			if trust {
				tok, e := a.issueTrustedDevice(tx, w, r, u.ID, android)
				if e != nil {
					return e
				}
				out.TrustedDevice = tok
			}
			consumed = true
			return a.record(tx, r, principal{user: u}, "auth.2fa.prompt", uid, "")
		})
		if err != nil {
			return nil, err
		}
		if !consumed {
			return M{"status": "expired"}, nil
		}
		if out.cookie != "" {
			a.setCookieWithAge(w, r, out.cookie, out.cookieMaxAge)
		}
		return M{"status": "approved", "session": out}, nil
	default:
		return M{"status": "expired"}, nil
	}
}

func (a *App) listPendingPrompts(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	now := time.Now().Unix()
	return store.List(a.db, `SELECT id,prompt_choices,risk_score,risk_reasons,device,ip,created_at,expires_at FROM login_challenges WHERE user_id=? AND state='pending' AND expires_at>? ORDER BY created_at DESC`, func(rows *sql.Rows, m *M) error {
		var id, choicesJSON, reasonsJSON, device, ip string
		var score int
		var createdAt, expiresAt int64
		if err := rows.Scan(&id, &choicesJSON, &score, &reasonsJSON, &device, &ip, &createdAt, &expiresAt); err != nil {
			return err
		}
		var choices []int
		var reasons []string
		_ = json.Unmarshal([]byte(choicesJSON), &choices)
		_ = json.Unmarshal([]byte(reasonsJSON), &reasons)
		level := "low"
		if score >= 60 {
			level = "high"
		} else if score >= 30 {
			level = "medium"
		}
		*m = M{
			"id":          id,
			"choices":     choices,
			"riskLevel":   level,
			"riskScore":   score,
			"riskReasons": reasons,
			"device":      device,
			"ip":          ip,
			"createdAt":   time.Unix(createdAt, 0).UTC().Format(time.RFC3339),
			"expiresIn":   max(0, int(expiresAt-now)),
		}
		return nil
	}, p.ID, now)
}

func (a *App) respondPromptChallenge(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		ChallengeID       string `json:"challengeId"`
		Approve           bool   `json:"approve"`
		Number            int    `json:"number"`
		BiometricVerified bool   `json:"biometricVerified"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	now := time.Now().Unix()
	var matched bool
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var expected int
		var state string
		var exp int64
		e := tx.QueryRow(`SELECT prompt_number,state,expires_at FROM login_challenges WHERE id=? AND user_id=?`, f.ChallengeID, p.ID).Scan(&expected, &state, &exp)
		if errors.Is(e, sql.ErrNoRows) || state != "pending" || exp <= now {
			return failure{410, "登录请求已过期或已处理", "challenge_expired"}
		}
		if e != nil {
			return e
		}
		nextState := "rejected"
		auditAction := "auth.prompt.reject"
		if f.Approve && f.Number == expected {
			nextState = "approved"
			auditAction = "auth.prompt.approve"
			matched = true
		}
		if _, e = tx.Exec(`UPDATE login_challenges SET state=? WHERE id=? AND state='pending'`, nextState, f.ChallengeID); e != nil {
			return e
		}
		return a.record(tx, r, p, auditAction, f.ChallengeID, "")
	})
	if err != nil {
		return nil, err
	}
	if f.Approve && !matched {
		return nil, failure{400, "选择的数字与登录页不一致，已拦截该登录请求", "number_mismatch"}
	}
	status := "rejected"
	if matched {
		status = "approved"
	}
	return M{"status": status}, nil
}

func (a *App) securityOverview(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	flags, err := a.loadTwoFactorFlags(a.db, p.ID)
	if err != nil {
		return nil, err
	}
	passkeys, err := a.listPasskeys(nil, r, p)
	if err != nil {
		return nil, err
	}
	curTrusted := a.trustedDeviceToken(r)
	curDigest := ""
	if curTrusted != "" {
		curDigest = security.Digest(curTrusted)
	}
	trusted, err := store.List(a.db, `SELECT id,token_digest,device,ip,created_at,last_used_at,expires_at FROM trusted_devices WHERE user_id=? AND expires_at>? ORDER BY last_used_at DESC`, func(rows *sql.Rows, m *M) error {
		var id, td, dev, ip, created, lastUsed string
		var exp int64
		if e := rows.Scan(&id, &td, &dev, &ip, &created, &lastUsed, &exp); e != nil {
			return e
		}
		*m = M{
			"id":         id,
			"device":     dev,
			"ip":         ip,
			"createdAt":  created,
			"lastUsedAt": lastUsed,
			"expiresAt":  time.Unix(exp, 0).UTC().Format(time.RFC3339),
			"current":    curDigest != "" && security.Equal(td, curDigest),
		}
		return nil
	}, p.ID, time.Now().Unix())
	if err != nil {
		return nil, err
	}
	prof, _ := a.privateProfile(a.db, p.ID)
	emailTarget := p.Email
	if prof.BackupEmail != "" {
		emailTarget = prof.BackupEmail
	}
	return M{
		"twoFactorEnabled":    flags.Enabled,
		"twoFactorSince":      flags.Since,
		"skipPasswordEnabled": flags.SkipPassword,
		"prompt2faEnabled":    flags.PromptEnable,
		"email2faEnabled":     flags.EmailEnabled,
		"totpEnabled":         flags.HasTOTP,
		"offlineCodeReady":    flags.HasOffline,
		"backupCodeCount":     flags.BackupCount,
		"promptDeviceCount":   flags.PromptDevs,
		"smtpReady":           a.smtpReady(a.db),
		"emailHint":           maskEmailHint(emailTarget),
		"passkeys":            passkeys,
		"trustedDevices":      trusted,
	}, nil
}

func (a *App) updateSecuritySettings(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		TwoFactorEnabled    *bool `json:"twoFactorEnabled"`
		SkipPasswordEnabled *bool `json:"skipPasswordEnabled"`
		Prompt2faEnabled    *bool `json:"prompt2faEnabled"`
		Email2faEnabled     *bool `json:"email2faEnabled"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	flags, err := a.loadTwoFactorFlags(a.db, p.ID)
	if err != nil {
		return nil, err
	}
	err = store.Update(a.db, func(tx *sql.Tx) error {
		if f.SkipPasswordEnabled != nil {
			if *f.SkipPasswordEnabled && flags.PasskeyCount == 0 {
				return bad("请先绑定至少 1 个通行密钥或生物识别后再开启跳过密码")
			}
			v := 0
			if *f.SkipPasswordEnabled {
				v = 1
			}
			if _, e := tx.Exec(`UPDATE users SET skip_password=? WHERE id=?`, v, p.ID); e != nil {
				return e
			}
		}
		if f.Prompt2faEnabled != nil {
			v := 0
			if *f.Prompt2faEnabled {
				v = 1
			}
			if _, e := tx.Exec(`UPDATE users SET prompt_2fa_enabled=? WHERE id=?`, v, p.ID); e != nil {
				return e
			}
		}
		if f.Email2faEnabled != nil {
			if *f.Email2faEnabled && !a.smtpReady(tx) {
				return bad("请先由管理员在电脑端网页配置并启用 SMTP 邮件服务")
			}
			v := 0
			if *f.Email2faEnabled {
				v = 1
			}
			if _, e := tx.Exec(`UPDATE users SET email_2fa_enabled=? WHERE id=?`, v, p.ID); e != nil {
				return e
			}
		}
		if f.TwoFactorEnabled != nil {
			if *f.TwoFactorEnabled {
				if _, e := tx.Exec(`UPDATE users SET two_factor_enabled=1,two_factor_since=CASE WHEN two_factor_since='' THEN ? ELSE two_factor_since END WHERE id=?`, stamp(), p.ID); e != nil {
					return e
				}
				if e := a.record(tx, r, p, "totp.enable", p.ID, ""); e != nil {
					return e
				}
			} else {
				if _, e := tx.Exec(`UPDATE users SET two_factor_enabled=0,two_factor_since='' WHERE id=?`, p.ID); e != nil {
					return e
				}
				if e := a.record(tx, r, p, "totp.disable", p.ID, ""); e != nil {
					return e
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if f.TwoFactorEnabled != nil && *f.TwoFactorEnabled {
		_, _, _ = a.ensureOfflineSeed(p.ID)
	}
	return a.securityOverview(nil, r, p)
}

func (a *App) regenerateBackupCodes(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct{ Password string }
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	if err := a.confirmPassword(p, f.Password); err != nil {
		return nil, err
	}
	codes := make([]string, 10)
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(`DELETE FROM recovery_codes WHERE user_id=?`, p.ID); e != nil {
			return e
		}
		for i := range codes {
			digits := fmt.Sprintf("%08d", randIntRange(0, 99999999))
			codes[i] = digits[:4] + " " + digits[4:]
			if _, e := tx.Exec(`INSERT INTO recovery_codes(user_id,hash) VALUES(?,?)`, p.ID, security.Digest(digits)); e != nil {
				return e
			}
		}
		return a.record(tx, r, p, "backup_codes.regenerate", p.ID, "")
	})
	if err != nil {
		return nil, err
	}
	return M{"backupCodes": codes}, nil
}

func (a *App) removeTrustedDevice(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	id := param(r, "id")
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(`DELETE FROM trusted_devices WHERE id=? AND user_id=?`, id, p.ID); e != nil {
			return e
		}
		return a.record(tx, r, p, "trusted_device.remove", id, "")
	})
	return nil, err
}

func (a *App) clearTrustedDevices(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(`DELETE FROM trusted_devices WHERE user_id=?`, p.ID); e != nil {
			return e
		}
		return a.record(tx, r, p, "trusted_device.clear", p.ID, "")
	})
	return nil, err
}
