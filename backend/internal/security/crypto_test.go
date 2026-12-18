package security

import (
	"bytes"
	"testing"
)

func TestEnvelopeBoundToRecord(t *testing.T) {
	vault, err := NewVault(t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	first := vault.Seal("notes:a", "content")
	second := vault.Seal("notes:a", "content")
	if bytes.Equal(first, second) {
		t.Fatal("重复密文")
	}
	if _, err = vault.Open("notes:b", first); err == nil {
		t.Fatal("跨行替换未检出")
	}
	first[len(first)-1] ^= 1
	if _, err = vault.Open("notes:a", first); err == nil {
		t.Fatal("密文篡改未检出")
	}
}
