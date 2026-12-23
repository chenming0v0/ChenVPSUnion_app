package control

import (
	"testing"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
)

func TestQRLoginFullFlowAndSingleUse(t *testing.T) {
	api := fixture(t, true)
	anon := &testApp{App: api.App, h: api.h}

	// 1. Desktop creates a QR session anonymously.
	created := anon.call(t, "POST", "/auth/qr/create", M{"remember": true}, 200)
	token, _ := created["token"].(string)
	secret, _ := created["secret"].(string)
	code, _ := created["code"].(string)
	payload, _ := created["qrPayload"].(string)
	if token == "" || secret == "" || len(code) != 6 || payload != "cvu-qr:"+token {
		t.Fatalf("unexpected qr create response: %#v", created)
	}

	// 2. Poll before scan -> waiting.
	polled := anon.call(t, "POST", "/auth/qr/poll", M{"token": token, "secret": secret}, 200)
	if polled["status"] != "waiting" {
		t.Fatalf("expected waiting, got %#v", polled)
	}

	// 3. Wrong secret cannot poll or see status.
	badPoll := anon.call(t, "POST", "/auth/qr/poll", M{"token": token, "secret": "wrong"}, 200)
	if badPoll["status"] != "expired" {
		t.Fatalf("expected expired for wrong secret, got %#v", badPoll)
	}

	// 4. Unauthenticated scan is rejected.
	anon.call(t, "POST", "/auth/qr/scan", M{"token": payload}, 401)

	// 5. Authenticated mobile scans QR payload.
	scanned := api.call(t, "POST", "/auth/qr/scan", M{"token": payload}, 200)
	if scanned["status"] != "scanned" || scanned["code"] != code {
		t.Fatalf("unexpected scan response: %#v", scanned)
	}

	// 6. Desktop poll now sees scanned.
	polled = anon.call(t, "POST", "/auth/qr/poll", M{"token": token, "secret": secret}, 200)
	if polled["status"] != "scanned" {
		t.Fatalf("expected scanned, got %#v", polled)
	}

	// 7. Mobile confirms with remember=false (session cookie).
	confirmed := api.call(t, "POST", "/auth/qr/confirm", M{"token": payload, "approve": true, "remember": false}, 200)
	if confirmed["status"] != "confirmed" {
		t.Fatalf("expected confirmed, got %#v", confirmed)
	}

	// 8. Desktop polls and receives real session + session cookie (MaxAge=0).
	w := anon.request("POST", "/auth/qr/poll", M{"token": token, "secret": secret})
	if w.Code != 200 {
		t.Fatalf("poll confirm returned %d: %s", w.Code, w.Body)
	}
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != "cvu_session" || cookies[0].MaxAge != 0 {
		t.Fatalf("expected session cookie MaxAge=0, got %#v", cookies)
	}
	anon.cookie = cookies[0]
	me := anon.call(t, "GET", "/me", nil, 200)
	if me["user"].(map[string]any)["email"] != ownerEmail {
		t.Fatalf("unexpected /me after qr login: %#v", me)
	}

	// 9. Replay poll must fail (single-use atomic consumption).
	replay := anon.call(t, "POST", "/auth/qr/poll", M{"token": token, "secret": secret}, 200)
	if replay["status"] != "expired" {
		t.Fatalf("expected expired on replay, got %#v", replay)
	}
}

func TestQRLoginRejectExpiryAndAndroid(t *testing.T) {
	api := fixture(t, true)
	anon := &testApp{App: api.App, h: api.h}

	// Reject flow
	created := anon.call(t, "POST", "/auth/qr/create", M{}, 200)
	token := created["token"].(string)
	secret := created["secret"].(string)
	api.call(t, "POST", "/auth/qr/scan", M{"token": token}, 200)
	api.call(t, "POST", "/auth/qr/confirm", M{"token": token, "approve": false}, 200)
	polled := anon.call(t, "POST", "/auth/qr/poll", M{"token": token, "secret": secret}, 200)
	if polled["status"] != "rejected" {
		t.Fatalf("expected rejected, got %#v", polled)
	}

	// Expired QR flow
	exp := anon.call(t, "POST", "/auth/qr/create", M{}, 200)
	expToken := exp["token"].(string)
	expSecret := exp["secret"].(string)
	if _, err := api.db.Exec(`UPDATE qr_login_sessions SET expires_at=? WHERE digest=?`, time.Now().Unix()-5, security.Digest(expToken)); err != nil {
		t.Fatal(err)
	}
	if p := anon.call(t, "POST", "/auth/qr/poll", M{"token": expToken, "secret": expSecret}, 200); p["status"] != "expired" {
		t.Fatalf("expected expired, got %#v", p)
	}
	api.call(t, "POST", "/auth/qr/scan", M{"token": expToken}, 410)

	// Android QR login returns bearer + refresh tokens and remembers 30 days on web remember=true
	mob := anon.call(t, "POST", "/auth/qr/create", M{"remember": true}, 200)
	mToken := mob["token"].(string)
	mSecret := mob["secret"].(string)
	api.call(t, "POST", "/auth/qr/scan", M{"token": mToken}, 200)
	api.call(t, "POST", "/auth/qr/confirm", M{"token": mToken, "approve": true, "remember": true}, 200)
	res := anon.call(t, "POST", "/auth/qr/poll", M{"token": mToken, "secret": mSecret, "client": "android"}, 200)
	sess, ok := res["session"].(map[string]any)
	if !ok || sess["accessToken"] == "" || sess["refreshToken"] == "" {
		t.Fatalf("expected android tokens in qr poll response: %#v", res)
	}
}

func TestQRCreateRequiresInitializedSystem(t *testing.T) {
	api := fixture(t, false)
	api.call(t, "POST", "/auth/qr/create", M{}, 409)
}
