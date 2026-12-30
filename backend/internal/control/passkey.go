package control

import (
	"bytes"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

type pkChallenge struct {
	userID    string
	purpose   string // "register" | "login" | "2fa"
	rpID      string
	expiresAt time.Time
}

type pkChallengeStore struct {
	mu    sync.Mutex
	items map[string]pkChallenge
}

var passkeyChallenges pkChallengeStore

func (s *pkChallengeStore) put(purpose, userID, rpID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.items == nil {
		s.items = make(map[string]pkChallenge)
	}
	now := time.Now()
	for k, v := range s.items {
		if now.After(v.expiresAt) {
			delete(s.items, k)
		}
	}
	token := base64.RawURLEncoding.EncodeToString(security.Random(32))
	s.items[token] = pkChallenge{userID: userID, purpose: purpose, rpID: rpID, expiresAt: now.Add(5 * time.Minute)}
	return token
}

func (s *pkChallengeStore) take(token, purpose string) (pkChallenge, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c, ok := s.items[token]
	delete(s.items, token)
	if !ok || c.purpose != purpose || time.Now().After(c.expiresAt) {
		return pkChallenge{}, false
	}
	return c, true
}

func (a *App) requestRPID(r *http.Request) string {
	if origin := r.Header.Get("Origin"); origin != "" {
		if u, err := url.Parse(origin); err == nil && u.Hostname() != "" {
			return u.Hostname()
		}
	}
	if a.cfg.PublicURL != "" {
		if u, err := url.Parse(a.cfg.PublicURL); err == nil && u.Hostname() != "" {
			return u.Hostname()
		}
	}
	host := r.Host
	if h, _, err := net.SplitHostPort(host); err == nil {
		return h
	}
	return host
}

func (a *App) originAllowed(r *http.Request, origin string) bool {
	if origin == "" {
		return false
	}
	if origin == a.sameOrigin(r) {
		return true
	}
	return slices.Contains(a.cfg.Origins, origin)
}

// 轻量 CBOR 解码器（仅用于解析 WebAuthn attestationObject 与 COSE 公钥）
func decodeCBOR(data []byte) (any, []byte, error) {
	if len(data) == 0 {
		return nil, nil, errors.New("CBOR 数据为空")
	}
	major := data[0] >> 5
	info := data[0] & 0x1f
	rest := data[1:]
	readLen := func() (uint64, error) {
		switch {
		case info < 24:
			return uint64(info), nil
		case info == 24:
			if len(rest) < 1 {
				return 0, errors.New("CBOR 长度不足")
			}
			v := uint64(rest[0])
			rest = rest[1:]
			return v, nil
		case info == 25:
			if len(rest) < 2 {
				return 0, errors.New("CBOR 长度不足")
			}
			v := uint64(binary.BigEndian.Uint16(rest[:2]))
			rest = rest[2:]
			return v, nil
		case info == 26:
			if len(rest) < 4 {
				return 0, errors.New("CBOR 长度不足")
			}
			v := uint64(binary.BigEndian.Uint32(rest[:4]))
			rest = rest[4:]
			return v, nil
		case info == 27:
			if len(rest) < 8 {
				return 0, errors.New("CBOR 长度不足")
			}
			v := binary.BigEndian.Uint64(rest[:8])
			rest = rest[8:]
			return v, nil
		default:
			return 0, errors.New("不支持的 CBOR 长度编码")
		}
	}
	n, err := readLen()
	if err != nil {
		return nil, nil, err
	}
	switch major {
	case 0:
		return int64(n), rest, nil
	case 1:
		return -1 - int64(n), rest, nil
	case 2:
		if uint64(len(rest)) < n {
			return nil, nil, errors.New("CBOR 字节串截断")
		}
		b := make([]byte, n)
		copy(b, rest[:n])
		return b, rest[n:], nil
	case 3:
		if uint64(len(rest)) < n {
			return nil, nil, errors.New("CBOR 文本截断")
		}
		s := string(rest[:n])
		return s, rest[n:], nil
	case 4:
		arr := make([]any, 0, n)
		for range n {
			var v any
			v, rest, err = decodeCBOR(rest)
			if err != nil {
				return nil, nil, err
			}
			arr = append(arr, v)
		}
		return arr, rest, nil
	case 5:
		m := make(map[any]any, n)
		for range n {
			var k, v any
			k, rest, err = decodeCBOR(rest)
			if err != nil {
				return nil, nil, err
			}
			v, rest, err = decodeCBOR(rest)
			if err != nil {
				return nil, nil, err
			}
			switch tk := k.(type) {
			case []byte:
				m[string(tk)] = v
			default:
				m[k] = v
			}
		}
		return m, rest, nil
	case 7:
		return n, rest, nil
	default:
		return nil, nil, errors.New("不支持的 CBOR 类型")
	}
}

func parseCOSEPublicKey(coseBytes []byte) ([]byte, int, error) {
	raw, _, err := decodeCBOR(coseBytes)
	if err != nil {
		return nil, 0, err
	}
	m, ok := raw.(map[any]any)
	if !ok {
		return nil, 0, errors.New("COSE 公钥格式无效")
	}
	algVal, ok := m[int64(3)].(int64)
	if !ok {
		return nil, 0, errors.New("COSE 算法缺失")
	}
	switch algVal {
	case -7: // ES256 (P-256)
		x, okX := m[int64(-2)].([]byte)
		y, okY := m[int64(-3)].([]byte)
		if !okX || !okY || len(x) == 0 || len(y) == 0 {
			return nil, 0, errors.New("ES256 公钥坐标缺失")
		}
		pub := &ecdsa.PublicKey{Curve: elliptic.P256(), X: new(big.Int).SetBytes(x), Y: new(big.Int).SetBytes(y)}
		der, err := x509.MarshalPKIXPublicKey(pub)
		return der, -7, err
	case -257: // RS256
		nb, okN := m[int64(-1)].([]byte)
		eb, okE := m[int64(-2)].([]byte)
		if !okN || !okE {
			return nil, 0, errors.New("RS256 公钥参数缺失")
		}
		e := int(new(big.Int).SetBytes(eb).Int64())
		pub := &rsa.PublicKey{N: new(big.Int).SetBytes(nb), E: e}
		der, err := x509.MarshalPKIXPublicKey(pub)
		return der, -257, err
	default:
		return nil, 0, errors.New("仅支持 ES256 或 RS256 通行密钥")
	}
}

func verifySPKISignature(spki []byte, alg int, digest []byte, sig []byte) bool {
	pub, err := x509.ParsePKIXPublicKey(spki)
	if err != nil {
		return false
	}
	switch alg {
	case -7:
		ecPub, ok := pub.(*ecdsa.PublicKey)
		if !ok {
			return false
		}
		return ecdsa.VerifyASN1(ecPub, digest, sig)
	case -257:
		rsaPub, ok := pub.(*rsa.PublicKey)
		if !ok {
			return false
		}
		return rsa.VerifyPKCS1v15(rsaPub, crypto.SHA256, digest, sig) == nil
	default:
		return false
	}
}

func parseAttestation(attObjB64 string) (credID []byte, spki []byte, alg int, signCount uint32, rpHash []byte, flags byte, err error) {
	attBytes, err := base64.RawURLEncoding.DecodeString(attObjB64)
	if err != nil {
		attBytes, err = base64.StdEncoding.DecodeString(attObjB64)
		if err != nil {
			return nil, nil, 0, 0, nil, 0, bad("通行密钥证明编码有误")
		}
	}
	obj, _, err := decodeCBOR(attBytes)
	if err != nil {
		return nil, nil, 0, 0, nil, 0, bad("无法解析通行密钥证明")
	}
	m, ok := obj.(map[any]any)
	if !ok {
		return nil, nil, 0, 0, nil, 0, bad("通行密钥证明结构无效")
	}
	authData, ok := m["authData"].([]byte)
	if !ok || len(authData) < 55 {
		return nil, nil, 0, 0, nil, 0, bad("认证数据长度不足")
	}
	rpHash = authData[:32]
	flags = authData[32]
	if flags&0x01 == 0 || flags&0x40 == 0 {
		return nil, nil, 0, 0, nil, 0, bad("认证数据缺少必要标志位")
	}
	signCount = binary.BigEndian.Uint32(authData[33:37])
	// Skip 16-byte AAGUID at 37..53
	idLen := int(binary.BigEndian.Uint16(authData[53:55]))
	if len(authData) < 55+idLen {
		return nil, nil, 0, 0, nil, 0, bad("凭据 ID 截断")
	}
	credID = authData[55 : 55+idLen]
	coseBytes := authData[55+idLen:]
	spki, alg, err = parseCOSEPublicKey(coseBytes)
	if err != nil {
		return nil, nil, 0, 0, nil, 0, bad(err.Error())
	}
	return credID, spki, alg, signCount, rpHash, flags, nil
}

func decodeB64Any(s string) ([]byte, error) {
	if b, err := base64.RawURLEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	return base64.StdEncoding.DecodeString(s)
}

func (a *App) listPasskeys(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	return store.List(a.db, `SELECT id,name,kind,transports,created_at,last_used_at FROM passkeys WHERE user_id=? ORDER BY created_at DESC`, func(rows *sql.Rows, m *M) error {
		var id, name, kind, transports, createdAt, lastUsed string
		if err := rows.Scan(&id, &name, &kind, &transports, &createdAt, &lastUsed); err != nil {
			return err
		}
		*m = M{"id": id, "name": name, "kind": kind, "transports": transports, "createdAt": createdAt, "lastUsedAt": lastUsed}
		return nil
	}, p.ID)
}

func (a *App) passkeyRegisterBegin(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	rpID := a.requestRPID(r)
	challenge := passkeyChallenges.put("register", p.ID, rpID)
	existing, err := store.Strings(a.db, `SELECT credential_id FROM passkeys WHERE user_id=?`, p.ID)
	if err != nil {
		return nil, err
	}
	excludes := make([]M, 0, len(existing))
	for _, cid := range existing {
		excludes = append(excludes, M{"type": "public-key", "id": cid})
	}
	return M{
		"challenge": challenge,
		"rp":        M{"name": "ChenVPSUnion", "id": rpID},
		"user": M{
			"id":          base64.RawURLEncoding.EncodeToString([]byte(p.ID)),
			"name":        p.Email,
			"displayName": p.Name,
		},
		"pubKeyCredParams": []M{
			{"type": "public-key", "alg": -7},
			{"type": "public-key", "alg": -257},
		},
		"timeout":            120000,
		"excludeCredentials": excludes,
		"authenticatorSelection": M{
			"userVerification":   "preferred",
			"residentKey":        "preferred",
			"requireResidentKey": false,
		},
	}, nil
}

func (a *App) passkeyRegisterFinish(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	var f struct {
		Challenge         string `json:"challenge"`
		Name              string `json:"name"`
		Kind              string `json:"kind"`
		CredentialID      string `json:"credentialId"`
		AttestationObject string `json:"attestationObject"`
		ClientDataJSON    string `json:"clientDataJSON"`
		PublicKey         string `json:"publicKey"`
		Signature         string `json:"signature"`
		Transports        string `json:"transports"`
		EnableTwoFactor   bool   `json:"enableTwoFactor"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	ch, ok := passkeyChallenges.take(f.Challenge, "register")
	if !ok || ch.userID != p.ID {
		return nil, bad("通行密钥注册挑战已过期，请重试")
	}
	name := strings.TrimSpace(f.Name)
	if name == "" {
		name = friendlyDevice(r.UserAgent())
	}
	if len(name) > 80 {
		name = name[:80]
	}
	var credIDB64 string
	var spki []byte
	var alg int
	var signCount uint32
	kind := f.Kind
	if kind == "" {
		kind = "webauthn"
	}

	if kind == "android_biometric" {
		pubBytes, err := decodeB64Any(f.PublicKey)
		if err != nil {
			return nil, bad("生物识别公钥编码无效")
		}
		sigBytes, err := decodeB64Any(f.Signature)
		if err != nil {
			return nil, bad("生物识别签名编码无效")
		}
		challengeBytes := []byte(f.Challenge)
		sum := sha256.Sum256(challengeBytes)
		if !verifySPKISignature(pubBytes, -7, sum[:], sigBytes) {
			return nil, failure{400, "生物识别签名校验失败", "invalid_signature"}
		}
		credIDB64 = strings.TrimSpace(f.CredentialID)
		if credIDB64 == "" {
			credIDB64 = security.ID()
		}
		spki = pubBytes
		alg = -7
	} else {
		kind = "webauthn"
		clientRaw, err := decodeB64Any(f.ClientDataJSON)
		if err != nil {
			return nil, bad("clientDataJSON 编码有误")
		}
		var cd struct {
			Type      string `json:"type"`
			Challenge string `json:"challenge"`
			Origin    string `json:"origin"`
		}
		if err := json.Unmarshal(clientRaw, &cd); err != nil {
			return nil, bad("clientDataJSON 解析失败")
		}
		if cd.Type != "webauthn.create" || !security.Equal(cd.Challenge, f.Challenge) || !a.originAllowed(r, cd.Origin) {
			return nil, bad("通行密钥注册来源或挑战校验失败")
		}
		rawID, parsedSPKI, parsedAlg, sc, rpHash, _, err := parseAttestation(f.AttestationObject)
		if err != nil {
			return nil, err
		}
		wantRP := sha256.Sum256([]byte(ch.rpID))
		if !bytes.Equal(rpHash, wantRP[:]) {
			return nil, bad("通行密钥域名不匹配")
		}
		credIDB64 = base64.RawURLEncoding.EncodeToString(rawID)
		spki = parsedSPKI
		alg = parsedAlg
		signCount = sc
	}

	id := security.ID()
	now := stamp()
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(
			`INSERT INTO passkeys(id,user_id,name,kind,credential_id,public_key,alg,sign_count,transports,created_at,last_used_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			id, p.ID, name, kind, credIDB64, spki, alg, signCount, f.Transports, now, "",
		); e != nil {
			if strings.Contains(strings.ToLower(e.Error()), "unique") {
				return conflict("该通行密钥已绑定")
			}
			return e
		}
		if f.EnableTwoFactor {
			if _, e := tx.Exec(`UPDATE users SET two_factor_enabled=1,two_factor_since=CASE WHEN two_factor_since='' THEN ? ELSE two_factor_since END WHERE id=?`, now, p.ID); e != nil {
				return e
			}
		}
		return a.record(tx, r, p, "passkey.add", name, "")
	})
	if err != nil {
		return nil, err
	}
	return M{"id": id, "name": name, "kind": kind, "createdAt": now}, nil
}

func (a *App) deletePasskey(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	id := param(r, "id")
	err := store.Update(a.db, func(tx *sql.Tx) error {
		var name string
		if e := tx.QueryRow(`DELETE FROM passkeys WHERE id=? AND user_id=? RETURNING name`, id, p.ID).Scan(&name); e != nil {
			return e
		}
		var remaining int
		if e := tx.QueryRow(`SELECT count(*) FROM passkeys WHERE user_id=?`, p.ID).Scan(&remaining); e != nil {
			return e
		}
		if remaining == 0 {
			if _, e := tx.Exec(`UPDATE users SET skip_password=0 WHERE id=?`, p.ID); e != nil {
				return e
			}
		}
		return a.record(tx, r, p, "passkey.remove", name, "")
	})
	return nil, err
}

func (a *App) passkeyLoginBegin(_ http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		Email          string `json:"email"`
		ChallengeToken string `json:"challengeToken"`
	}
	if r.ContentLength > 0 {
		if err := decode(r, &f); err != nil {
			return nil, err
		}
	}
	var userID string
	purpose := "login"
	if f.ChallengeToken != "" {
		var exp int64
		var state string
		err := a.db.QueryRow(`SELECT user_id,state,expires_at FROM login_challenges WHERE token_digest=?`, security.Digest(f.ChallengeToken)).Scan(&userID, &state, &exp)
		if err != nil || state != "pending" || exp <= time.Now().Unix() {
			return nil, failure{401, "验证会话已失效，请重新登录", "challenge_expired"}
		}
		purpose = "2fa"
	} else if email := strings.TrimSpace(f.Email); email != "" {
		_ = a.db.QueryRow(`SELECT id FROM users WHERE email=? AND status='active'`, email).Scan(&userID)
	}
	rpID := a.requestRPID(r)
	challenge := passkeyChallenges.put(purpose, userID, rpID)
	allow := make([]M, 0)
	if userID != "" {
		rows, err := a.db.Query(`SELECT credential_id,kind,transports FROM passkeys WHERE user_id=?`, userID)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var cid, kind, transports string
				if rows.Scan(&cid, &kind, &transports) == nil {
					item := M{"type": "public-key", "id": cid, "kind": kind}
					if transports != "" {
						item["transports"] = strings.Split(transports, ",")
					}
					allow = append(allow, item)
				}
			}
		}
	}
	return M{
		"challenge":        challenge,
		"rpId":             rpID,
		"timeout":          120000,
		"userVerification": "preferred",
		"allowCredentials": allow,
	}, nil
}

func (a *App) passkeyLoginFinish(w http.ResponseWriter, r *http.Request, _ principal) (any, error) {
	var f struct {
		Challenge         string `json:"challenge"`
		ChallengeToken    string `json:"challengeToken"`
		Kind              string `json:"kind"`
		CredentialID      string `json:"credentialId"`
		AuthenticatorData string `json:"authenticatorData"`
		ClientDataJSON    string `json:"clientDataJSON"`
		Signature         string `json:"signature"`
		Remember          *bool  `json:"remember"`
		TrustDevice       *bool  `json:"trustDevice"`
		Client            string `json:"client"`
	}
	if err := decode(r, &f); err != nil {
		return nil, err
	}
	purpose := "login"
	if f.ChallengeToken != "" {
		purpose = "2fa"
	}
	ch, ok := passkeyChallenges.take(f.Challenge, purpose)
	if !ok {
		return nil, failure{401, "通行密钥登录挑战已过期，请重试", "challenge_expired"}
	}
	var pkID, userID, pkName, pkKind string
	var pubKey []byte
	var alg int
	var oldCount uint32
	err := a.db.QueryRow(
		`SELECT id,user_id,name,kind,public_key,alg,sign_count FROM passkeys WHERE credential_id=?`,
		f.CredentialID,
	).Scan(&pkID, &userID, &pkName, &pkKind, &pubKey, &alg, &oldCount)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, failure{401, "未找到已绑定的通行密钥", "credentials"}
	}
	if err != nil {
		return nil, err
	}
	if ch.userID != "" && ch.userID != userID {
		return nil, failure{401, "通行密钥与当前账号不匹配", "credentials"}
	}

	var newCount uint32 = oldCount
	if pkKind == "android_biometric" || f.Kind == "android_biometric" {
		sigBytes, err := decodeB64Any(f.Signature)
		if err != nil {
			return nil, failure{401, "生物识别签名格式有误", "credentials"}
		}
		sum := sha256.Sum256([]byte(f.Challenge))
		if !verifySPKISignature(pubKey, alg, sum[:], sigBytes) {
			return nil, failure{401, "生物识别验证失败", "credentials"}
		}
	} else {
		clientRaw, err := decodeB64Any(f.ClientDataJSON)
		if err != nil {
			return nil, failure{401, "验证数据编码有误", "credentials"}
		}
		var cd struct {
			Type      string `json:"type"`
			Challenge string `json:"challenge"`
			Origin    string `json:"origin"`
		}
		if err := json.Unmarshal(clientRaw, &cd); err != nil || cd.Type != "webauthn.get" || !security.Equal(cd.Challenge, f.Challenge) || !a.originAllowed(r, cd.Origin) {
			return nil, failure{401, "通行密钥验证来源或挑战无效", "credentials"}
		}
		authData, err := decodeB64Any(f.AuthenticatorData)
		if err != nil || len(authData) < 37 {
			return nil, failure{401, "认证数据无效", "credentials"}
		}
		wantRP := sha256.Sum256([]byte(ch.rpID))
		if !bytes.Equal(authData[:32], wantRP[:]) || authData[32]&0x01 == 0 {
			return nil, failure{401, "通行密钥域名或用户确认校验失败", "credentials"}
		}
		newCount = binary.BigEndian.Uint32(authData[33:37])
		if oldCount > 0 && newCount > 0 && newCount <= oldCount {
			return nil, failure{401, "检测到异常的通行密钥计数，请重新绑定", "credentials"}
		}
		sigBytes, err := decodeB64Any(f.Signature)
		if err != nil {
			return nil, failure{401, "签名编码无效", "credentials"}
		}
		cdHash := sha256.Sum256(clientRaw)
		signed := append(append([]byte(nil), authData...), cdHash[:]...)
		digest := sha256.Sum256(signed)
		if !verifySPKISignature(pubKey, alg, digest[:], sigBytes) {
			return nil, failure{401, "通行密钥签名校验失败", "credentials"}
		}
	}

	remember := f.Remember == nil || *f.Remember
	trust := f.TrustDevice == nil || *f.TrustDevice
	android := f.Client == "android"
	var out sessionResponse
	err = store.Update(a.db, func(tx *sql.Tx) error {
		if f.ChallengeToken != "" {
			res, e := tx.Exec(`UPDATE login_challenges SET state='consumed' WHERE token_digest=? AND user_id=? AND state='pending' AND expires_at>?`, security.Digest(f.ChallengeToken), userID, time.Now().Unix())
			if e != nil {
				return e
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return failure{401, "验证会话已失效，请重新登录", "challenge_expired"}
			}
		}
		u, e := getUser(tx, userID)
		if e != nil || u.Status != "active" {
			return unauthorized
		}
		if _, e = tx.Exec(`UPDATE passkeys SET sign_count=?,last_used_at=? WHERE id=?`, newCount, stamp(), pkID); e != nil {
			return e
		}
		out, e = a.newSessionWithRemember(tx, r, u, android, remember)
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
		return a.record(tx, r, principal{user: u}, "passkey.login", pkName, "")
	})
	return a.finishSession(w, r, out, err)
}
