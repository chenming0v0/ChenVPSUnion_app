package control

import (
	"bytes"
	"crypto/tls"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

const smtpSecretKey = "smtp_config"

type smtpConfig struct {
	Enabled          bool   `json:"enabled"`
	Host             string `json:"host"`
	Port             int    `json:"port"`
	Security         string `json:"security"`
	Username         string `json:"username"`
	Password         string `json:"password,omitempty"`
	FromName         string `json:"fromName"`
	FromEmail        string `json:"fromEmail"`
	RiskAlertEnabled bool   `json:"riskAlertEnabled"`
}

func defaultSMTPConfig() smtpConfig {
	return smtpConfig{
		Enabled:          false,
		Port:             465,
		Security:         "ssl",
		FromName:         "辰林统一服务器管理",
		RiskAlertEnabled: true,
	}
}

func (a *App) loadSMTPConfig(q store.Queryer) (smtpConfig, error) {
	cfg := defaultSMTPConfig()
	var box []byte
	err := q.QueryRow(`SELECT value_enc FROM system_secrets WHERE key=?`, smtpSecretKey).Scan(&box)
	if errors.Is(err, sql.ErrNoRows) {
		return cfg, nil
	}
	if err != nil {
		return cfg, err
	}
	raw, err := a.vault.Open("smtp:config", box)
	if err != nil {
		return cfg, err
	}
	if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
		return cfg, err
	}
	if cfg.Port <= 0 {
		cfg.Port = 465
	}
	if cfg.Security == "" {
		cfg.Security = "ssl"
	}
	return cfg, nil
}

func (a *App) smtpReady(q store.Queryer) bool {
	cfg, err := a.loadSMTPConfig(q)
	return err == nil && cfg.Enabled && strings.TrimSpace(cfg.Host) != "" && cfg.Port > 0 && strings.TrimSpace(cfg.FromEmail) != ""
}

func redactSMTPConfig(cfg smtpConfig) M {
	return M{
		"enabled":          cfg.Enabled,
		"host":             cfg.Host,
		"port":             cfg.Port,
		"security":         cfg.Security,
		"username":         cfg.Username,
		"hasPassword":      cfg.Password != "",
		"fromName":         cfg.FromName,
		"fromEmail":        cfg.FromEmail,
		"riskAlertEnabled": cfg.RiskAlertEnabled,
	}
}

func validateSMTPConfig(cfg *smtpConfig) error {
	cfg.Host = strings.TrimSpace(cfg.Host)
	cfg.Username = strings.TrimSpace(cfg.Username)
	cfg.FromName = strings.TrimSpace(cfg.FromName)
	cfg.FromEmail = strings.TrimSpace(cfg.FromEmail)
	cfg.Security = strings.ToLower(strings.TrimSpace(cfg.Security))
	if cfg.Security == "" {
		cfg.Security = "ssl"
	}
	if cfg.Security != "ssl" && cfg.Security != "starttls" && cfg.Security != "none" {
		return bad("加密方式仅支持 ssl、starttls 或 none")
	}
	if cfg.Port < 1 || cfg.Port > 65535 {
		return bad("SMTP 端口应在 1 到 65535 之间")
	}
	if cfg.FromEmail == "" && strings.Contains(cfg.Username, "@") {
		cfg.FromEmail = cfg.Username
	}
	if cfg.Enabled {
		if cfg.Host == "" {
			return bad("启用邮件服务时请填写 SMTP 服务器地址")
		}
		if cfg.FromEmail == "" {
			return bad("启用邮件服务时请填写发件人邮箱")
		}
	}
	if cfg.Host != "" && strings.ContainsAny(cfg.Host, " \t\r\n/\\") {
		return bad("SMTP 服务器地址格式有误")
	}
	if cfg.FromEmail != "" {
		if err := validateAccountEmail(cfg.FromEmail); err != nil {
			return bad("发件人邮箱格式有误")
		}
	}
	if cfg.FromName == "" {
		cfg.FromName = "辰林统一服务器管理"
	}
	return nil
}

func (a *App) getMailSettings(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() || !p.can("team:admin") {
		return nil, forbidden
	}
	cfg, err := a.loadSMTPConfig(a.db)
	if err != nil {
		return nil, err
	}
	return redactSMTPConfig(cfg), nil
}

func (a *App) saveMailSettings(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() || !p.can("team:admin") {
		return nil, forbidden
	}
	var f struct {
		Enabled          bool   `json:"enabled"`
		Host             string `json:"host"`
		Port             int    `json:"port"`
		Security         string `json:"security"`
		Username         string `json:"username"`
		Password         string `json:"password"`
		ClearPassword    bool   `json:"clearPassword"`
		FromName         string `json:"fromName"`
		FromEmail        string `json:"fromEmail"`
		RiskAlertEnabled bool   `json:"riskAlertEnabled"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	existing, err := a.loadSMTPConfig(a.db)
	if err != nil {
		return nil, err
	}
	next := smtpConfig{
		Enabled:          f.Enabled,
		Host:             f.Host,
		Port:             f.Port,
		Security:         f.Security,
		Username:         f.Username,
		Password:         existing.Password,
		FromName:         f.FromName,
		FromEmail:        f.FromEmail,
		RiskAlertEnabled: f.RiskAlertEnabled,
	}
	if f.ClearPassword {
		next.Password = ""
	} else if f.Password != "" {
		next.Password = f.Password
	}
	if err := validateSMTPConfig(&next); err != nil {
		return nil, err
	}
	raw, err := json.Marshal(next)
	if err != nil {
		return nil, err
	}
	box := a.vault.Seal("smtp:config", string(raw))
	err = store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(
			`INSERT INTO system_secrets(key,value_enc,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value_enc=excluded.value_enc,updated_at=excluded.updated_at`,
			smtpSecretKey, box, stamp(),
		); e != nil {
			return e
		}
		state := "disabled"
		if next.Enabled {
			state = "enabled"
		}
		return a.record(tx, r, p, "mail.config", next.Host+":"+strconv.Itoa(next.Port)+" ("+state+")", "")
	})
	if err != nil {
		return nil, err
	}
	return redactSMTPConfig(next), nil
}

func (a *App) testMailSettings(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() || !p.can("team:admin") {
		return nil, forbidden
	}
	var f struct {
		To     string      `json:"to"`
		Config *smtpConfig `json:"config"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	to := strings.TrimSpace(f.To)
	if err := validateAccountEmail(to); err != nil {
		return nil, bad("测试收件邮箱格式有误")
	}
	cfg, err := a.loadSMTPConfig(a.db)
	if err != nil {
		return nil, err
	}
	if f.Config != nil {
		merged := *f.Config
		if merged.Password == "" {
			merged.Password = cfg.Password
		}
		merged.Enabled = true
		cfg = merged
	}
	if err := validateSMTPConfig(&cfg); err != nil {
		return nil, err
	}
	if cfg.Host == "" || cfg.FromEmail == "" {
		return nil, bad("请先填写 SMTP 服务器地址与发件人邮箱")
	}
	subject := "【ChenVPSUnion】SMTP 发信测试"
	text := fmt.Sprintf("您好，%s：\n\n这是一封来自 ChenVPSUnion 的测试邮件，说明您的 SMTP 发信配置已正常工作。\n服务器：%s:%d (%s)\n发送时间：%s\n", p.Name, cfg.Host, cfg.Port, strings.ToUpper(cfg.Security), time.Now().Format("2006-01-02 15:04:05"))
	htmlBody := fmt.Sprintf(`<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px">
<h2 style="margin:0 0 12px;color:#111827">SMTP 发信测试成功</h2>
<p style="color:#4b5563;line-height:1.6">您好，%s：您的 ChenVPSUnion 邮件发信服务已联通，可用于发送两步验证邮箱验证码与异常登录提醒。</p>
<p style="color:#6b7280;font-size:13px">服务器：<code>%s:%d (%s)</code><br>发送时间：%s</p>
</div>`, html.EscapeString(p.Name), html.EscapeString(cfg.Host), cfg.Port, html.EscapeString(strings.ToUpper(cfg.Security)), time.Now().Format("2006-01-02 15:04:05"))
	if err := a.sendSMTP(cfg, to, subject, text, htmlBody); err != nil {
		return nil, failure{502, "测试邮件发送失败：" + err.Error(), "smtp_failed"}
	}
	_ = a.record(a.db, r, p, "mail.test", to, "")
	return M{"ok": true, "to": to}, nil
}

type loginAuth struct{ username, password string }

func (l *loginAuth) Start(_ *smtp.ServerInfo) (string, []byte, error) {
	return "LOGIN", nil, nil
}
func (l *loginAuth) Next(fromServer []byte, more bool) ([]byte, error) {
	if !more {
		return nil, nil
	}
	prompt := strings.ToLower(strings.TrimSpace(string(fromServer)))
	if strings.Contains(prompt, "user") {
		return []byte(l.username), nil
	}
	if strings.Contains(prompt, "pass") {
		return []byte(l.password), nil
	}
	return nil, errors.New("不支持的 LOGIN 认证挑战")
}

func (a *App) sendSMTP(cfg smtpConfig, to, subject, textBody, htmlBody string) error {
	addr := net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	tlsCfg := &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}

	var conn net.Conn
	var err error
	if cfg.Security == "ssl" {
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, tlsCfg)
	} else {
		conn, err = dialer.Dial("tcp", addr)
	}
	if err != nil {
		return err
	}
	_ = conn.SetDeadline(time.Now().Add(15 * time.Second))

	client, err := smtp.NewClient(conn, cfg.Host)
	if err != nil {
		_ = conn.Close()
		return err
	}
	defer func() { _ = client.Close() }()

	if cfg.Security == "starttls" {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return errors.New("目标 SMTP 服务器不支持 STARTTLS")
		}
		if err = client.StartTLS(tlsCfg); err != nil {
			return err
		}
	}

	if cfg.Username != "" || cfg.Password != "" {
		if ok, mech := client.Extension("AUTH"); ok {
			mechUp := strings.ToUpper(mech)
			var authErr error
			if strings.Contains(mechUp, "PLAIN") {
				authErr = client.Auth(smtp.PlainAuth("", cfg.Username, cfg.Password, cfg.Host))
			} else {
				authErr = client.Auth(&loginAuth{cfg.Username, cfg.Password})
			}
			if authErr != nil && strings.Contains(mechUp, "LOGIN") && strings.Contains(mechUp, "PLAIN") {
				authErr = client.Auth(&loginAuth{cfg.Username, cfg.Password})
			}
			if authErr != nil {
				return authErr
			}
		}
	}

	fromHeader := (&mail.Address{Name: cfg.FromName, Address: cfg.FromEmail}).String()
	boundary := "cvu-" + base64.RawURLEncoding.EncodeToString([]byte(strconv.FormatInt(time.Now().UnixNano(), 10)))
	var msg bytes.Buffer
	msg.WriteString("From: " + fromHeader + "\r\n")
	msg.WriteString("To: " + to + "\r\n")
	msg.WriteString("Subject: " + mime.QEncoding.Encode("UTF-8", subject) + "\r\n")
	msg.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	msg.WriteString("MIME-Version: 1.0\r\n")
	msg.WriteString("Content-Type: multipart/alternative; boundary=\"" + boundary + "\"\r\n\r\n")
	msg.WriteString("--" + boundary + "\r\n")
	msg.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
	msg.WriteString(textBody + "\r\n\r\n")
	msg.WriteString("--" + boundary + "\r\n")
	msg.WriteString("Content-Type: text/html; charset=UTF-8\r\n\r\n")
	msg.WriteString(htmlBody + "\r\n\r\n")
	msg.WriteString("--" + boundary + "--\r\n")

	if err = client.Mail(cfg.FromEmail); err != nil {
		return err
	}
	if err = client.Rcpt(to); err != nil {
		return err
	}
	wc, err := client.Data()
	if err != nil {
		return err
	}
	if _, err = wc.Write(msg.Bytes()); err != nil {
		_ = wc.Close()
		return err
	}
	if err = wc.Close(); err != nil {
		return err
	}
	_ = client.Quit()
	return nil
}

func (a *App) sendVerificationCodeEmail(to, name, code string) error {
	cfg, err := a.loadSMTPConfig(a.db)
	if err != nil {
		return err
	}
	if !cfg.Enabled || cfg.Host == "" || cfg.FromEmail == "" {
		return failure{400, "邮件发信服务尚未启用，请联系管理员在电脑端网页配置 SMTP", "smtp_disabled"}
	}
	subject := fmt.Sprintf("【ChenVPSUnion】两步验证代码：%s", code)
	text := fmt.Sprintf("您好，%s：\n\n您正在登录 ChenVPSUnion 控制台，邮箱验证码为：%s\n该验证码 10 分钟内有效，请勿泄露给他人。\n如非本人操作，请立即修改登录密码。\n", name, code)
	htmlBody := fmt.Sprintf(`<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px">
<h2 style="margin:0 0 10px;color:#111827">两步验证邮箱验证码</h2>
<p style="color:#4b5563;line-height:1.6">您好，%s：请在登录页面输入以下 6 位验证码（10 分钟内有效）：</p>
<div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;margin:16px 0;background:#f3f4f6;border-radius:12px;color:#111827">%s</div>
<p style="color:#6b7280;font-size:12.5px">如非本人操作，请忽略此邮件并及时修改密码。</p>
</div>`, html.EscapeString(name), html.EscapeString(code))
	return a.sendSMTP(cfg, to, subject, text, htmlBody)
}

func (a *App) sendRiskAlertEmail(u user, device, ip string, reasons []string) {
	cfg, err := a.loadSMTPConfig(a.db)
	if err != nil || !cfg.Enabled || !cfg.RiskAlertEnabled || cfg.Host == "" || cfg.FromEmail == "" {
		return
	}
	recipients := []string{u.Email}
	if prof, e := a.privateProfile(a.db, u.ID); e == nil && prof.BackupEmail != "" && !strings.EqualFold(prof.BackupEmail, u.Email) {
		recipients = append(recipients, prof.BackupEmail)
	}
	reasonText := strings.Join(reasons, "、")
	if reasonText == "" {
		reasonText = "检测到高风险登录行为"
	}
	subject := "【ChenVPSUnion 安全提醒】检测到新设备高风险登录尝试"
	text := fmt.Sprintf("您好，%s：\n\n系统检测到针对您账号（%s）的一次高风险登录尝试，已自动要求两步验证。\n设备：%s\n来源 IP：%s\n触发原因：%s\n时间：%s\n\n如非本人操作，请立即修改密码并检查登录设备。\n", u.Name, u.Email, device, ip, reasonText, time.Now().Format("2006-01-02 15:04:05"))
	htmlBody := fmt.Sprintf(`<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #fee2e2;border-radius:16px">
<h2 style="margin:0 0 10px;color:#b91c1c">安全提醒：高风险登录尝试</h2>
<p style="color:#374151;line-height:1.6">您好，%s：系统检测到针对 <strong>%s</strong> 的高风险登录尝试，已拦截并强制要求完成两步验证。</p>
<p style="color:#4b5563;font-size:13px;line-height:1.7">设备：%s<br>来源 IP：<code>%s</code><br>触发原因：%s<br>时间：%s</p>
<p style="color:#6b7280;font-size:12.5px">如非本人操作，请立即修改密码并在「安全性与登录」中撤销异常会话。</p>
</div>`, html.EscapeString(u.Name), html.EscapeString(u.Email), html.EscapeString(device), html.EscapeString(ip), html.EscapeString(reasonText), time.Now().Format("2006-01-02 15:04:05"))
	for _, to := range recipients {
		if err := a.sendSMTP(cfg, to, subject, text, htmlBody); err != nil {
			slog.Warn("发送高风险登录提醒邮件失败", "to", to, "error", err)
		}
	}
}
