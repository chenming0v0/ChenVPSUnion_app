package telemetry

import (
	"runtime"
	"testing"
)

func TestLinuxHostSample(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("部署目标为 Linux")
	}
	var s Sampler
	m, e := s.Read(t.Context())
	if e != nil {
		t.Fatal(e)
	}
	if !m.Valid() || len(m.Disks) == 0 || m.Kernel == "" {
		t.Fatalf("主机或硬盘信息不完整 %+v", m)
	}
}
