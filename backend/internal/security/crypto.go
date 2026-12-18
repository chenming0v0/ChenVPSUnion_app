package security

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/crypto/argon2"
)

var encoding = base64.RawURLEncoding

func Random(n int) []byte { p := make([]byte, n); rand.Read(p); return p }
func Token() string       { return encoding.EncodeToString(Random(32)) }
func ID() string          { return encoding.EncodeToString(Random(16)) }
func Digest(value string) string {
	h := sha256.Sum256([]byte(value))
	return encoding.EncodeToString(h[:])
}
func Equal(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func Password(password string) string {
	salt := Random(16)
	hash := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return "$argon2id$v=19$m=65536,t=3,p=2$" + encoding.EncodeToString(salt) + "$" + encoding.EncodeToString(hash)
}
func Verify(password, encoded string) bool {
	fields := strings.Split(encoded, "$")
	if len(fields) != 6 || fields[1] != "argon2id" || fields[2] != "v=19" || fields[3] != "m=65536,t=3,p=2" {
		return false
	}
	salt, e1 := encoding.DecodeString(fields[4])
	expected, e2 := encoding.DecodeString(fields[5])
	if e1 != nil || e2 != nil || len(salt) != 16 || len(expected) != 32 {
		return false
	}
	hash := argon2.IDKey([]byte(password), salt, 3, 64*1024, 2, 32)
	return subtle.ConstantTimeCompare(hash, expected) == 1
}

type Vault struct{ master cipher.AEAD }

func NewVault(dir, configured string) (*Vault, error) {
	var key []byte
	var err error
	if configured != "" {
		key, err = base64.StdEncoding.DecodeString(configured)
	} else {
		path := filepath.Join(dir, "master.key")
		key, err = os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			if _, e := os.Stat(filepath.Join(dir, "cvu.db")); !errors.Is(e, os.ErrNotExist) {
				return nil, errors.New("已有数据库缺少主密钥，请恢复对应密钥")
			}
			key = Random(32)
			file, e := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0600)
			if e != nil {
				return nil, e
			}
			_, e = file.Write(key)
			if err = file.Close(); err == nil {
				err = e
			}
		}
	}
	if err != nil {
		return nil, fmt.Errorf("读取主密钥: %w", err)
	}
	if len(key) != 32 {
		return nil, errors.New("主密钥需要 32 字节")
	}
	master, err := gcm(key)
	if err != nil {
		return nil, err
	}
	return &Vault{master}, nil
}
func gcm(key []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}

// 每条记录独立生成数据密钥，表名与行 ID 参与认证，防止跨行替换。
func (v *Vault) Seal(label, plain string) []byte {
	key := Random(32)
	data, err := gcm(key)
	if err != nil {
		panic(err)
	}
	wrapped := v.master.Seal(nil, nil, key, []byte(label))
	return data.Seal(wrapped, nil, []byte(plain), []byte(label))
}
func (v *Vault) Open(label string, box []byte) (string, error) {
	split := 32 + v.master.Overhead()
	if len(box) < split+v.master.Overhead() {
		return "", errors.New("密文不完整")
	}
	key, err := v.master.Open(nil, nil, box[:split], []byte(label))
	if err != nil {
		return "", err
	}
	data, err := gcm(key)
	if err != nil {
		return "", err
	}
	plain, err := data.Open(nil, nil, box[split:], []byte(label))
	return string(plain), err
}
