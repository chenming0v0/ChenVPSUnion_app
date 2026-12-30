package control

import (
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/security"
	"github.com/chenming0v0/ChenVPSUnion_app/backend/internal/store"
)

const offlineWindowSeconds = 900

func computeOfflineCode(seed []byte, window int64, slot int) string {
	msg := "cvu-offline-v1:" + strconv.FormatInt(window, 10) + ":" + strconv.Itoa(slot)
	mac := hmac.New(sha256.New, seed)
	mac.Write([]byte(msg))
	sum := mac.Sum(nil)
	offset := int(sum[31] & 0x0f)
	val := (uint64(sum[offset]&0x7f) << 32) |
		(uint64(sum[offset+1]) << 24) |
		(uint64(sum[offset+2]) << 16) |
		(uint64(sum[offset+3]) << 8) |
		uint64(sum[offset+4])
	return fmt.Sprintf("%010d", val%10_000_000_000)
}

func (a *App) loadOfflineSeed(q store.Queryer, userID string) ([]byte, string, error) {
	var box []byte
	var updatedAt string
	if err := q.QueryRow(`SELECT offline_seed_enc,offline_seed_updated_at FROM users WHERE id=?`, userID).Scan(&box, &updatedAt); err != nil {
		return nil, "", err
	}
	if len(box) == 0 {
		return nil, "", nil
	}
	raw, err := a.vault.Open("offline_seed:"+userID, box)
	if err != nil {
		return nil, "", err
	}
	seed, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		return nil, "", err
	}
	return seed, updatedAt, nil
}

func (a *App) ensureOfflineSeed(userID string) ([]byte, string, error) {
	seed, updatedAt, err := a.loadOfflineSeed(a.db, userID)
	if err != nil {
		return nil, "", err
	}
	if len(seed) == 32 {
		return seed, updatedAt, nil
	}
	newSeed := security.Random(32)
	b64 := base64.StdEncoding.EncodeToString(newSeed)
	now := stamp()
	err = store.Update(a.db, func(tx *sql.Tx) error {
		cur, curUpdated, e := a.loadOfflineSeed(tx, userID)
		if e != nil {
			return e
		}
		if len(cur) == 32 {
			newSeed = cur
			now = curUpdated
			return nil
		}
		_, e = tx.Exec(`UPDATE users SET offline_seed_enc=?,offline_seed_updated_at=? WHERE id=?`, a.vault.Seal("offline_seed:"+userID, b64), now, userID)
		return e
	})
	return newSeed, now, err
}

func (a *App) getOfflineCodeSeed(_ http.ResponseWriter, _ *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	seed, updatedAt, err := a.ensureOfflineSeed(p.ID)
	if err != nil {
		return nil, err
	}
	return M{
		"seedBase64":    base64.StdEncoding.EncodeToString(seed),
		"windowSeconds": offlineWindowSeconds,
		"updatedAt":     updatedAt,
	}, nil
}

func (a *App) rotateOfflineCodeSeed(_ http.ResponseWriter, r *http.Request, p principal) (any, error) {
	if !p.interactive() {
		return nil, forbidden
	}
	newSeed := security.Random(32)
	b64 := base64.StdEncoding.EncodeToString(newSeed)
	now := stamp()
	err := store.Update(a.db, func(tx *sql.Tx) error {
		if _, e := tx.Exec(`UPDATE users SET offline_seed_enc=?,offline_seed_updated_at=? WHERE id=?`, a.vault.Seal("offline_seed:"+p.ID, b64), now, p.ID); e != nil {
			return e
		}
		if _, e := tx.Exec(`DELETE FROM offline_code_uses WHERE user_id=?`, p.ID); e != nil {
			return e
		}
		return a.record(tx, r, p, "offline_code.rotate", p.ID, "")
	})
	if err != nil {
		return nil, err
	}
	return M{
		"seedBase64":    b64,
		"windowSeconds": offlineWindowSeconds,
		"updatedAt":     now,
	}, nil
}

func cleanDigits(raw string) string {
	var b strings.Builder
	for _, r := range raw {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func (a *App) verifyOfflineCode(tx *sql.Tx, userID, rawCode string) error {
	digits := cleanDigits(rawCode)
	if len(digits) != 10 {
		return invalidCode
	}
	seed, _, err := a.loadOfflineSeed(tx, userID)
	if err != nil {
		return err
	}
	if len(seed) != 32 {
		return invalidCode
	}
	nowSec := time.Now().Unix()
	nowWin := nowSec / offlineWindowSeconds
	_, _ = tx.Exec(`DELETE FROM offline_code_uses WHERE used_at<?`, nowSec-86400)
	for _, win := range []int64{nowWin, nowWin - 1, nowWin + 1} {
		for _, slot := range []int{1, 2} {
			expected := computeOfflineCode(seed, win, slot)
			if security.Equal(expected, digits) {
				res, e := tx.Exec(`INSERT OR IGNORE INTO offline_code_uses(user_id,window,slot,used_at) VALUES(?,?,?,?)`, userID, win, slot, nowSec)
				if e != nil {
					return e
				}
				if n, _ := res.RowsAffected(); n != 1 {
					return invalidCode
				}
				return nil
			}
		}
	}
	return invalidCode
}
