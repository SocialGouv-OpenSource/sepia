export const mutations = [
  {
    "name": "LSP2 directory identity",
    "file": "extensions/lsp/source-index.ts",
    "find": "stamp(lstatSync(d.path,{bigint:true}))!==d.stamp",
    "replace": "false",
    "expect": "LSP discovery refuses a replacement mount",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 directory permissions",
    "file": "extensions/lsp/source-index.ts",
    "find": "!this.#permitted(d.path,allowed)",
    "replace": "false",
    "expect": "LSP discovery invalidates changed directories",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 cursor count",
    "file": "extensions/lsp/source-index.ts",
    "find": "this.#scans.size>=2",
    "replace": "false",
    "expect": "LSP discovery invalidates changed directories",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 page matches",
    "file": "extensions/lsp/source-index.ts",
    "find": "matches.length<limit",
    "replace": "matches.length<limit*2",
    "expect": "LSP discovery pages a bounded cursor",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 close expiry",
    "file": "extensions/lsp/source-index.ts",
    "find": "for(const id of this.#scans.keys())this.#drop(id);",
    "replace": "",
    "expect": "LSP discovery invalidates changed directories",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 snapshot family",
    "file": "extensions/lsp/source-index.ts",
    "find": "languageOf(file)!==language",
    "replace": "false",
    "expect": "LSP source projection refuses escapes",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 explicit include bound",
    "file": "extensions/lsp/source-index.ts",
    "find": "options.include.length>64",
    "replace": "false",
    "expect": "LSP source projection refuses escapes",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 module publication",
    "file": "extensions/lsp/source-index.ts",
    "find": "versions.set(file,after);",
    "replace": "if(!file.endsWith(\"/go.mod\"))versions.set(file,after);",
    "expect": "LSP Python and Go projections follow local imports",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 import hash invalidation",
    "file": "extensions/lsp/source-index.ts",
    "find": "createHash(\"sha256\").update(text).digest(\"hex\")",
    "replace": "\"constant\"",
    "expect": "LSP projections reread changed imports",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 specifier count",
    "file": "extensions/lsp/imports.ts",
    "find": "out.size>256",
    "replace": "false",
    "expect": "LSP literal imports cover common language forms",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 specifier bytes",
    "file": "extensions/lsp/imports.ts",
    "find": "s.length>512",
    "replace": "false",
    "expect": "LSP literal imports cover common language forms",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 go alias",
    "file": "extensions/lsp/imports.ts",
    "find": "add(t[i+2]!.value);i+=2;",
    "replace": "i+=2;",
    "expect": "LSP literal imports cover common language forms",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 mixed language",
    "file": "supervisor/language-service.ts",
    "find": "languageOf(source.path)!==language",
    "replace": "false",
    "expect": "LSP multilingual packets reject mixed",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 module validation",
    "file": "supervisor/language-service.ts",
    "find": "language!=='go'||!validModule(v.module)",
    "replace": "false",
    "expect": "LSP multilingual packets reject mixed",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 archive pin",
    "file": "carrier/languageassets/assets.go",
    "find": "base64.StdEncoding.EncodeToString(sum[:]) != PyrightIntegrity",
    "replace": "base64.StdEncoding.EncodeToString(sum[:]) == \"\"",
    "expect": "TestLanguageAssetsRejectArchiveIdentityAndUnsafeEntries",
    "runner": "go"
  },
  {
    "name": "LSP2 archive duplicate",
    "file": "carrier/languageassets/assets.go",
    "find": "|| seen[name]",
    "replace": "|| false",
    "expect": "TestLanguageAssetsRejectArchiveIdentityAndUnsafeEntries",
    "runner": "go"
  },
  {
    "name": "LSP2 archive selection",
    "file": "carrier/languageassets/assets.go",
    "find": "!strings.HasPrefix(name, \"dist/\") && name != \"LICENSE.txt\" && name != \"package.json\"",
    "replace": "false",
    "expect": "TestLanguageAssetsKeepOnlyServerAndLicense",
    "runner": "go"
  },
  {
    "name": "LSP2 archive maps",
    "file": "carrier/languageassets/assets.go",
    "find": "strings.HasSuffix(name, \".map\")",
    "replace": "false",
    "expect": "TestLanguageAssetsKeepOnlyServerAndLicense",
    "runner": "go"
  },
  {
    "name": "LSP2 cancel retires cursor",
    "file": "extensions/lsp/source-index.ts",
    "find": "if(options.cursor)this.#drop(options.cursor);",
    "replace": "",
    "expect": "LSP discovery invalidates changed directories",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 page work bound",
    "file": "extensions/lsp/source-index.ts",
    "find": "examined<8192",
    "replace": "examined<16000",
    "expect": "LSP discovery yields a cursor even",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 cursor expires",
    "file": "extensions/lsp/source-index.ts",
    "find": "120000",
    "replace": "240000",
    "expect": "LSP discovery expires cursor descriptors",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 source representation",
    "file": "extensions/lsp/source-index.ts",
    "find": "if(!representable(candidate)||",
    "replace": "if(false||",
    "expect": "LSP projection omits unrepresentable imported paths",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 module read failure",
    "file": "extensions/lsp/source-index.ts",
    "find": "if('problem' in value)throw refused();",
    "replace": "",
    "expect": "LSP Go refuses an unusable nearest module",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 basename extension",
    "file": "extensions/lsp/languages.ts",
    "find": "if(dot<=path.lastIndexOf(\"/\")+1)return undefined;",
    "replace": "",
    "expect": "LSP registry requires a basename extension",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 python continued statement",
    "file": "extensions/lsp/imports.ts",
    "find": "return token.value!=='\\n'||nesting===0&&all[i-1]?.value!=='\\\\';",
    "replace": "return true;",
    "expect": "LSP Python literal imports handle multiline",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 SDK optional object exclusion",
    "file": "scripts/strict-package.mjs",
    "find": "&&!name.endsWith('.syso')",
    "replace": "",
    "expect": "LSP Go SDK excludes optional object files",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 native language family",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "language != family(sources[0].Path)",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP2 native control characters",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "r < 32 || r == 127 || r == '\\\\'",
    "replace": "r == '\\\\'",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP2 diagnostic registration method",
    "file": "supervisor/lsp-client.ts",
    "find": "r[0].method==='textDocument/diagnostic'",
    "replace": "true",
    "expect": "LSP accepts only the read-only diagnostic registration",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 diagnostic report family",
    "file": "supervisor/lsp-client.ts",
    "find": "language==='go'&&value",
    "replace": "value",
    "expect": "LSP normalizes only the pinned Go completed",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 diagnostic report exact shape",
    "file": "supervisor/lsp-client.ts",
    "find": "Object.keys(value).sort().join(',')==='items,kind'",
    "replace": "true",
    "expect": "LSP normalizes only the pinned Go completed",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 TypeScript bytes pin",
    "file": "scripts/strict-package.mjs",
    "find": "createHash(\"sha256\").update(body).digest(\"hex\")===entry.sha256",
    "replace": "true",
    "expect": "LSP release inputs verify server bytes",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 gopls version pin",
    "file": "scripts/strict-package.mjs",
    "find": "info.Version===\"v0.21.1\"",
    "replace": "true",
    "expect": "LSP release inputs verify server bytes",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 gopls replacement refusal",
    "file": "scripts/strict-package.mjs",
    "find": "info.Replace===undefined",
    "replace": "true",
    "expect": "LSP release inputs verify server bytes",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 native runtime page budget",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "data+int64(entries)*8192 > limit",
    "replace": "false",
    "expect": "TestProductRuntimeAccountsForPageAndDirectoryAllocation",
    "runner": "go"
  },
  {
    "name": "LSP2 native multilingual runtime capacity",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "768 << 20",
    "replace": "512 << 20",
    "expect": "TestProductRuntimeAccountsForPageAndDirectoryAllocation",
    "runner": "go"
  },
  {
    "name": "LSP2 build runtime page budget",
    "file": "scripts/strict-package.mjs",
    "find": "receipt.dataBytes+receipt.entries*8192<=768*1024*1024",
    "replace": "receipt.dataBytes<=768*1024*1024",
    "expect": "LSP release budget includes per-file allocation",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 language comment grammar",
    "file": "extensions/lsp/imports.ts",
    "find": "language===\"python\"?c===\"#\":text.startsWith(\"//\",i)",
    "replace": "c===\"#\"||text.startsWith(\"//\",i)",
    "expect": "LSP import comments follow the selected language grammar",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 uncertain owner admission",
    "file": "supervisor/language-service.ts",
    "find": "busy||uncertain||signal.aborted",
    "replace": "busy||signal.aborted",
    "expect": "LSP cancellation settles a stuck owner and blocks uncertain reuse",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "LSP2 owner settlement deadline",
    "file": "supervisor/language-service.ts",
    "find": "cleanupTimer=setTimeout(()=>resolve(false),3000)",
    "replace": "cleanupTimer=setTimeout(()=>resolve(false),9000)",
    "expect": "LSP cancellation settles a stuck owner and blocks uncertain reuse",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "LSP2 raw Go string escape",
    "file": "extensions/lsp/imports.ts",
    "find": "&&(language!==\"go\"||quote!==\"`\")",
    "replace": "",
    "expect": "LSP raw Go strings preserve imports",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 Python import statement end",
    "file": "extensions/lsp/imports.ts",
    "find": "while(j<t.length&&t[j]!.value!==\"\\n\"&&t[j]!.value!==\";\"){\n     if(t[j]!.value===\",\")",
    "replace": "while(j<t.length&&t[j]!.value!==\"\\n\"){\n     if(t[j]!.value===\",\")",
    "expect": "LSP Python statement separators preserve imports",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 bootstrap consumes parent archive",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "fd.Close()\n\tarchive.Close()\n\tsent :=",
    "replace": "fd.Close()\n\tsent :=",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "LSP2 bootstrap releases child archive",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "archive.Close()\n\tempty,",
    "replace": "empty,",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "LSP2 bootstrap retains shared backing",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "archive.Close()\n\tempty,",
    "replace": "archive.Close()\n\tinput.Close()\n\tempty,",
    "expect": "TestBootstrapKeepsRuntimeReadonlyAndOwnsItsLifetime",
    "runner": "go"
  },
  {
    "name": "LSP2 native host combined allocation",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "d.Size+d.DataBytes+int64(d.Limits.Entries)*8192 > limit",
    "replace": "false",
    "expect": "TestBootstrapHostBudgetIncludesBackingAndAllocation",
    "runner": "go"
  },
  {
    "name": "LSP2 native host invalid size",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "d.Size <= 0 ||",
    "replace": "false ||",
    "expect": "TestBootstrapHostBudgetIncludesBackingAndAllocation",
    "runner": "go"
  },
  {
    "name": "LSP2 native host invalid entries",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "d.Limits.Entries <= 0 || d.Limits.Entries > 65536",
    "replace": "false",
    "expect": "TestBootstrapHostBudgetIncludesBackingAndAllocation",
    "runner": "go"
  },
  {
    "name": "LSP2 native host mount capacity",
    "file": "carrier/bootstrap/bootstrap_linux_amd64.go",
    "find": "mountBytes, 3*p.Runtime.Limits.Entries+32",
    "replace": "min(mountBytes,512<<20), 3*p.Runtime.Limits.Entries+32",
    "expect": "TestBootstrapHostMountAccountsForBackingArchive",
    "runner": "go"
  },
  {
    "name": "LSP2 build host combined allocation",
    "file": "scripts/strict-package.mjs",
    "find": "receipt.size+receipt.dataBytes+receipt.entries*8192<=1536*1024*1024",
    "replace": "receipt.dataBytes+receipt.entries*8192<=1536*1024*1024",
    "expect": "LSP release host budget includes the backing archive",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 build host entries",
    "file": "scripts/strict-package.mjs",
    "find": "receipt.entries>0&&receipt.entries<=65536",
    "replace": "true",
    "expect": "LSP release host budget includes the backing archive",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP2 controller early admission identity",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "phase = \"ADMISSION\"\n\tlease, err := pool.Acquire(r.ID)",
    "replace": "phase = \"ADMISSION\"\n\tlease, err := pool.Acquire(r.ID+\"other\")",
    "expect": "TestControllerBusyPrecedesRuntimeCopy",
    "runner": "go"
  },
  {
    "name": "LSP2 controller retains admitted lease",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "Limit: time.Duration(r.LimitMS) * time.Millisecond}, lease)",
    "replace": "Limit: time.Duration(r.LimitMS) * time.Millisecond}, nil)",
    "expect": "real GUI startup and CLI share the provisioned catalog and refuse historical fallback",
    "tests": [
      "test/e2e/runtime-session.e2e.ts"
    ]
  },
  {
    "name": "LSP2 shared runtime forbids copying fallback",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "return capsule.ReadSealed(source, digest, a.Size, limits)",
    "replace": "return capsule.Snapshot(source, digest, a.Size, limits)",
    "expect": "TestControllerSharedRuntimeRequiresSealsAndReusesBacking",
    "runner": "go"
  },
  {
    "name": "LSP2 shared runtime fixed descriptor route",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "a.Path == sharedRuntimePath",
    "replace": "false",
    "expect": "TestControllerSharedRuntimeRequiresSealsAndReusesBacking",
    "runner": "go"
  },
  {
    "name": "LSP2 shared runtime pins before read-open",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "held, err := os.OpenFile(sharedRuntimePath, 0x200000, 0)",
    "replace": "held, err := os.OpenFile(sharedRuntimePath, os.O_RDONLY, 0)",
    "expect": "TestControllerSharedRuntimeRequiresSealsAndReusesBacking",
    "runner": "go"
  },
  {
    "name": "LSP2 shared runtime refuses special descriptors",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "info, err := held.Stat()\n\t\tif err != nil || !info.Mode().IsRegular()",
    "replace": "_, err = held.Stat()\n\t\tif err != nil",
    "expect": "TestControllerSharedRuntimeRequiresSealsAndReusesBacking",
    "runner": "go"
  },
{
  "name": "LSP2 download digest",
  "file": "scripts/language-assets.mjs",
  "find": "createHash('sha512').update(body).digest('base64')===PYRIGHT_INTEGRITY",
  "replace": "true",
  "expect": "LSP build download verifies bytes",
  "tests": [
    "test/lsp.test.ts"
  ]
},
{
  "name": "LSP2 download stream budget",
  "file": "scripts/language-assets.mjs",
  "find": "if(bytes>32<<20)throw new Error('language asset refused');",
  "replace": "",
  "expect": "LSP build download verifies bytes",
  "tests": [
    "test/lsp.test.ts"
  ]
},
{
  "name": "LSP2 download HTTP status",
  "file": "scripts/language-assets.mjs",
  "find": "!response.ok||!response.body",
  "replace": "!response.body",
  "expect": "LSP build download verifies bytes",
  "tests": [
    "test/lsp.test.ts"
  ]
},
{
  "name": "LSP2 download redirect refusal",
  "file": "scripts/language-assets.mjs",
  "find": "redirect:'error'",
  "replace": "redirect:'follow'",
  "expect": "LSP build download verifies bytes",
  "tests": [
    "test/lsp.test.ts"
  ]
},
{
  "name": "LSP2 download publication verification",
  "file": "scripts/language-assets.mjs",
  "find": "if(!verifiedPyright(body))throw new Error('language asset refused');",
  "replace": "",
  "expect": "LSP build download verifies bytes",
  "tests": [
    "test/lsp.test.ts"
  ]
}
];
