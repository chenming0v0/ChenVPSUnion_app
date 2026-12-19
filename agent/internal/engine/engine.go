package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/moby/moby/api/types/container"
	"github.com/moby/moby/client"
)

type Engine struct{ cli *client.Client }

func New() (*Engine, error) {
	cli, e := client.New()
	if e != nil {
		return nil, e
	}
	return &Engine{cli: cli}, nil
}
func (e *Engine) Close() error { return e.cli.Close() }
func state(status string, exit int) string {
	switch status {
	case "running":
		return "running"
	case "paused":
		return "paused"
	case "exited", "dead":
		if exit != 0 || status == "dead" {
			return "exited"
		}
	}
	return "stopped"
}
func summary(c container.Summary) protocol.Container {
	name := c.ID
	if len(c.Names) > 0 {
		name = strings.TrimPrefix(c.Names[0], "/")
	}
	out := protocol.Container{ID: c.ID, Name: name, Image: c.Image, Status: state(string(c.State), 0), CreatedAt: time.Unix(c.Created, 0).UTC(), Ports: []string{}, Env: []string{}, Mounts: []protocol.Mount{}}
	out.Project = c.Labels["com.docker.compose.project"]
	out.Restarting = c.State == "restarting"
	for _, port := range c.Ports {
		label := fmt.Sprintf("%d/%s", port.PrivatePort, port.Type)
		if port.PublicPort > 0 {
			label = fmt.Sprintf("%d → %s", port.PublicPort, label)
		}
		if !slices.Contains(out.Ports, label) {
			out.Ports = append(out.Ports, label)
		}
	}
	for _, v := range c.Mounts {
		out.Mounts = append(out.Mounts, protocol.Mount{Source: v.Source, Destination: v.Destination, RW: v.RW})
	}
	return out
}
func (e *Engine) Index(ctx context.Context) ([]protocol.Container, error) {
	list, err := e.cli.ContainerList(ctx, client.ContainerListOptions{All: true})
	if err != nil {
		return nil, err
	}
	result := make([]protocol.Container, 0, len(list.Items))
	for _, item := range list.Items {
		c := summary(item)
		c.Mounts = nil
		result = append(result, c)
	}
	return result, nil
}
func (e *Engine) detail(ctx context.Context, c *protocol.Container) {
	inspected, err := e.cli.ContainerInspect(ctx, c.ID, client.ContainerInspectOptions{})
	if err != nil {
		return
	}
	info := inspected.Container
	if info.State != nil {
		c.StartedAt = info.State.StartedAt
		c.FinishedAt = info.State.FinishedAt
		c.Restarting = info.State.Restarting
		c.RestartCount = info.RestartCount
		c.ExitCode = info.State.ExitCode
		c.Status = state(string(info.State.Status), c.ExitCode)
	}
	if info.HostConfig != nil {
		c.RestartPolicy = string(info.HostConfig.RestartPolicy.Name)
		c.Network = string(info.HostConfig.NetworkMode)
	}
	if info.Config != nil && info.Config.Env != nil {
		c.Env = info.Config.Env
	}
	if c.Status != "running" {
		return
	}
	stream, err := e.cli.ContainerStats(ctx, c.ID, client.ContainerStatsOptions{IncludePreviousSample: true})
	if err != nil {
		return
	}
	defer stream.Body.Close()
	var stats container.StatsResponse
	if json.NewDecoder(stream.Body).Decode(&stats) != nil {
		return
	}
	c.Mem = &stats.MemoryStats.Usage
	c.MemLimit = &stats.MemoryStats.Limit
	prev, now := stats.PreCPUStats, stats.CPUStats
	if now.SystemUsage > prev.SystemUsage && now.CPUUsage.TotalUsage >= prev.CPUUsage.TotalUsage && now.OnlineCPUs > 0 {
		percent := float64(now.CPUUsage.TotalUsage-prev.CPUUsage.TotalUsage) / float64(now.SystemUsage-prev.SystemUsage) * float64(now.OnlineCPUs) * 100
		c.CPU = &percent
	}
}
func (e *Engine) Inventory(ctx context.Context) (*protocol.Inventory, error) {
	inventory := &protocol.Inventory{Containers: []protocol.Container{}, Images: []protocol.Resource{}, Networks: []protocol.Resource{}, Volumes: []protocol.Resource{}}
	list, err := e.cli.ContainerList(ctx, client.ContainerListOptions{All: true})
	if err != nil {
		return nil, err
	}
	for _, item := range list.Items {
		inventory.Containers = append(inventory.Containers, summary(item))
	}
	if err = e.resources(ctx, inventory, list.Items); err != nil {
		return nil, err
	}
	system, err := e.cli.Info(ctx, client.InfoOptions{})
	if err != nil {
		return nil, err
	}
	inventory.Settings.DockerVersion = system.Info.ServerVersion
	inventory.Settings.DataRoot = system.Info.DockerRootDir
	if cfg := system.Info.RegistryConfig; cfg != nil {
		inventory.Settings.RegistryMirrors = append([]string{}, cfg.Mirrors...)
	}
	// 采集统计需要两个间隔采样，限制并发以避免在多容器宿主机上挤占守护进程。
	var workers sync.WaitGroup
	queue := make(chan int)
	for range min(12, len(inventory.Containers)) {
		workers.Go(func() {
			for i := range queue {
				e.detail(ctx, &inventory.Containers[i])
			}
		})
	}
	for i := range inventory.Containers {
		queue <- i
	}
	close(queue)
	workers.Wait()
	return inventory, ctx.Err()
}
func (e *Engine) resources(ctx context.Context, inv *protocol.Inventory, list []container.Summary) error {
	images, err := e.cli.ImageList(ctx, client.ImageListOptions{})
	if err != nil {
		return err
	}
	for _, img := range images.Items {
		name := img.ID
		if len(img.RepoTags) > 0 {
			name = strings.Join(img.RepoTags, ", ")
		}
		res := protocol.Resource{ID: img.ID, Name: name, UsedBy: []string{}, Size: img.Size, CreatedAt: time.Unix(img.Created, 0).UTC().Format(time.RFC3339)}
		for i, c := range list {
			if c.ImageID == img.ID {
				res.UsedBy = append(res.UsedBy, inv.Containers[i].Name)
			}
		}
		inv.Images = append(inv.Images, res)
	}
	nets, err := e.cli.NetworkList(ctx, client.NetworkListOptions{})
	if err != nil {
		return err
	}
	for _, n := range nets.Items {
		res := protocol.Resource{ID: n.ID, Name: n.Name, CreatedAt: time.Time(n.Created).UTC().Format(time.RFC3339), UsedBy: []string{}, Driver: n.Driver, System: slices.Contains([]string{"host", "none", "bridge", "ingress", "docker_gwbridge"}, n.Name)}
		if len(n.IPAM.Config) > 0 {
			cfg := n.IPAM.Config[0]
			if cfg.Subnet.IsValid() {
				res.Subnet = cfg.Subnet.String()
			}
			if cfg.Gateway.IsValid() {
				res.Gateway = cfg.Gateway.String()
			}
		}
		for i, c := range list {
			if c.NetworkSettings != nil {
				if _, exists := c.NetworkSettings.Networks[n.Name]; exists {
					res.UsedBy = append(res.UsedBy, inv.Containers[i].Name)
				}
			}
		}
		inv.Networks = append(inv.Networks, res)
	}
	volumes, err := e.cli.VolumeList(ctx, client.VolumeListOptions{})
	if err != nil {
		return err
	}
	for _, v := range volumes.Items {
		res := protocol.Resource{ID: v.Name, Name: v.Name, CreatedAt: v.CreatedAt, Driver: v.Driver, Mountpoint: v.Mountpoint, UsedBy: []string{}}
		if v.UsageData != nil && v.UsageData.Size >= 0 {
			res.Size = v.UsageData.Size
		}
		for i, c := range list {
			for _, m := range c.Mounts {
				if m.Name == v.Name {
					res.UsedBy = append(res.UsedBy, inv.Containers[i].Name)
					break
				}
			}
		}
		inv.Volumes = append(inv.Volumes, res)
	}
	return nil
}
