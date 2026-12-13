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
    "file": "extensions/lsp/languages.ts",
    "find": "s==='node_modules'||",
    "replace": "",
    "expect": "LSP projection omits unrepresentable imported paths",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP2 module read failure",
    "file": "extensions/lsp/source-index.ts",
    "find": "if('problem' in value)throw omit(value.problem==='too large'?'projection-too-large':'unreadable');",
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
,
{
  "name": "NAV1 config line comments",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(n===47){i+=2;while(i<text.length&&text.charCodeAt(i)!==10&&text.charCodeAt(i)!==13)i++;continue;}",
  "replace": "",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config trailing commas",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(text[i]===','){i++;space();if(text[i]==='}'){i++;return result;}continue;}",
  "replace": "if(text[i]===','){i++;continue;}",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config depth bound",
  "file": "extensions/lsp/ts-config.ts",
  "find": "depth>JSON_DEPTH||",
  "replace": "",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config node bound",
  "file": "extensions/lsp/ts-config.ts",
  "find": "||++nodes>JSON_NODES",
  "replace": "",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config trailing text",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(i!==text.length)throw malformed();",
  "replace": "",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config control in string",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(c<32)throw malformed();",
  "replace": "",
  "expect": "LSP config reader takes comments, trailing commas and escapes, and refuses the rest",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 denied nearest config stops discovery",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(io.hidden(file)){note('denied');return {config:null,aliases:[],notFollowed};}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 absent config candidate continues",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(!io.permitted(file)){if(io.hidden(file))",
  "replace": "if(!io.permitted(file)){if(true)",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends cycle",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(seen.has(current)){note('cycle');break;}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends depth",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(chain.length>EXTENDS_DEPTH){note('too-deep');break;}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends package",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(!extended.startsWith('./')&&!extended.startsWith('../'))",
  "replace": "if(false)",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends outside root",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(!inside(root,named)){note('outside');break;}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends config name",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(!configName(candidate)||",
  "replace": "if(",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends hidden folder",
  "file": "extensions/lsp/ts-config.ts",
  "find": "!representablePath(relative(root,candidate))",
  "replace": "false",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 extends denied",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(!io.permitted(candidate)){if(io.hidden(candidate)){stop='denied';break;}stop='missing';continue;}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 alias target outside root",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(absolute!==root&&!inside(root,absolute)){note('outside');return undefined;}",
  "replace": "",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 alias target hidden or package folder",
  "file": "extensions/lsp/ts-config.ts",
  "find": "&&representablePath(path);",
  "replace": ";",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 native pattern count",
  "file": "extensions/lsp/ts-config.ts",
  "find": "keys.length>MAX_PATTERNS)return false",
  "replace": "false)return false",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 native target count",
  "file": "extensions/lsp/ts-config.ts",
  "find": "targets.length<=MAX_TARGETS",
  "replace": "true",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 pattern single wildcard",
  "file": "extensions/lsp/ts-config.ts",
  "find": "stars(pattern)<=1",
  "replace": "true",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 baseUrl folded into paths",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(baseUrl!==undefined&&!aliases.some(a=>a.pattern==='*')&&aliases.length<MAX_PATTERNS){",
  "replace": "if(false){",
  "expect": "LSP aliases follow a relative extends chain and merge baseUrl and paths as tsc does",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 paths relative to baseUrl",
  "file": "extensions/lsp/ts-config.ts",
  "find": "targetOf(baseUrl??paths!.dir,t as string)",
  "replace": "targetOf(paths!.dir,t as string)",
  "expect": "LSP aliases follow a relative extends chain and merge baseUrl and paths as tsc does",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 child config overrides",
  "file": "extensions/lsp/ts-config.ts",
  "find": "for(const level of [...chain].reverse()){",
  "replace": "for(const level of chain){",
  "expect": "LSP aliases follow a relative extends chain and merge baseUrl and paths as tsc does",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 longest prefix pattern",
  "file": "extensions/lsp/ts-config.ts",
  "find": "head.length>prefix",
  "replace": "true",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 exact pattern first",
  "file": "extensions/lsp/ts-config.ts",
  "find": "if(alias.pattern===specifier){best=alias;matched='';break;}",
  "replace": "",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 matched text is data",
  "file": "extensions/lsp/ts-config.ts",
  "find": "t.replace('*',()=>matched)",
  "replace": "t.replace('*',matched)",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 alias follows only sources of its language",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(alias){if(languageOf(candidate)!==language)continue;",
  "replace": "if(alias){",
  "expect": "LSP alias soft budget does not charge non-source exact candidates",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 alias probe budget",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(++probes>ALIAS_PROBES){budgeted=true;return false;}",
  "replace": "",
  "expect": "LSP alias resolution is bounded in the candidates it examines",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 aliases for TypeScript projections",
  "file": "extensions/lsp/source-index.ts",
  "find": "const aliases=language==='typescript'?typescriptAliases(",
  "replace": "const aliases=false?typescriptAliases(",
  "expect": "LSP projection follows aliases to permitted sources of its language and leaves the rest unresolved",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 config candidates are resolutions",
  "file": "extensions/lsp/source-index.ts",
  "find": "resolutions.set(file,state);return state;",
  "replace": "return state;",
  "expect": "LSP config candidates are recorded as resolutions of the projection",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 batches share their aliases",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "||JSON.stringify(snapshot.typescriptPaths)!==JSON.stringify(first.typescriptPaths)",
  "replace": "",
  "expect": "LSP host catalog follows no alias past a config the worker view withholds",
  "tests": [
    "test/lsp-alias-catalog.test.ts"
  ]
},
{
  "name": "NAV1 host validates aliases",
  "file": "supervisor/language-service.ts",
  "find": "if(v.typescriptPaths!==undefined&&(language!=='typescript'||!validTypescriptPaths(v.typescriptPaths)))throw lspFailure();",
  "replace": "",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 host accepts the alias key",
  "file": "supervisor/language-service.ts",
  "find": "'query,sources,typescriptPaths'",
  "replace": "'query,sources'",
  "expect": "LSP alias patterns match as tsc does and reach the native server rebased and bounded",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "NAV1 manifest absent config is no denial",
  "file": "supervisor/catalog-service.ts",
  "find": "return this.#withheld.has(relative(this.root,file));",
  "replace": "return true;",
  "expect": "LSP host catalog follows aliases past absent configs and attests every config by content",
  "tests": [
    "test/lsp-alias-catalog.test.ts"
  ]
},
{
  "name": "NAV1 configs attested by content",
  "file": "supervisor/catalog-service.ts",
  "find": "e.path.endsWith('/go.mod')||configName(e.path))",
  "replace": "e.path.endsWith('/go.mod'))",
  "expect": "LSP host catalog follows aliases past absent configs and attests every config by content",
  "tests": [
    "test/lsp-alias-catalog.test.ts"
  ]
},
{
  "name": "NAV1 native aliases TypeScript only",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "language != \"typescript\" || ",
  "replace": "",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native pattern bound",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "len(paths) > MaxPathPatterns",
  "replace": "false",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native target bound",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "len(targets) > MaxPathTargets",
  "replace": "false",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native target segments",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "segment == \"\" || segment[0] == '.' || segment == \"node_modules\"",
  "replace": "segment == \"\"",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native single wildcard",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "strings.Count(text, \"*\") > 1",
  "replace": "false",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native alias control characters",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "r < 32 || r == 127 || r == '\\\\'",
  "replace": "r < 0",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native alias length",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "utf8.RuneCountInString(text) > limit",
  "replace": "false",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native request checks aliases",
  "file": "carrier/languageowner/owner_linux_amd64.go",
  "find": "if ValidatePaths(language, options.TypeScriptPaths) != nil {",
  "replace": "if false {",
  "expect": "TestTypeScriptPathsRefusedBeforeStarting",
  "runner": "go"
},
{
  "name": "NAV1 native targets relative to the config",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "\"./\"+target",
  "replace": "target",
  "expect": "TestTypeScriptConfigIsMarshalledWithFixedOptions",
  "runner": "go"
},
{
  "name": "NAV1 native fixed types",
  "file": "carrier/languageowner/tsconfig_linux_amd64.go",
  "find": "Types: []string{}",
  "replace": "Types: nil",
  "expect": "TestTypeScriptConfigIsMarshalledWithFixedOptions",
  "runner": "go"
}
,
{
  "name": "NAV1 shared exclusion of vendor folders",
  "file": "extensions/lsp/languages.ts",
  "find": "s==='vendor'",
  "replace": "false",
  "expect": "LSP aliases refuse deep, cyclic, package, denied and escaping chains without reading them",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
}
,
{
  "name": "NAV1 candidate through a file is missing",
  "file": "extensions/lsp/source-index.ts",
  "find": "if((error as NodeJS.ErrnoException).code==='ENOTDIR')return undefined;",
  "replace": "",
  "expect": "LSP candidates through a file are missing, for aliases and relative imports alike",
  "tests": [
    "test/lsp-aliases.test.ts"
  ]
},
{
  "name": "RVB1 rewritten spellings are not representable",
  "file": "extensions/lsp/languages.ts",
  "find": "||REWRITTEN.test(path))return false;",
  "replace": ")return false;",
  "expect": "LSP projection and discovery never hand the policy a path it judges under another spelling",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB1 names rewritten only when absent stay representable",
  "file": "extensions/lsp/languages.ts",
  "find": "REWRITTEN.test(path))return false;",
  "replace": "REWRITTEN.test(path)||path.normalize('NFD')!==path)return false;",
  "expect": "LSP projects and indexes names whose spelling pi rewrites only when the path is absent",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB5 control characters are not representable",
  "file": "extensions/lsp/languages.ts",
  "find": "/[\\\\\\x00-\\x1f\\x7f]/.test(path)||",
  "replace": "",
  "expect": "LSP config chain does not follow a name with a control character or a backslash",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB2 representable depth bound",
  "file": "extensions/lsp/languages.ts",
  "find": "parts.length<=PATH_DEPTH&&",
  "replace": "",
  "expect": "LSP config chain cost does not grow with the depth of an extends target",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB2 representable byte bound",
  "file": "extensions/lsp/languages.ts",
  "find": "Buffer.byteLength(path)>PATH_BYTES||",
  "replace": "",
  "expect": "LSP paths refuse control characters, backslashes, empty segments and paths past their bounds",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB2 admission is representable",
  "file": "extensions/lsp/source-index.ts",
  "find": "&&(file===this.root||representablePath(relative(this.root,file)))",
  "replace": "",
  "expect": "LSP refuses a target past the depth bound before it looks for a config",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB2 folders observed once",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(observed.has(dir))break;",
  "replace": "",
  "expect": "LSP observes each folder once per projection",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB2 config probe honours cancellation",
  "file": "extensions/lsp/source-index.ts",
  "find": "    if(options.signal?.aborted)throw refused();at=join(at,part);",
  "replace": "    if(false)throw refused();at=join(at,part);",
  "expect": "LSP projection stops looking for a config once it is cancelled",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB7 linked alias folder not followed",
  "file": "extensions/lsp/source-index.ts",
  "find": "||linked(candidate))continue;",
  "replace": ")continue;",
  "expect": "LSP alias candidates and Go packages reached through a linked folder are not followed",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB7 linked Go package not followed",
  "file": "extensions/lsp/source-index.ts",
  "find": "&&this.#permitted(directory,allowed)&&!linked(directory)",
  "replace": "&&this.#permitted(directory,allowed)",
  "expect": "LSP alias candidates and Go packages reached through a linked folder are not followed",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB3 unreadable config version recorded",
  "file": "extensions/lsp/source-index.ts",
  "find": "else if(before!==undefined)versions.set(file,'problem' in value&&value.problem==='held'?'held':before);",
  "replace": "",
  "expect": "LSP config that stands but cannot be read is an input: fixing it in place invalidates the projection",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB1 restored paths are representable",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "||name!==''&&!representablePath(name))throw fail();",
  "replace": ")throw fail();",
  "expect": "LSP catalog restore refuses a path the read policy would judge under another spelling",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "RVB1 worker view asks only representable paths",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "representablePath(path)&&allowed('/project/'+path)",
  "replace": "allowed('/project/'+path)",
  "expect": "worker read view hands the policy no path it would judge under another spelling",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "RVB4 worker sends withheld config candidates",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(!permitted(path==='.'?name:path+'/'+name))",
  "replace": "if(false)",
  "expect": "host catalogue stops the config search at a withheld candidate whether or not it exists",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "RVB4 host stops at withheld candidates",
  "file": "supervisor/catalog-service.ts",
  "find": "return this.#withheld.has(relative(this.root,file));",
  "replace": "return false;",
  "expect": "host catalogue stops the config search at a withheld candidate whether or not it exists",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "RVB4 binding covers withheld candidates",
  "file": "supervisor/catalog-service.ts",
  "find": "+'\\n'+v.withheld)",
  "replace": ")",
  "expect": "host catalogue binds its persisted generation to the withheld config candidates",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "RVB4 withheld bits only on folders",
  "file": "supervisor/catalog-service.ts",
  "find": "if(!e.directory)throw fail();",
  "replace": "",
  "expect": "catalogue protocol bounds the withheld config bits",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "RVB6 edit error before reread",
  "file": "extensions/lsp/edit-proposals.ts",
  "find": "if(result.isError)failure='edit-error';\n    const after=this.#read(c.path,allowed).text;",
  "replace": "\n    const after=this.#read(c.path,allowed).text;if(result.isError)failure='edit-error';",
  "expect": "LSP application reports an edit error when the edit tool fails and its file can no longer be read",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "RVB8 preview checks cancellation first",
  "file": "extensions/lsp/edit-proposals.ts",
  "find": "this.#alive(signal);if(this.#busy)throw fail();const kept",
  "replace": "if(this.#busy)throw fail();const kept",
  "expect": "LSP preview of a cancelled request reads nothing",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "GLM2 exact edit dispatch target",
  "file": "extensions/lsp/edit-proposals.ts",
  "find": "path:join(this.#source.root,c.path),edits:",
  "replace": "path:c.path,edits:",
  "expect": "LSP dispatch preserves the exact preview target",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "GLM2 candidate resolution memo",
  "file": "extensions/lsp/source-index.ts",
  "find": "const cached=found.get(candidate);",
  "replace": "const cached=undefined;",
  "expect": "LSP repeated dependency resolution has linear policy cost",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 global distinct probe ceiling",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!alias&&++work>RESOLUTION_PROBES)throw omit('work-budget');",
  "replace": "if(false)throw omit('work-budget');",
  "expect": "LSP relative dependency resolution stops at a shared projection budget",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 projection work ceiling",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(++effort>PROJECTION_WORK)throw omit('work-budget');",
  "replace": "if(false)throw omit('work-budget');",
  "expect": "LSP Go package probing shares the finite projection work budget",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 leased config cannot be reused",
  "file": "extensions/lsp/source-index.ts",
  "find": "'problem' in value&&value.problem==='held'?'held':before",
  "replace": "before",
  "expect": "LSP transiently leased configs never produce a reusable projection",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 linked prefix identity",
  "file": "extensions/lsp/source-index.ts",
  "find": "s.isSymbolicLink()?'link':",
  "replace": "",
  "expect": "LSP ignores linked dependency ancestors",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 finite native shards",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(planned.length>=2)return false;",
  "replace": "if(planned.length>=3)return false;",
  "expect": "semantic refresh projects only the two dispatched shards",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM2 deferred roots retained",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "state.queue=deferred;",
  "replace": "state.queue=[];",
  "expect": "semantic refresh projects only the two dispatched shards",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM2 cumulative catalog work ceiling",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(++work>32768)throw stepBudget;",
  "replace": "if(false)throw stepBudget;",
  "expect": "semantic refresh defers roots at its cumulative work budget",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM2 initial view reused across steps",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(state.view===undefined){const view=",
  "replace": "if(true){const view=",
  "expect": "worker catalogue evaluates one initial view",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "GLM2 live view before attestation",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(!await this.#same(state,currentSignal))throw fail();",
  "replace": "if(false)throw fail();",
  "expect": "worker catalogue revalidates live authority",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "GLM2 live view after attestation",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "||!await this.#same(state,currentSignal))throw fail();",
  "replace": ")throw fail();",
  "expect": "worker catalogue revalidates live authority",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "GLM2 worker view yields cancellation",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(i>0&&i%128===0){",
  "replace": "if(false){",
  "expect": "worker catalogue view yields to cancellation",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "GLM2 linked-prefix memo cost",
  "file": "extensions/lsp/source-index.ts",
  "find": "let link=prefixes.get(at);",
  "replace": "let link=undefined;",
  "expect": "LSP observes each folder once per projection",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM2 shard validation yields",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "     await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();",
  "replace": "     this.#alive(signal);if(this.#refresh!==state||state.policy!==this.#policyVersion())throw fail();",
  "expect": "semantic shard result verification yields between members",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 memo hits do not charge projection work",
  "file": "extensions/lsp/source-index.ts",
  "find": "const cached=found.get(candidate);",
  "replace": "charge();const cached=found.get(candidate);",
  "expect": "LSP cached barrel candidates do not consume",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM3 relative budget independent of alias budget",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!alias&&++work>RESOLUTION_PROBES)throw omit('work-budget');",
  "replace": "if(++work>RESOLUTION_PROBES)throw omit('work-budget');",
  "expect": "LSP relative probes do not steal",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM3 Go candidates must be directories",
  "file": "extensions/lsp/source-index.ts",
  "find": "available=state==='other'&&entryAt(directory)?.isDirectory()===true;",
  "replace": "available=state!=='missing';",
  "expect": "LSP Go imports naming a regular file",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM3 restore memoizes each metadata kind",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "let stamp=memo.get(next);",
  "replace": "let stamp=undefined;",
  "expect": "semantic restore checks shared metadata once",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 restore checks cached expected resolution",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(expected&&stamp!==v)throw fail();",
  "replace": "if(false)throw fail();",
  "expect": "semantic restore rejects conflicting expected resolutions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 restore yields within dependency record",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(++examined%128===0){await new Promise<void>(r=>setImmediate(r));current(true);}",
  "replace": "if(++examined%128===0){current();}",
  "expect": "semantic restore yields within one dependency record",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 restore observes policy after yields",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(generation!==this.#generation||checkPolicy&&policy!==this.#policyVersion())throw fail();};",
  "replace": "if(generation!==this.#generation)throw fail();};",
  "expect": "semantic restore observes revoked policy during remapping",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 restore revalidates memoized metadata",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "await this.#validate(versions,directories,allowed,signal,resolutions);await attest(signal);",
  "replace": "await attest(signal);",
  "expect": "semantic restore revalidates memoized candidates after yielding",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 Go memo hits do not charge projection work",
  "file": "extensions/lsp/source-index.ts",
  "find": "let available=goStates.get(directory);",
  "replace": "charge();let available=goStates.get(directory);",
  "expect": "LSP repeated Go package imports charge only distinct work",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM3 restore checks cancellation between metadata kinds",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "current();const result=new Map<string,string>();",
  "replace": "const result=new Map<string,string>();",
  "expect": "semantic restore checks cancellation between metadata kinds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "GLM3 directory open failure is a bounded refusal",
  "file": "extensions/lsp/source-index.ts",
  "find": "let fd:number;try{fd=holdFolder(file);}catch(error){throw mapped(error);}",
  "replace": "const fd=holdFolder(file);",
  "expect": "LSP discovery of a folder it cannot open refuses without a host path",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM4 relative assets stay outside the source projection",
  "file": "extensions/lsp/source-index.ts",
  "find": "    if(languageOf(candidate)!==language)continue;\n",
  "replace": "",
  "expect": "LSP relative asset imports stay unresolved",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "GLM4 JSON assets cannot poison the complete semantic catalog",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(languageOf(candidate)!==language)continue;\n    if(!this.#permitted(candidate,allowed)",
  "replace": "if(languageOf(candidate)!==language&&!candidate.endsWith('.json'))continue;\n    if(!this.#permitted(candidate,allowed)",
  "expect": "semantic catalog remains complete when ordinary sources import existing assets",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT unreadable codes become an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "const UNREADABLE_CODES=new Set(['EACCES','EPERM','ELOOP','ENOENT','ENOTDIR']);",
  "replace": "const UNREADABLE_CODES=new Set(['EPERM','ELOOP','ENOENT','ENOTDIR']);",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT other raw errors are a generic refusal",
  "file": "extensions/lsp/source-index.ts",
  "find": "return UNREADABLE_CODES.has(code)?new Unreadable(code):refused();",
  "replace": "return UNREADABLE_CODES.has(code)?new Unreadable(code):error;",
  "expect": "semantic revisions map a raw file-system error",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a source gone since the checkpoint refuses generically",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!allowed(file)||plain(()=>realpathSync(file))!==file)throw refused();\n const s=plain",
  "replace": "if(!allowed(file)||realpathSync(file)!==file)throw refused();\n const s=plain",
  "expect": "semantic restore of a source gone since the checkpoint",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT entryAt maps a raw error",
  "file": "extensions/lsp/source-index.ts",
  "find": "if((error as NodeJS.ErrnoException).code==='ENOTDIR')return undefined;throw mapped(error);",
  "replace": "if((error as NodeJS.ErrnoException).code==='ENOTDIR')return undefined;throw error;",
  "expect": "semantic restore with a candidate it cannot look at refuses without a host path",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a folder that refused the look is observed",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(error instanceof Unreadable)observe(at);throw error;",
  "replace": "throw error;",
  "expect": "semantic catalog never reuses an omission as an indexed root",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT an unlistable Go package records its own stamp",
  "file": "extensions/lsp/source-index.ts",
  "find": "try{d=this.#directory(directory,allowed);}catch(error){if(error instanceof Unreadable)directoryVersions.set(directory,directoryRevision(directory,allowed));throw error;}",
  "replace": "d=this.#directory(directory,allowed);",
  "expect": "semantic catalog leaves out a Go root whose package folder",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT an unreadable entry becomes an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "   if(cause instanceof Unreadable)throw omit('unreadable');",
  "replace": "   if(cause instanceof Unreadable)throw cause;",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a raw error that is no refusal is made generic",
  "file": "extensions/lsp/source-index.ts",
  "find": "throw cause.message===\"SEPIA_LSP_REFUSED\"?cause:refused();",
  "replace": "throw cause;",
  "expect": "semantic projection whose policy fails is a generic refusal",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a step budget passes through the projection",
  "file": "extensions/lsp/source-index.ts",
  "find": "   if(!(cause instanceof Error))throw cause;",
  "replace": "   if(!(cause instanceof Error))throw refused();",
  "expect": "semantic refresh defers roots at its cumulative work budget",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT the omission carries the root's revision",
  "file": "extensions/lsp/source-index.ts",
  "find": "   if(!versions.has(targetFile))versions.set(targetFile,sourceRevision(targetFile,allowed));\n",
  "replace": "",
  "expect": "semantic catalog leaves out a Go root whose package folder",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT discovery leaves out an unlistable folder",
  "file": "extensions/lsp/source-index.ts",
  "find": "      if(!(error instanceof Unreadable))throw error;\n",
  "replace": "      throw error;\n",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT import bounds of one file are an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "let values:string[];try{values=literalImports(text,language);}catch{return undefined;}",
  "replace": "const values=literalImports(text,language);",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a file past its byte bound is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!('bytes' in value))throw omit('problem' in value&&value.problem==='too large'?'projection-too-large':'unreadable');",
  "replace": "if(!('bytes' in value))throw refused();",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a file past its byte bound is named too large",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!('bytes' in value))throw omit('problem' in value&&value.problem==='too large'?'projection-too-large':'unreadable');",
  "replace": "if(!('bytes' in value))throw omit('unreadable');",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT the projection byte bound is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(bytes>1<<20)throw omit('projection-too-large');",
  "replace": "if(bytes>1<<20)throw refused();",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT the projection file bound is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(sources.length>=256)throw omit('projection-too-large');",
  "replace": "if(sources.length>=256)throw refused();",
  "expect": "semantic catalog leaves out a root whose projection passes its file bound",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT the relative probe budget is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!alias&&++work>RESOLUTION_PROBES)throw omit('work-budget');",
  "replace": "if(!alias&&++work>RESOLUTION_PROBES)throw refused();",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a module read past its bound is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if('problem' in value)throw omit(value.problem==='too large'?'projection-too-large':'unreadable');",
  "replace": "if('problem' in value)throw refused();",
  "expect": "semantic catalog leaves out a Go root whose package folder",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT an unreadable source is named unreadable",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!('bytes' in value))throw omit('problem' in value&&value.problem==='too large'?'projection-too-large':'unreadable');",
  "replace": "if(!('bytes' in value))throw omit('projection-too-large');",
  "expect": "semantic catalog leaves out a source it cannot read",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a source that is not UTF-8 is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "const decoded=(bytes:Uint8Array)=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw omit('invalid-content');}};",
  "replace": "const decoded=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true}).decode(bytes);",
  "expect": "semantic catalog leaves out a source that is not UTF-8",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 an invalid module name is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(!validModule(found))throw omit('invalid-content');",
  "replace": "if(!validModule(found))throw refused();",
  "expect": "semantic catalog leaves out a Go root whose module file is not usable",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 an entry that is no regular file is an omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(entryAt(file)!==undefined)throw omit('unreadable');",
  "replace": "if(entryAt(file)!==undefined)throw refused();",
  "expect": "semantic catalog leaves out a Go root whose module file is not usable",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a held file keeps its own revision in a transient omission",
  "file": "extensions/lsp/source-index.ts",
  "find": "for(const [file,version] of kept)if(version==='held'){kept.set(file,sourceRevision(file,allowed));transient=true;}",
  "replace": "",
  "expect": "semantic catalog leaves out a source held under a write lease",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a held config leaves its root out",
  "file": "extensions/lsp/source-index.ts",
  "find": "  for(const version of versions.values())if(version==='held')throw omit('unreadable');\n",
  "replace": "",
  "expect": "LSP transiently leased configs never produce a reusable projection",
  "tests": [
    "test/lsp-paths.test.ts"
  ]
},
{
  "name": "OMIT2 the pending-name bound has a witness",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(pending.length>1024)throw omit('projection-too-large');",
  "replace": "if(false)throw omit('projection-too-large');",
  "expect": "semantic projection stops at its bound of pending names",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 the Go package entry bound has a witness",
  "file": "extensions/lsp/source-index.ts",
  "find": "if(++entries>8192)throw omit('work-budget');",
  "replace": "if(++entries>1<<30)throw omit('work-budget');",
  "expect": "semantic projection stops at its bound of entries in one Go package folder",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
}
];
