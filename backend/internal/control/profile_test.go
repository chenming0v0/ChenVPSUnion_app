package control

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"strings"
	"testing"
	"time"
)

func TestProfilePrivacy(t *testing.T) {
	api := fixture(t, true)
	guest := &testApp{App: api.App, h: api.h}
	guest.call(t, "PATCH", "/me", M{"name": "new"}, 401)
	host := api.hostID(t, "profile-test")
	token := api.call(t, "POST", "/tokens", M{"name": "只读", "owner": "ops", "purpose": "inventory", "expiresAt": time.Now().Add(time.Hour), "serverIds": []string{host}, "scopes": []string{"server:read"}}, 200)
	guest.bearer = token["secret"].(string)
	guest.call(t, "PATCH", "/me", M{"name": "new"}, 403)
	for _, form := range []M{{}, {"name": nil}, {"name": " "}, {"name": "new", "role": "Admin"}, {"phone": "123"}, {"backupEmail": "abc"}, {"avatar": "data:image/jpeg;base64,ZmFrZQ=="}, {"timezone": "bogus"}, {"language": "unknown"}, {"role": "Admin"}} {
		api.call(t, "PATCH", "/me", form, 400)
	}
	var b bytes.Buffer
	if err := jpeg.Encode(&b, image.NewGray(image.Rect(0, 0, 8, 8)), nil); err != nil {
		t.Fatal(err)
	}
	values := map[string]string{"phone": "+86 13800001111", "backupEmail": "backup@example.org", "timezone": "Asia/Shanghai", "language": "zh-CN", "name": "新名字", "avatar": "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b.Bytes())}
	for k, v := range values {
		if api.call(t, "PATCH", "/me", M{k: v}, 200)["user"].(map[string]any)[k] != v {
			t.Fatal(k)
		}
	}
	me := api.call(t, "GET", "/me", nil, 200)["user"].(map[string]any)
	for k, v := range values {
		if me[k] != v {
			t.Fatal(k)
		}
	}
	var enc []byte
	if err := api.db.QueryRow(`SELECT profile_enc FROM users WHERE email=?`, ownerEmail).Scan(&enc); err != nil || len(enc) == 0 {
		t.Fatal(err)
	}
	members := api.request("GET", "/members", nil)
	if members.Code != 200 {
		t.Fatal(members.Code)
	}
	for _, k := range []string{"phone", "backupEmail", "avatar"} {
		if bytes.Contains(enc, []byte(values[k])) || strings.Contains(members.Body.String(), values[k]) {
			t.Fatal("private field leaked", k)
		}
	}
	if api.call(t, "PATCH", "/me", M{"avatar": ""}, 200)["user"].(map[string]any)["avatar"] != nil {
		t.Fatal("avatar not cleared")
	}
}
func TestProfilePasswordChange(t *testing.T) {
	api := fixture(t, true)
	mobile := api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass, "client": "android"}, 200)
	app := &testApp{App: api.App, h: api.h, bearer: mobile["accessToken"].(string)}
	const newPass = "changed-only-for-test"
	for _, form := range []M{{"newPassword": newPass, "password": "wrong"}, {"newPassword": testPass, "password": testPass}, {"newPassword": "short", "password": testPass}} {
		api.call(t, "PATCH", "/me", form, 400)
	}
	app.call(t, "GET", "/me", nil, 200)
	w := api.request("PATCH", "/me", M{"newPassword": newPass, "password": testPass})
	if w.Code != 200 || strings.Contains(w.Body.String(), newPass) || strings.Contains(w.Body.String(), testPass) || strings.Contains(w.Body.String(), "argon2") {
		t.Fatal("password change response", w.Code)
	}
	api.call(t, "GET", "/me", nil, 200)
	app.call(t, "GET", "/me", nil, 401)
	app.call(t, "POST", "/auth/refresh", M{"refreshToken": mobile["refreshToken"]}, 401)
	app.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass}, 401)
	app.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": newPass}, 200)
}
func TestProfileTwoFactorAndRollback(t *testing.T) {
	api := fixture(t, true)
	api.call(t, "POST", "/members", M{"email": "member@example.org", "name": "观察员", "password": testPass, "permissions": []string{"server:read"}, "serverIds": []string{}}, 200)
	seed := api.call(t, "POST", "/auth/totp/setup", M{"password": testPass}, 200)
	codes := api.call(t, "POST", "/auth/totp/enable", M{"code": currentCode(t, seed["secret"].(string))}, 200)["backupCodes"].([]any)
	f := M{"email": "MEMBER@example.org", "password": testPass}
	if api.call(t, "PATCH", "/me", f, 400)["code"] != "totp_required" {
		t.Fatal("missing 2FA challenge")
	}
	f["code"] = codes[0]
	api.call(t, "PATCH", "/me", f, 409)
	f["email"] = "new@example.org"
	if api.call(t, "PATCH", "/me", f, 200)["user"].(map[string]any)["email"] != f["email"] {
		t.Fatal("email not changed")
	}
	if api.call(t, "PATCH", "/me", M{"password": testPass, "newPassword": "another-test-value", "code": codes[0]}, 400)["code"] != "invalid_code" {
		t.Fatal("reused code accepted")
	}
	f["code"] = codes[1]
	api.call(t, "POST", "/auth/login", f, 200)
}

func TestProfileLimits(t *testing.T) {
	api := fixture(t, true)
	var d profileDetails
	for _, n := range []int{5, 6, 20, 21} {
		if (d.change("phone", strings.Repeat("1", n)) == nil) != (n >= 6 && n <= 20) {
			t.Fatal("phone length", n)
		}
	}
	for _, n := range []int{11, 12, 512, 513} {
		if (validateAccountPassword(strings.Repeat("a", n)) == nil) != (n >= 12 && n <= 512) {
			t.Fatal("password length", n)
		}
	}
	for _, width := range []int{1024, 1025} {
		var b bytes.Buffer
		if err := jpeg.Encode(&b, image.NewGray(image.Rect(0, 0, width, 8)), nil); err != nil {
			t.Fatal(err)
		}
		url := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b.Bytes())
		if validAvatar(url) != (width == 1024) || validAvatar(url+strings.Repeat("A", 48<<10)) {
			t.Fatal("avatar bounds", width)
		}
	}
	const changed = "owner-new@example.org"
	mobile := api.call(t, "POST", "/auth/login", M{"email": ownerEmail, "password": testPass, "client": "android"}, 200)
	app := &testApp{App: api.App, h: api.h, bearer: mobile["accessToken"].(string)}
	api.call(t, "PATCH", "/me", M{"email": changed, "password": testPass}, 200)
	app.call(t, "GET", "/me", nil, 401)
	app.call(t, "POST", "/auth/refresh", M{"refreshToken": mobile["refreshToken"]}, 401)
	invalid := M{"password": strings.Repeat("x", 513), "email": ownerEmail}
	for range 14 {
		api.call(t, "PATCH", "/me", invalid, 400)
	}
	if api.call(t, "PATCH", "/me", invalid, 429)["code"] != "rate_limited" {
		t.Fatal("rate limit not enforced")
	}
}
