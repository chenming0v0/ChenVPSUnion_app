package telemetry

import (
	"context"
	"errors"
	"runtime"
	"slices"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/load"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/shirou/gopsutil/v4/net"
)

type Sampler struct {
	sent, received uint64
	last           time.Time
}

func (s *Sampler) Read(ctx context.Context) (protocol.Metrics, error) {
	var m protocol.Metrics
	machine, e := host.InfoWithContext(ctx)
	if e != nil {
		return m, e
	}
	m.OS = machine.Platform + " " + machine.PlatformVersion
	m.Kernel = machine.KernelVersion
	m.Uptime = machine.Uptime
	processors, e := cpu.InfoWithContext(ctx)
	if e != nil {
		return m, e
	}
	m.CPUCores = runtime.NumCPU()
	if len(processors) > 0 {
		m.CPUModel = processors[0].ModelName
	}
	pct, e := cpu.PercentWithContext(ctx, 300*time.Millisecond, false)
	if e != nil {
		return m, e
	}
	if len(pct) == 0 {
		return m, errors.New("未获取到 CPU 采样")
	}
	m.CPU = pct[0]
	memory, e := mem.VirtualMemoryWithContext(ctx)
	if e != nil {
		return m, e
	}
	m.MemTotal = memory.Total
	m.Mem = memory.UsedPercent
	avg, e := load.AvgWithContext(ctx)
	if e != nil {
		return m, e
	}
	m.Load = avg.Load1
	parts, e := disk.PartitionsWithContext(ctx, false)
	if e != nil {
		return m, e
	}
	m.Disks = []protocol.Disk{}
	mounts := map[string]bool{}
	for _, part := range parts {
		if mounts[part.Mountpoint] {
			continue
		}
		info, err := disk.UsageWithContext(ctx, part.Mountpoint)
		if err != nil || info.Total == 0 {
			continue
		}
		mounts[part.Mountpoint] = true
		m.Disks = append(m.Disks, protocol.Disk{Mount: part.Mountpoint, Total: info.Total, Used: info.Used, Pct: info.UsedPercent})
	}
	if !mounts["/"] && runtime.GOOS == "linux" {
		if root, err := disk.UsageWithContext(ctx, "/"); err == nil && root.Total > 0 {
			m.Disks = append([]protocol.Disk{{Mount: "/", Total: root.Total, Used: root.Used, Pct: root.UsedPercent}}, m.Disks...)
		}
	}
	io, e := net.IOCountersWithContext(ctx, true)
	if e != nil {
		return m, e
	}
	var up, down uint64
	for _, nic := range io {
		if !slices.Contains([]string{"lo", "lo0"}, nic.Name) {
			up += nic.BytesSent
			down += nic.BytesRecv
		}
	}
	now := time.Now()
	if !s.last.IsZero() && up >= s.sent && down >= s.received {
		seconds := now.Sub(s.last).Seconds()
		m.NetUp = uint64(float64(up-s.sent) / seconds)
		m.NetDown = uint64(float64(down-s.received) / seconds)
	}
	s.sent = up
	s.received = down
	s.last = now
	if !m.Valid() {
		return m, errors.New("系统采样无效")
	}
	return m, nil
}
