package engine

import (
	"context"
	"errors"
	"io"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
	"github.com/moby/moby/api/pkg/stdcopy"
	"github.com/moby/moby/client"
)

var unsupported = errors.New("不支持的 Docker 操作")

func (e *Engine) Run(ctx context.Context, op protocol.Action, auth string) error {
	if op.ID == "" {
		return unsupported
	}
	if op.Action == "create" {
		return e.create(ctx, op)
	}
	if op.Kind == "containers" {
		return e.changeContainer(ctx, op)
	}
	if op.Kind == "images" && op.Action == "pull" {
		stream, err := e.cli.ImagePull(ctx, op.ID, client.ImagePullOptions{RegistryAuth: auth})
		if err != nil {
			return err
		}
		defer stream.Close()
		return stream.Wait(ctx)
	}
	if op.Action != "remove" {
		return unsupported
	}
	// 删除前重新读取 Docker 引用关系，包含停止的容器。
	list, err := e.cli.ContainerList(ctx, client.ContainerListOptions{All: true})
	if err != nil {
		return err
	}
	inv := &protocol.Inventory{}
	for _, c := range list.Items {
		inv.Containers = append(inv.Containers, summary(c))
	}
	if err = e.resources(ctx, inv, list.Items); err != nil {
		return err
	}
	resources := map[string][]protocol.Resource{"images": inv.Images, "networks": inv.Networks, "volumes": inv.Volumes}
	if err = removable(resources[op.Kind], op.ID); err != nil {
		return err
	}
	switch op.Kind {
	case "images":
		_, err = e.cli.ImageRemove(ctx, op.ID, client.ImageRemoveOptions{})
	case "networks":
		_, err = e.cli.NetworkRemove(ctx, op.ID, client.NetworkRemoveOptions{})
	case "volumes":
		_, err = e.cli.VolumeRemove(ctx, op.ID, client.VolumeRemoveOptions{})
	default:
		return unsupported
	}
	return err
}
func removable(resources []protocol.Resource, id string) error {
	for _, r := range resources {
		if r.ID != id {
			continue
		}
		if r.System || len(r.UsedBy) > 0 {
			return errors.New("系统资源或仍被容器引用的资源无法删除")
		}
		return nil
	}
	return errors.New("资源不存在")
}
func (e *Engine) changeContainer(ctx context.Context, op protocol.Action) error {
	var err error
	switch op.Action {
	case "start":
		_, err = e.cli.ContainerStart(ctx, op.ID, client.ContainerStartOptions{})
	case "stop":
		_, err = e.cli.ContainerStop(ctx, op.ID, client.ContainerStopOptions{})
	case "kill":
		_, err = e.cli.ContainerKill(ctx, op.ID, client.ContainerKillOptions{Signal: "SIGKILL"})
	case "restart":
		_, err = e.cli.ContainerRestart(ctx, op.ID, client.ContainerRestartOptions{})
	case "pause":
		_, err = e.cli.ContainerPause(ctx, op.ID, client.ContainerPauseOptions{})
	case "unpause":
		_, err = e.cli.ContainerUnpause(ctx, op.ID, client.ContainerUnpauseOptions{})
	case "remove":
		_, err = e.cli.ContainerRemove(ctx, op.ID, client.ContainerRemoveOptions{})
	default:
		return unsupported
	}
	return err
}
func (e *Engine) Logs(ctx context.Context, id string, out io.Writer) error {
	inspected, err := e.cli.ContainerInspect(ctx, id, client.ContainerInspectOptions{})
	if err != nil {
		return err
	}
	stream, err := e.cli.ContainerLogs(ctx, id, client.ContainerLogsOptions{ShowStdout: true, ShowStderr: true, Follow: true, Tail: "400", Timestamps: true})
	if err != nil {
		return err
	}
	defer stream.Close()
	if inspected.Container.Config != nil && inspected.Container.Config.Tty {
		_, err = io.Copy(out, stream)
	} else {
		_, err = stdcopy.StdCopy(out, out, stream)
	}
	return err
}
func (e *Engine) Exec(ctx context.Context, id, shell string, in <-chan protocol.Frame, out io.Writer) error {
	if shell != "/bin/sh" && shell != "/bin/bash" {
		return unsupported
	}
	size := client.ConsoleSize{Height: 24, Width: 80}
	cmd, err := e.cli.ExecCreate(ctx, id, client.ExecCreateOptions{TTY: true, AttachStdin: true, AttachStdout: true, AttachStderr: true, Cmd: []string{shell}, Env: []string{"TERM=xterm-256color"}, ConsoleSize: size})
	if err != nil {
		return err
	}
	stream, err := e.cli.ExecAttach(ctx, cmd.ID, client.ExecAttachOptions{TTY: true, ConsoleSize: size})
	if err != nil {
		return err
	}
	defer stream.Close()
	done := make(chan error, 1)
	go func() { _, err := io.Copy(out, stream.Reader); done <- err }()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err = <-done:
			return err
		case f := <-in:
			if f.Type == "resize" && f.Size != nil && f.Size.Valid() {
				_, err = e.cli.ExecResize(ctx, cmd.ID, client.ExecResizeOptions{Width: f.Size.Cols, Height: f.Size.Rows})
			} else if f.Type == "input" {
				_, err = stream.Conn.Write(f.Data)
			}
			if err != nil {
				return err
			}
		}
	}
}
