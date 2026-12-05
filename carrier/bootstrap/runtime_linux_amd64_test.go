//go:build linux && amd64

package bootstrap

import (
	"archive/tar"
	"context"
	"crypto/sha256"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sepia/carrier/capsule"
	"sepia/carrier/immutable"
	"strings"
	"testing"
	"time"
)

// A trusted fixture host entry, packaged from the real Node/loader closure. It
// tests the bootstrap itself; the public E2E separately exercises actual workers.
const hostWitness = `import fs from 'node:fs'; import {spawnSync} from 'node:child_process';
let text='';for await(const b of fs.createReadStream('',{fd:3}))text+=b;const p=JSON.parse(text);
const union=fs.statSync('/mnt/host-libraries',{bigint:true});for(const name of ['/lib','/usr/lib','/lib64','/lib/x86_64-linux-gnu','/usr/lib/x86_64-linux-gnu']){const dir=fs.statSync(name,{bigint:true});if(dir.dev!==union.dev||dir.ino!==union.ino)throw Error('host search root');}
if(process.execPath!='/mnt/opt/sepia/node'||fs.readlinkSync('/proc/self')!==String(process.pid))throw Error('identity');
for(const name of ['/mnt/opt/sepia/pkg/supervisor/public-start.ts','/mnt/runtime.tar','/lib64/ld-linux-x86-64.so.2']){
 let code='';try{const fd=fs.openSync(name,'r+');fs.closeSync(fd);}catch(e){code=e.code;}if(code!=='EROFS')throw Error('writable runtime');
}
const ld=fs.statSync('/lib64/ld-linux-x86-64.so.2',{bigint:true}),sealed=fs.statSync('/mnt/lib64/ld-linux-x86-64.so.2',{bigint:true});if(ld.dev!==sealed.dev||ld.ino!==sealed.ino)throw Error('host loader');
try{if(fs.readlinkSync('/proc/self/fd/6').includes('memfd:sepia-bootstrap'))throw Error('bootstrap fd leaked');}catch(e){if(e.code!=='ENOENT')throw e;}
if(fs.existsSync('/etc/ld.so.cache')&&fs.statSync('/etc/ld.so.cache').size!==0)throw Error('host loader cache');
if(fs.existsSync('/etc/ld.so.preload')&&fs.statSync('/etc/ld.so.preload').size!==0)throw Error('host preload');
for(const name of ['/etc/ld.so.cache','/etc/ld.so.preload'].filter(fs.existsSync)){let code='';try{const fd=fs.openSync(name,'r+');fs.closeSync(fd);}catch(e){code=e.code;}if(code!=='EROFS')throw Error('writable loader policy');}
if(Object.keys(process.env).sort().join(',')!=='HOME,LANG,PATH,PI_CODING_AGENT_DIR,SEPIA_LANGUAGE')throw Error('ambient environment');
const child=spawnSync(process.execPath,['-e','process.stdout.write("owned-node")'],{env:{}});if(child.status!==0||String(child.stdout)!=='owned-node')throw Error('provider execPath');
process.stdout.write('BOOTSTRAP_OK\n');if(p.Configuration.wait)setInterval(()=>{},1000);
`

func witnessArchive(t *testing.T, omitLibraries ...bool) *capsule.Archive {
	t.Helper()
	source := os.Getenv("SEPIA_TEST_PUBLIC_RUNTIME")
	if source == "" {
		t.Skip("requires packaged runtime closure")
	}
	input, e := os.Open(source)
	if e != nil {
		t.Fatal(e)
	}
	defer input.Close()
	file, e := os.CreateTemp(t.TempDir(), "witness-")
	if e != nil {
		t.Fatal(e)
	}
	defer file.Close()
	reader := tar.NewReader(input)
	writer := tar.NewWriter(file)
	entries := 0
	parents := map[string]bool{"lib": true, "lib64": true, "usr": true, "usr/lib": true, "libexec": true, "opt": true, "opt/sepia": true, "opt/sepia/pkg": true, "opt/sepia/pkg/supervisor": true}
	for {
		h, e := reader.Next()
		if e == io.EOF {
			break
		}
		if e != nil {
			t.Fatal(e)
		}
		if len(omitLibraries) > 0 && omitLibraries[0] && (h.Name == "lib" || h.Name == "usr/lib" || strings.HasPrefix(h.Name, "lib/") || strings.HasPrefix(h.Name, "usr/lib/") || (len(omitLibraries) > 1 && omitLibraries[1] && (h.Name == "lib64" || strings.HasPrefix(h.Name, "lib64/")))) {
			continue
		}
		chosen := parents[h.Name] || strings.HasPrefix(h.Name, "lib/") || strings.HasPrefix(h.Name, "lib64/") || strings.HasPrefix(h.Name, "usr/lib/") || h.Name == "libexec/bwrap" || h.Name == "opt/sepia/node" || h.Name == "opt/sepia/pkg/supervisor/public-start.ts"
		if !chosen {
			continue
		}
		witness := hostWitness
		if len(omitLibraries) > 0 && omitLibraries[0] {
			witness = `process.stdout.write("HOST_LIBRARY_FALLBACK\n")`
		}
		fixture := h.Name == "opt/sepia/pkg/supervisor/public-start.ts"
		if fixture {
			h.Size = int64(len(witness))
		}
		entries++
		if e = writer.WriteHeader(h); e != nil {
			t.Fatal(e)
		}
		if fixture {
			_, e = io.WriteString(writer, witness)
		} else {
			_, e = io.Copy(writer, reader)
		}
		if e != nil {
			t.Fatal(e)
		}
	}
	if writer.Close() != nil {
		t.Fatal("archive close")
	}
	info, _ := file.Stat()
	hash := sha256.New()
	io.Copy(hash, io.NewSectionReader(file, 0, info.Size()))
	var sum [32]byte
	copy(sum[:], hash.Sum(nil))
	archive, e := capsule.Snapshot(file, sum, info.Size(), capsule.Limits{Entries: entries, Bytes: 1 << 30, Depth: 64})
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { archive.Close() })
	return archive
}
func TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime(t *testing.T) {
	archive := witnessArchive(t)
	image := witnessImage(t)
	input, e := os.Open(os.DevNull)
	if e != nil {
		t.Fatal(e)
	}
	defer input.Close()
	for _, wait := range []bool{false, true} {
		output, e := os.CreateTemp(t.TempDir(), "output-")
		if e != nil {
			t.Fatal(e)
		}
		defer output.Close()
		config, _ := json.Marshal(map[string]bool{"wait": wait})
		p := Packet{InitSHA256: strings.Repeat("a", 64), InitSize: 1, Configuration: config, Language: "en", Data: "/tmp", Project: "/tmp"}
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		done := make(chan error, 1)
		go func() { done <- Start(ctx, image, archive, p, input, output, output) }()
		if wait {
			deadline := time.Now().Add(15 * time.Second)
			for time.Now().Before(deadline) {
				body, _ := os.ReadFile(output.Name())
				if strings.Contains(string(body), "BOOTSTRAP_OK") {
					break
				}
				time.Sleep(20 * time.Millisecond)
			}
			cancel()
		}
		e = <-done
		cancel()
		body, _ := os.ReadFile(output.Name())
		if !strings.Contains(string(body), "BOOTSTRAP_OK") {
			t.Fatalf("missing runtime witness: %v %s", e, body)
		}
		if !wait && e != nil {
			t.Fatalf("valid bootstrap: %v %s", e, body)
		}
		if wait && e == nil {
			t.Fatal("cancellation succeeded")
		}
	}
}

func witnessImage(t *testing.T) *immutable.Executable {
	t.Helper()
	program := filepath.Join(t.TempDir(), "bootstrap")
	build := exec.Command("go", "build", "-o", program, "../cmd/public-bootstrap")
	if out, e := build.CombinedOutput(); e != nil {
		t.Fatalf("helper build %v %s", e, out)
	}
	source, e := os.Open(program)
	if e != nil {
		t.Fatal(e)
	}
	defer source.Close()
	info, _ := source.Stat()
	hash := sha256.New()
	io.Copy(hash, source)
	var sum [32]byte
	copy(sum[:], hash.Sum(nil))
	image, e := immutable.Seal(source, sum, info.Size())
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { image.Close() })
	return image

}

func TestBootstrapNeverFallsBackToHostLibraries(t *testing.T) {
	for _, empty := range []bool{false, true} {
		t.Run(map[bool]string{false: "missing-dependencies", true: "empty-closure"}[empty], func(t *testing.T) {
			archive := witnessArchive(t, true, empty)
			image := witnessImage(t)
			input, e := os.Open(os.DevNull)
			if e != nil {
				t.Fatal(e)
			}
			defer input.Close()
			output, e := os.CreateTemp(t.TempDir(), "closure-")
			if e != nil {
				t.Fatal(e)
			}
			defer output.Close()
			p := Packet{InitSHA256: strings.Repeat("a", 64), InitSize: 1, Configuration: json.RawMessage(`{}`), Language: "en", Data: "/tmp", Project: "/tmp"}
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			e = Start(ctx, image, archive, p, input, output, output)
			body, _ := os.ReadFile(output.Name())
			if e == nil || strings.Contains(string(body), "HOST_LIBRARY_FALLBACK") {
				t.Fatalf("host libraries admitted: %v %s", e, body)
			}
			if empty && !strings.Contains(string(body), "SEPIA_BOOTSTRAP_LOADER_POLICY") {
				t.Fatalf("empty closure failed before all roots were masked: %v %s", e, body)
			}
		})
	}
}
