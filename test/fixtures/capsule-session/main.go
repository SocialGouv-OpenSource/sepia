// Test adapter for real CLI/GUI RPC sessions in the complete immutable runtime.
// Host-generated settings and a scoped Unix broker are synthetic test inputs.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"sepia/carrier/product"
	"sepia/carrier/sandbox"
	"sepia/carrier/sessiond"
	"sepia/carrier/transcriptstore"
)

func run() (result error) {
	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGTERM, syscall.SIGINT)
	defer cancel()
	if len(os.Args) < 7 {
		return fmt.Errorf("vault, identity, capsule, settings, project and broker required")
	}
	vault, id, archivePath, settingsPath, project, broker := os.Args[1], os.Args[2], os.Args[3], os.Args[4], os.Args[5], os.Args[6]
	body, err := os.ReadFile(archivePath + ".json")
	if err != nil {
		return err
	}
	var receipt struct {
		SHA256          string
		Size, DataBytes int64
		Entries         int
	}
	if err = json.Unmarshal(body, &receipt); err != nil {
		return err
	}
	hash, err := hex.DecodeString(receipt.SHA256)
	if err != nil || len(hash) != 32 {
		return fmt.Errorf("archive identity")
	}
	var digest [32]byte
	copy(digest[:], hash)
	source, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer source.Close()
	archive, err := capsule.Snapshot(source, digest, receipt.Size, capsule.Limits{Entries: receipt.Entries, Bytes: receipt.DataBytes, Depth: 64})
	if err != nil {
		return err
	}
	defer archive.Close()
	self, err := os.Executable()
	if err != nil {
		return err
	}
	initPath := filepath.Join(filepath.Dir(self), "init")
	body, err = os.ReadFile(initPath)
	if err != nil {
		return err
	}
	init, err := os.Open(initPath)
	if err != nil {
		return err
	}
	defer init.Close()
	image, err := immutable.Seal(init, sha256.Sum256(body), int64(len(body)))
	if err != nil {
		return err
	}
	defer image.Close()
	parent, err := os.Open(os.Getenv("SEPIA_TEST_CGROUP"))
	if err != nil {
		return err
	}
	defer parent.Close()
	pool, err := sessiond.OpenVault(vault, sessiond.ProvisionLimits{Slots: 4, Bytes: 2 << 30, Entries: 65536, Transcript: transcriptstore.Limits{Bytes: 128 << 20, FileBytes: 64 << 20, Files: 32}, Workspace: sandbox.Limits{Bytes: 8 << 20, Entries: 1024, Depth: 32}})
	if err != nil {
		return err
	}
	defer pool.Close()
	settings, err := os.Open(settingsPath)
	if err != nil {
		return err
	}
	defer settings.Close()
	sourceDir, err := os.Open(project)
	if err != nil {
		return err
	}
	defer sourceDir.Close()
	endpoint, err := os.Open(broker)
	if err != nil {
		return err
	}
	defer endpoint.Close()
	var config *os.File
	if configPath := os.Getenv("SEPIA_TEST_WORKER_CONFIG"); configPath != "" {
		config, err = os.Open(configPath)
		if err != nil {
			return err
		}
		defer config.Close()
	}
	return product.Run(ctx, product.Spec{Vault: pool, ID: id, Runtime: archive, InitImage: image, Parent: parent, Source: sourceDir, Settings: settings, Broker: endpoint, BrokerConfig: config, Language: "en", Stdin: os.Stdin, Stdout: os.Stdout, Stderr: os.Stderr, Limit: 90 * time.Second, Args: os.Args[7:]})
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
