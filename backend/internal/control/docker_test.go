package control

import (
	"testing"

	"github.com/chenming0v0/ChenVPSUnion_app/protocol"
)

func TestContainerActionPermissions(t *testing.T) {
	for _, tc := range []struct{ kind, action, want string }{
		{"containers", "kill", "docker:all"},
		{"containers", "remove", "docker:all"},
		{"containers", "restart", "docker:restart"},
		{"images", "kill", ""},
	} {
		if got := dockerPermission(protocol.Action{Kind: tc.kind, Action: tc.action}); got != tc.want {
			t.Errorf("%s/%s 权限为 %q，预期 %q", tc.kind, tc.action, got, tc.want)
		}
	}
}
