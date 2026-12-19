// Package protocol 定义探针与控制端共用的 WSS 消息。
package protocol

import "time"

type Disk struct {
	Mount string  `json:"mount"`
	Total uint64  `json:"total"`
	Used  uint64  `json:"used"`
	Pct   float64 `json:"pct"`
}
type Metrics struct {
	CPU      float64 `json:"cpu"`
	Mem      float64 `json:"mem"`
	Load     float64 `json:"load"`
	CPUCores int     `json:"cpuCores"`
	CPUModel string  `json:"cpuModel"`
	OS       string  `json:"os"`
	Kernel   string  `json:"kernel"`
	MemTotal uint64  `json:"memTotal"`
	Uptime   uint64  `json:"uptime"`
	NetUp    uint64  `json:"netUp"`
	NetDown  uint64  `json:"netDown"`
	Disks    []Disk  `json:"disks"`
}

func (m Metrics) Valid() bool {
	if m.CPUCores <= 0 || m.MemTotal == 0 || m.CPU < 0 || m.CPU > 100 || m.Mem < 0 || m.Mem > 100 || m.Load < 0 || m.OS == "" {
		return false
	}
	for _, d := range m.Disks {
		if d.Mount == "" || d.Pct < 0 || d.Pct > 100 || d.Total == 0 || d.Used > d.Total {
			return false
		}
	}
	return true
}

type Mount struct {
	Source      string `json:"source"`
	Destination string `json:"destination"`
	RW          bool   `json:"rw"`
}

type Container struct {
	Project       string    `json:"project,omitempty"`
	StartedAt     string    `json:"startedAt,omitempty"`
	FinishedAt    string    `json:"finishedAt,omitempty"`
	Restarting    bool      `json:"restarting,omitempty"`
	RestartCount  int       `json:"restartCount,omitempty"`
	RestartPolicy string    `json:"restartPolicy,omitempty"`
	Network       string    `json:"network,omitempty"`
	ID            string    `json:"id"`
	ServerID      string    `json:"serverId"`
	Name          string    `json:"name"`
	Image         string    `json:"image"`
	Status        string    `json:"status"`
	ExitCode      int       `json:"exitCode"`
	Ports         []string  `json:"ports"`
	CPU           *float64  `json:"cpu,omitempty"`
	Mem           *uint64   `json:"mem,omitempty"`
	MemLimit      *uint64   `json:"memLimit,omitempty"`
	Env           []string  `json:"env"`
	Mounts        []Mount   `json:"mounts"`
	CreatedAt     time.Time `json:"createdAt"`
}

type Resource struct {
	CreatedAt  string   `json:"createdAt,omitempty"`
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	ServerID   string   `json:"serverId"`
	UsedBy     []string `json:"usedBy"`
	System     bool     `json:"system"`
	Driver     string   `json:"driver,omitempty"`
	Size       int64    `json:"size,omitempty"`
	Mountpoint string   `json:"mountpoint,omitempty"`
	Subnet     string   `json:"subnet,omitempty"`
	Gateway    string   `json:"gateway,omitempty"`
}
type Settings struct {
	RegistryMirrors []string `json:"registryMirrors"`
	Draft           []string `json:"draft"`
	DockerVersion   string   `json:"dockerVersion"`
	DataRoot        string   `json:"dataRoot"`
}
type Inventory struct {
	Containers []Container `json:"containers"`
	Images     []Resource  `json:"images"`
	Networks   []Resource  `json:"networks"`
	Volumes    []Resource  `json:"volumes"`
	Settings   Settings    `json:"settings"`
}

type Action struct {
	Image      string `json:"image,omitempty"`
	Project    string `json:"project,omitempty"`
	Ports      string `json:"ports,omitempty"`
	Restart    string `json:"restart,omitempty"`
	Kind       string `json:"kind"`
	ID         string `json:"id"`
	Action     string `json:"action"`
	RegistryID string `json:"registryId,omitempty"`
}

type Size struct {
	Cols uint `json:"cols"`
	Rows uint `json:"rows"`
}

func (s Size) Valid() bool { return s.Cols > 0 && s.Cols <= 1000 && s.Rows > 0 && s.Rows <= 1000 }

// ID 关联并发请求，流式调用以 end 结束，cancel 用于释放探针侧资源。
type Frame struct {
	Type         string     `json:"type"`
	ID           string     `json:"id,omitempty"`
	Metrics      *Metrics   `json:"metrics,omitempty"`
	Inventory    *Inventory `json:"inventory,omitempty"`
	Action       *Action    `json:"action,omitempty"`
	RegistryAuth string     `json:"registryAuth,omitempty"`
	Container    string     `json:"container,omitempty"`
	Shell        string     `json:"shell,omitempty"`
	Size         *Size      `json:"size,omitempty"`
	Data         []byte     `json:"data,omitempty"`
	Error        string     `json:"error,omitempty"`
}
