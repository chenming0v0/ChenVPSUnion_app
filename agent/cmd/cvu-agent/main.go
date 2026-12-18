package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/agent/internal/engine"
	"github.com/chenming0v0/ChenVPSUnion_app/agent/internal/transport"
)

func main() {
	base := flag.String("server", os.Getenv("CVU_SERVER"), "控制端 HTTPS 地址")
	id := flag.String("id", os.Getenv("CVU_SERVER_ID"), "主机 ID")
	file := flag.String("key-file", "/var/lib/cvu-agent/agent.key", "探针密钥路径")
	enroll := flag.Bool("enroll", false, "使用 CVU_ENROLL_TOKEN 注册后退出")
	flag.Parse()
	*base = strings.TrimSuffix(*base, "/")
	u, err := url.Parse(*base)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
		log.Fatal("控制端必须是有效的 HTTPS 站点根地址")
	}
	if !regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`).MatchString(*id) {
		log.Fatal("主机 ID 无效")
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if *enroll {
		if err = register(client, *base, *id, *file, os.Getenv("CVU_ENROLL_TOKEN")); err != nil {
			log.Fatal(err)
		}
		log.Print("探针注册成功")
		return
	}
	key, err := os.ReadFile(*file)
	if err != nil {
		log.Fatal(err)
	}
	docker, err := engine.New()
	if err != nil {
		log.Fatal(err)
	}
	defer docker.Close()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	c := transport.Client{BaseURL: *base, ID: *id, Key: strings.TrimSpace(string(key)), HTTP: client, Engine: docker}
	c.Run(ctx)
}

func register(client *http.Client, base, id, file, token string) error {
	if token == "" {
		return errors.New("缺少一次性注册令牌")
	}
	if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
		return err
	}
	enc := base64.RawURLEncoding
	key, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		b := make([]byte, 32)
		rand.Read(b)
		key = []byte(enc.EncodeToString(b))
		f, e := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return e
		}
		_, e = f.Write(key)
		if err = f.Close(); err != nil {
			return err
		}
		if e != nil {
			return e
		}
	} else if err != nil {
		return err
	}
	if len(key) != 43 {
		return errors.New("探针密钥文件格式错误")
	}
	hash := sha256.Sum256(key)
	body, err := json.Marshal(map[string]string{"id": id, "token": token, "agentDigest": enc.EncodeToString(hash[:])})
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/api/v1/agent/enroll", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("注册失败，控制端返回 %d", resp.StatusCode)
	}
	return nil
}
