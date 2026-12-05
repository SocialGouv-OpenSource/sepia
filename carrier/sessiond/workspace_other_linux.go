//go:build linux && !amd64

package sessiond

// Product workspace publication is qualified only on Linux amd64.
type WorkspaceRun struct{}

func (*WorkspaceRun) close() error { return nil }
