package engine

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/moby/moby/api/types/container"
	"github.com/moby/moby/api/types/network"
	"github.com/moby/moby/client"
)

var resourceName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)

func containerOptions(op protocol.Action) (client.ContainerCreateOptions, error) {
	options := client.ContainerCreateOptions{Name: op.ID}
	if strings.TrimSpace(op.Image) == "" || len(op.Image) > 512 {
		return options, errors.New("请填写本地镜像名称")
	}
	switch op.Restart {
	case "no", "always", "unless-stopped":
	default:
		return options, errors.New("无效的重启策略")
	}
	config := &container.Config{Image: op.Image, ExposedPorts: network.PortSet{}}
	if op.Project != "" {
		config.Labels = map[string]string{"com.docker.compose.project": op.Project}
	}
	host := &container.HostConfig{RestartPolicy: container.RestartPolicy{Name: container.RestartPolicyMode(op.Restart)}, PortBindings: network.PortMap{}}
	if op.Ports != "" {
		for _, raw := range strings.Split(op.Ports, ",") {
			public, private, ok := strings.Cut(strings.TrimSpace(raw), ":")
			number, err := strconv.ParseUint(public, 10, 16)
			port, parseErr := network.ParsePort(private)
			if !ok || err != nil || number == 0 || parseErr != nil || port.Num() == 0 {
				return options, errors.New("端口映射请填写 宿主机端口:容器端口，多组用逗号分隔")
			}
			config.ExposedPorts[port] = struct{}{}
			host.PortBindings[port] = append(host.PortBindings[port], network.PortBinding{HostPort: public})
		}
	}
	options.Config = config
	options.HostConfig = host
	return options, nil
}

func (e *Engine) create(ctx context.Context, op protocol.Action) error {
	if !resourceName.MatchString(op.ID) {
		return errors.New("名称需以字母或数字开头，仅支持字母、数字、点、下划线和短横线")
	}
	switch op.Kind {
	case "networks":
		_, err := e.cli.NetworkCreate(ctx, op.ID, client.NetworkCreateOptions{Driver: "bridge"})
		return err
	case "volumes":
		_, err := e.cli.VolumeCreate(ctx, client.VolumeCreateOptions{Name: op.ID, Driver: "local"})
		return err
	case "containers":
		options, err := containerOptions(op)
		if err != nil {
			return err
		}
		created, err := e.cli.ContainerCreate(ctx, options)
		if err != nil {
			return err
		}
		// 启动失败时保留已创建的容器，便于查看日志及从列表重试启动。
		if _, err = e.cli.ContainerStart(ctx, created.ID, client.ContainerStartOptions{}); err != nil {
			return fmt.Errorf("容器已创建，启动失败：%w", err)
		}
		return nil
	default:
		return unsupported
	}
}
