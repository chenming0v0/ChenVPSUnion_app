package control

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestOfflineCodeGenerationAndReplay(t *testing.T) {
	api := fixture(t, true)
	seedRes := api.call(t, "GET", "/auth/offline-code/seed", nil, 200)
	seedB64 := seedRes["seedBase64"].(string)
	seed, err := base64.StdEncoding.DecodeString(seedB64)
	if err != nil || len(seed) != 32 {
		t.Fatalf("seed invalid: %v len=%d", err, len(seed))
	}
	win := time.Now().Unix() / offlineWindowSeconds
	code1 := computeOfflineCode(seed, win, 1)
	if len(code1) != 10 {
		t.Fatalf("code length expected 10, got %q", code1)
	}
	formatted := code1[:4] + " " + code1[4:7] + " " + code1[7:]

	api.call(t, "PATCH", "/auth/security", M{"twoFactorEnabled": true}, 200)
	client := &testApp{App: api.App, h: api.h}
	ch := client.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	if ch["code"] != "totp_required" {
		t.Fatalf("expected totp_required, got %v", ch)
	}
	token := ch["challengeToken"].(string)

	// Consume offline code once
	client.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": token, "method": "offline_code", "code": formatted, "trustDevice": false}, 200)

	// Replay same code must fail
	ch2 := client.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	client.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch2["challengeToken"], "method": "offline_code", "code": code1}, 401)

	// Slot 2 still works
	code2 := computeOfflineCode(seed, win, 2)
	client.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch2["challengeToken"], "method": "offline_code", "code": code2}, 200)

	// Rotate invalidates previous seed codes
	rot := api.call(t, "POST", "/auth/offline-code/rotate", M{}, 200)
	newSeed, _ := base64.StdEncoding.DecodeString(rot["seedBase64"].(string))
	newCode := computeOfflineCode(newSeed, win, 1)
	ch3 := client.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	client.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch3["challengeToken"], "method": "offline_code", "code": code1}, 401)
	client.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch3["challengeToken"], "method": "offline_code", "code": newCode}, 200)
}

func TestPasskeyBiometricRegisterAndLogin(t *testing.T) {
	api := fixture(t, true)
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	pubDER, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		t.Fatal(err)
	}
	pubB64 := base64.StdEncoding.EncodeToString(pubDER)

	begin := api.call(t, "POST", "/auth/passkey/register/begin", M{}, 200)
	challenge := begin["challenge"].(string)
	sum := sha256.Sum256([]byte(challenge))
	sig, err := ecdsa.SignASN1(rand.Reader, priv, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	pk := api.call(t, "POST", "/auth/passkey/register/finish", M{
		"challenge":       challenge,
		"name":            "测试指纹设备",
		"kind":            "android_biometric",
		"credentialId":    "cvu.bio.test01",
		"publicKey":       pubB64,
		"signature":       base64.StdEncoding.EncodeToString(sig),
		"enableTwoFactor": true,
	}, 200)
	pkID := pk["id"].(string)

	// Enable skip password
	api.call(t, "PATCH", "/auth/security", M{"skipPasswordEnabled": true}, 200)

	// Passwordless 1-step login
	loginBegin := api.call(t, "POST", "/auth/passkey/login/begin", M{"email": ownerEmail}, 200)
	lChal := loginBegin["challenge"].(string)
	lSum := sha256.Sum256([]byte(lChal))
	lSig, _ := ecdsa.SignASN1(rand.Reader, priv, lSum[:])
	res := api.call(t, "POST", "/auth/passkey/login/finish", M{
		"challenge":    lChal,
		"kind":         "android_biometric",
		"credentialId": "cvu.bio.test01",
		"signature":    base64.StdEncoding.EncodeToString(lSig),
		"client":       "android",
	}, 200)
	if res["accessToken"] == "" || res["trustedDeviceToken"] == "" {
		t.Fatalf("missing android tokens after passkey login: %v", res)
	}

	// Removing last passkey automatically turns off skipPasswordEnabled
	api.call(t, "DELETE", "/auth/passkey/"+pkID, nil, 200)
	ov := api.call(t, "GET", "/auth/security", nil, 200)
	if ov["skipPasswordEnabled"].(bool) {
		t.Fatal("skipPasswordEnabled should reset when last passkey removed")
	}
}

func TestGooglePromptNumberMatchingAndTrustedDevice(t *testing.T) {
	api := fixture(t, true)
	api.call(t, "PATCH", "/auth/security", M{"twoFactorEnabled": true, "prompt2faEnabled": true}, 200)

	// Start login from another client (no trusted device cookie)
	client := &testApp{App: api.App, h: api.h}
	ch := client.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	if ch["code"] != "totp_required" {
		t.Fatalf("expected totp_required, got %v", ch)
	}
	chToken := ch["challengeToken"].(string)
	num := int(ch["promptNumber"].(float64))

	// Owner sees pending prompt
	promptsResp := api.request("GET", "/auth/2fa/prompts", nil)
	if promptsResp.Code != 200 || !strings.Contains(promptsResp.Body.String(), `"choices"`) {
		t.Fatalf("unexpected prompts response: %d %s", promptsResp.Code, promptsResp.Body)
	}
	var prompts []struct {
		ID string `json:"id"`
	}
	if err := decodeJSON(promptsResp.Body.Bytes(), &prompts); err != nil || len(prompts) != 1 {
		t.Fatalf("expected 1 pending prompt, got %v (%v)", prompts, err)
	}

	// Wrong number rejects the prompt
	api.call(t, "POST", "/auth/2fa/prompt/respond", M{"challengeId": prompts[0].ID, "approve": true, "number": num + 1}, 400)
	poll := client.call(t, "POST", "/auth/2fa/prompt/poll", M{"challengeToken": chToken}, 200)
	if poll["status"] != "rejected" {
		t.Fatalf("expected rejected after mismatch, got %v", poll)
	}

	// Fresh challenge: approve with exact number and get trusted cookie
	ch2 := client.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	chToken2 := ch2["challengeToken"].(string)
	num2 := int(ch2["promptNumber"].(float64))
	prompts2 := api.request("GET", "/auth/2fa/prompts", nil)
	prompts = nil
	_ = decodeJSON(prompts2.Body.Bytes(), &prompts)
	api.call(t, "POST", "/auth/2fa/prompt/respond", M{"challengeId": prompts[0].ID, "approve": true, "number": num2, "biometricVerified": true}, 200)

	pollW := client.request("POST", "/auth/2fa/prompt/poll", M{"challengeToken": chToken2, "trustDevice": true})
	if pollW.Code != 200 || !strings.Contains(pollW.Body.String(), `"approved"`) {
		t.Fatalf("poll failed: %d %s", pollW.Code, pollW.Body)
	}
	var trustedCookie *http.Cookie
	for _, c := range pollW.Result().Cookies() {
		if c.Name == trustedCookieName {
			trustedCookie = c
		}
	}
	if trustedCookie == nil {
		t.Fatal("expected trusted device cookie to be set")
	}

	// Subsequent login with trusted device cookie skips 2FA on low risk
	r := httptest.NewRequest("POST", "/api/v1/auth/login", strings.NewReader(`{"email":"`+ownerEmail+`","password":"`+testPass+`"}`))
	r.Header.Set("Content-Type", "application/json")
	r.AddCookie(trustedCookie)
	w := httptest.NewRecorder()
	api.h.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatalf("trusted device should bypass 2FA on low risk, got %d: %s", w.Code, w.Body)
	}

	// Sliding 30-day renewal check: age last_seen_at > 24h and call /me
	oldSeen := time.Now().Add(-25 * time.Hour).Unix()
	if _, err := api.db.Exec(`UPDATE sessions SET last_seen_at=?`, oldSeen); err != nil {
		t.Fatal(err)
	}
	meW := api.request("GET", "/me", nil)
	if meW.Code != 200 {
		t.Fatalf("/me failed: %d", meW.Code)
	}
	var refreshedSeen int64
	if err := api.db.QueryRow(`SELECT max(last_seen_at) FROM sessions`).Scan(&refreshedSeen); err != nil || refreshedSeen <= oldSeen {
		t.Fatalf("expected sliding renewal to bump last_seen_at, got %d (old %d)", refreshedSeen, oldSeen)
	}
}

func TestBackupCodesEightDigitRegenerateAndConsume(t *testing.T) {
	api := fixture(t, true)
	api.call(t, "PATCH", "/auth/security", M{"twoFactorEnabled": true}, 200)
	res := api.call(t, "POST", "/auth/backup-codes/regenerate", M{"password": testPass}, 200)
	codes := res["backupCodes"].([]any)
	if len(codes) != 10 {
		t.Fatalf("expected 10 backup codes, got %d", len(codes))
	}
	first := codes[0].(string)
	if len(strings.ReplaceAll(first, " ", "")) != 8 {
		t.Fatalf("expected 8-digit backup code, got %q", first)
	}
	ch := api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	api.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch["challengeToken"], "method": "backup", "code": first}, 200)
	// Reuse rejected
	ch2 := api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	api.call(t, "POST", "/auth/2fa/verify", M{"challengeToken": ch2["challengeToken"], "method": "backup", "code": first}, 401)
}
