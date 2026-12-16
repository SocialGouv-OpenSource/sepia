//go:build linux && amd64

package product

import (
	"context"
	"sepia/carrier/sessiond"
)

// CheckpointControl never starts a worker or requests a model.
func CheckpointControl(ctx context.Context, r ControlRequest) (sessiond.CheckpointReport, error) {
	var zero sessiond.CheckpointReport
	if r.Version != 1 || r.Operation != "checkpoint" {
		return zero, sessiond.ErrUnsafe
	}
	project, err := directoryInput(r.Project)
	if err != nil {
		return zero, err
	}
	defer project.Close()
	vault, err := sessiond.OpenVault(r.Vault, r.Policy)
	if err != nil {
		return zero, err
	}
	defer vault.Close()
	return vault.OperateCheckpoint(ctx, project, sessiond.CheckpointRequest{
		ID: r.ID, Project: r.Project, Selection: r.Selection, Action: r.Action, Revision: r.Revision, Pair: r.Pair, Epoch: r.Epoch, Files: r.Files, Confirm: r.Confirm, Access: r.Access,
	})
}
