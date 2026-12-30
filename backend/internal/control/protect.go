package control

import (
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"
)

type bucket struct {
	limiter *rate.Limiter
	last    time.Time
}
type limiters struct {
	sync.Mutex
	byKey     map[string]*bucket
	nextSweep time.Time
}

func (l *limiters) allow(key string, ratePerSec rate.Limit, burst int) bool {
	l.Lock()
	defer l.Unlock()
	now := time.Now()
	if l.byKey == nil {
		l.byKey = make(map[string]*bucket)
	}
	if now.After(l.nextSweep) {
		for k, b := range l.byKey {
			if now.Sub(b.last) > 10*time.Minute {
				delete(l.byKey, k)
			}
		}
		l.nextSweep = now.Add(time.Minute)
	}
	b := l.byKey[key]
	if b == nil {
		b = &bucket{limiter: rate.NewLimiter(ratePerSec, burst)}
		l.byKey[key] = b
	}
	b.last = now
	return b.limiter.Allow()
}
func (a *App) trusted(ip netip.Addr) bool {
	for _, block := range a.cfg.Proxies {
		if block.Contains(ip.Unmap()) {
			return true
		}
	}
	return false
}
func peer(r *http.Request) netip.Addr {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip, _ := netip.ParseAddr(host)
	return ip.Unmap()
}
func (a *App) clientIP(r *http.Request) string {
	ip := peer(r)
	chain := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(chain) - 1; i >= 0 && a.trusted(ip); i-- {
		next, err := netip.ParseAddr(strings.TrimSpace(chain[i]))
		if err != nil {
			break
		}
		ip = next.Unmap()
	}
	return ip.String()
}
func (a *App) secure(r *http.Request) bool {
	return r.TLS != nil || a.trusted(peer(r)) && r.Header.Get("X-Forwarded-Proto") == "https"
}
func (a *App) sameOrigin(r *http.Request) string {
	if a.cfg.PublicURL != "" {
		return a.cfg.PublicURL
	}
	scheme := "http://"
	if a.secure(r) {
		scheme = "https://"
	}
	return scheme + r.Host
}
func (a *App) protect(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
		h.Set("X-Frame-Options", "DENY")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(),microphone=(),geolocation=()")
		h.Set("Cache-Control", "no-store")
		if a.secure(r) {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		origin := r.Header.Get("Origin")
		h.Add("Vary", "Origin")
		if origin != "" && origin != a.sameOrigin(r) {
			if !slices.Contains(a.cfg.Origins, origin) {
				reject(w, forbidden)
				return
			}
			// APK 的本地源使用 Bearer 或一次性票据，绝不消费浏览器 Cookie。
			r.Header.Del("Cookie")
			h.Set("Access-Control-Allow-Origin", origin)
			h.Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CVU-Trusted-Device")
			h.Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
			h.Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(204)
			return
		}
		if origin == "" && r.Header.Get("Sec-Fetch-Site") == "cross-site" {
			reject(w, forbidden)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.URL.Path, "/ws/") {
			ip := a.clientIP(r)
			protected := r.URL.Path == "/api/v1/auth/login" || r.URL.Path == "/api/v1/setup/init" || strings.HasPrefix(r.URL.Path, "/api/v1/auth/totp/") || r.URL.Path == "/api/v1/auth/2fa/verify" || r.URL.Path == "/api/v1/auth/2fa/email/send" || strings.HasPrefix(r.URL.Path, "/api/v1/auth/passkey/login/")
			if !a.limits.allow(ip, 40, 120) || protected && !a.limits.allow("auth/"+ip, 0.25, 15) {
				h.Set("Retry-After", "4")
				reject(w, busy)
				return
			}
		}
		r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
		next.ServeHTTP(w, r)
	})
}
