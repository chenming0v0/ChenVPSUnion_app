package config

import (
	"errors"
	"net/netip"
	"net/url"
	"os"
	"strings"
)

type Config struct {
	Address, Dir, PublicURL, AdminEmail, AdminPassword, SetupToken, MasterKey, AgentDir string
	Proxies                                                                             []netip.Prefix
	Origins                                                                             []string
}

func Load() (Config, error) {
	c := Config{
		Address:       os.Getenv("CVU_LISTEN"),
		Dir:           os.Getenv("CVU_DATA_DIR"),
		PublicURL:     strings.TrimSuffix(os.Getenv("CVU_PUBLIC_URL"), "/"),
		AdminEmail:    os.Getenv("CVU_ADMIN_EMAIL"),
		AdminPassword: os.Getenv("CVU_ADMIN_PASSWORD"),
		MasterKey:     os.Getenv("CVU_MASTER_KEY"),
		SetupToken:    os.Getenv("CVU_SETUP_TOKEN"),
		AgentDir:      os.Getenv("CVU_AGENT_DIR"),
		Origins:       []string{"https://localhost"},
	}
	if c.Address == "" {
		c.Address = "127.0.0.1:8080"
	}
	if c.Dir == "" {
		c.Dir = "data"
	}
	if c.AgentDir == "" {
		c.AgentDir = "bin"
	}
	if c.PublicURL != "" {
		u, e := url.Parse(c.PublicURL)
		if e != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" {
			return c, errors.New("CVU_PUBLIC_URL 必须是 HTTPS 站点根地址")
		}
		c.Origins = append(c.Origins, c.PublicURL)
	}
	for _, raw := range strings.Split(os.Getenv("TRUSTED_PROXIES"), ",") {
		value := strings.TrimSpace(raw)
		if value == "" {
			continue
		}
		prefix, e := netip.ParsePrefix(value)
		if e != nil {
			ip, err := netip.ParseAddr(value)
			if err != nil {
				return c, err
			}
			prefix = netip.PrefixFrom(ip, ip.BitLen())
		}
		if prefix.Bits() == 0 {
			return c, errors.New("TRUSTED_PROXIES 应限定可信代理范围")
		}
		c.Proxies = append(c.Proxies, prefix)
	}
	return c, nil
}
