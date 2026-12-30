package control

import (
	"bufio"
	"encoding/json"
	"net"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
)

func decodeJSON(raw []byte, dst any) error {
	return json.Unmarshal(raw, dst)
}

func startMockSMTP(t *testing.T) (host string, port int, messages func() []string) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	var mu sync.Mutex
	var bodies []string

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(c net.Conn) {
				defer c.Close()
				r := bufio.NewReader(c)
				_, _ = c.Write([]byte("220 mock.local ESMTP ready\r\n"))
				var inData bool
				var cur strings.Builder
				for {
					line, err := r.ReadString('\n')
					if err != nil {
						return
					}
					if inData {
						if strings.TrimRight(line, "\r\n") == "." {
							inData = false
							mu.Lock()
							bodies = append(bodies, cur.String())
							mu.Unlock()
							cur.Reset()
							_, _ = c.Write([]byte("250 OK\r\n"))
						} else {
							cur.WriteString(line)
						}
						continue
					}
					up := strings.ToUpper(strings.TrimSpace(line))
					switch {
					case strings.HasPrefix(up, "EHLO"), strings.HasPrefix(up, "HELO"):
						_, _ = c.Write([]byte("250-mock.local\r\n250 OK\r\n"))
					case strings.HasPrefix(up, "MAIL FROM"), strings.HasPrefix(up, "RCPT TO"):
						_, _ = c.Write([]byte("250 OK\r\n"))
					case up == "DATA":
						inData = true
						_, _ = c.Write([]byte("354 Start mail input\r\n"))
					case up == "QUIT":
						_, _ = c.Write([]byte("221 Bye\r\n"))
						return
					default:
						_, _ = c.Write([]byte("250 OK\r\n"))
					}
				}
			}(conn)
		}
	}()

	h, pStr, _ := net.SplitHostPort(ln.Addr().String())
	p, _ := strconv.Atoi(pStr)
	return h, p, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), bodies...)
	}
}

func TestMailSettingsPermissionsRedactionAndEmail2FA(t *testing.T) {
	api := fixture(t, true)
	host, port, getMessages := startMockSMTP(t)

	// Non-admin member cannot read or modify SMTP settings
	api.call(t, "POST", "/members", M{"email": "viewer@example.org", "name": "访客", "password": testPass, "permissions": []string{"server:read"}, "serverIds": []string{}}, 200)
	viewer := &testApp{App: api.App, h: api.h}
	vw := viewer.request("POST", "/auth/login", M{"email": "viewer@example.org", "password": testPass})
	if vw.Code != 200 {
		t.Fatal(vw.Body)
	}
	viewer.cookie = vw.Result().Cookies()[0]
	viewer.call(t, "GET", "/settings/mail", nil, 403)
	viewer.call(t, "PUT", "/settings/mail", M{"enabled": true, "host": host, "port": port, "security": "none", "fromEmail": "ops@example.org"}, 403)

	// Owner saves SMTP config using placeholder password
	saved := api.call(t, "PUT", "/settings/mail", M{
		"enabled":          true,
		"host":             host,
		"port":             port,
		"security":         "none",
		"username":         "",
		"password":         "demo-smtp-auth-placeholder",
		"fromName":         "辰林测试",
		"fromEmail":        "ops@example.org",
		"riskAlertEnabled": true,
	}, 200)
	if saved["hasPassword"] != true {
		t.Fatalf("expected hasPassword=true, got %v", saved)
	}
	if _, leaked := saved["password"]; leaked {
		t.Fatal("SMTP password must never be returned in API response")
	}

	// Send test email
	api.call(t, "POST", "/settings/mail/test", M{"to": ownerEmail}, 200)
	msgs := getMessages()
	if len(msgs) != 1 || !strings.Contains(msgs[0], "ops@example.org") {
		t.Fatalf("expected 1 test email, got %d", len(msgs))
	}

	// Enable 2FA + Email 2FA and complete login with mailed 6-digit code
	api.call(t, "PATCH", "/auth/security", M{"twoFactorEnabled": true, "email2faEnabled": true}, 200)
	ch := api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	chToken := ch["challengeToken"].(string)
	api.call(t, "POST", "/auth/2fa/email/send", M{"challengeToken": chToken}, 200)
	msgs = getMessages()
	if len(msgs) != 2 {
		t.Fatalf("expected 2 emails (test + 2fa code), got %d", len(msgs))
	}
	re := regexp.MustCompile(`\b(\d{6})\b`)
	match := re.FindStringSubmatch(msgs[1])
	if len(match) < 2 {
		t.Fatalf("could not extract 6-digit code from email body:\n%s", msgs[1])
	}
	api.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": chToken, "method": "email", "code": match[1]}, 200)
}
