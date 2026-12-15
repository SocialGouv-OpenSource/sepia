export const mutations = [
  {
    "name": "LSP frame size",
    "file": "supervisor/lsp-client.ts",
    "find": "if(size>1<<20)",
    "replace": "if(false)",
    "expect": "LSP framing handles fragmented UTF-8",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP header limit",
    "file": "supervisor/lsp-client.ts",
    "find": "if(this.#pending.length>4096)",
    "replace": "if(false)",
    "expect": "LSP framing handles fragmented UTF-8",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP response shape",
    "file": "supervisor/lsp-client.ts",
    "find": "if(!w||('result' in value)===('error' in value))",
    "replace": "if(!w)",
    "expect": "LSP framing handles fragmented UTF-8",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP json rpc version",
    "file": "supervisor/lsp-client.ts",
    "find": "value.jsonrpc!=='2.0'",
    "replace": "false",
    "expect": "LSP framing handles fragmented UTF-8",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP total byte bound",
    "file": "supervisor/lsp-client.ts",
    "find": "this.#bytes>8<<20",
    "replace": "false",
    "expect": "LSP closes pending requests on pipe end",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP frame count bound",
    "file": "supervisor/lsp-client.ts",
    "find": "++this.#frames>4096",
    "replace": "false",
    "expect": "LSP closes pending requests on pipe end",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP actual capability",
    "file": "supervisor/lsp-client.ts",
    "find": "!caps[capability[1]]",
    "replace": "false",
    "expect": "LSP refuses a missing capability",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP result shape",
    "file": "supervisor/lsp-client.ts",
    "find": "if(action==='definition')return value===null||definition(value)||Array.isArray(value)&&value.every(definition);",
    "replace": "if(action==='definition')return true;",
    "expect": "LSP result validation refuses acknowledgements",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP reject client writes",
    "file": "supervisor/lsp-client.ts",
    "find": "code:-32601",
    "replace": "code:0",
    "expect": "LSP rejects server edits",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP source file count",
    "file": "supervisor/language-service.ts",
    "find": "v.sources.length>256",
    "replace": "false",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP source file bytes",
    "file": "supervisor/language-service.ts",
    "find": "Buffer.byteLength(source.text)>256<<10",
    "replace": "false",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP duplicate source",
    "file": "supervisor/language-service.ts",
    "find": "paths.has(source.path)",
    "replace": "false",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP query line",
    "file": "supervisor/language-service.ts",
    "find": "line>=lines.length",
    "replace": "false",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP query offset",
    "file": "supervisor/language-service.ts",
    "find": "character>lines[line]!.length",
    "replace": "false",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP uri membership",
    "file": "supervisor/language-service.ts",
    "find": "paths.has(path.slice(9))",
    "replace": "true",
    "expect": "LSP validates source closure, positions and result locations",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP base declaration packaging",
    "file": "scripts/strict-package.mjs",
    "find": "/^lib(?:\\.[A-Za-z0-9]+)*\\.d\\.ts$/.test(name)",
    "replace": "/^lib\\.[A-Za-z0-9.]+\\.d\\.ts$/.test(name)",
    "expect": "immutable language packaging includes",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP snapshot source permission",
    "file": "extensions/lsp/source-index.ts",
    "find": "representablePath(relative(this.root,file)))&&allowed(file);}",
    "replace": "representablePath(relative(this.root,file)));}",
    "expect": "LSP snapshot excludes denied content, links and executable configuration",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP snapshot recheck",
    "file": "extensions/lsp/source-index.ts",
    "find": "verify:(raw:Policy)=>{const policy=this.admitted(raw);",
    "replace": "verify:(raw:Policy)=>{const policy=this.admitted(()=>true);",
    "expect": "LSP snapshot excludes denied content, links and executable configuration",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP snapshot hidden config",
    "file": "extensions/lsp/languages.ts",
    "find": "!s||s.startsWith('.')||",
    "replace": "!s||",
    "expect": "LSP discovery pages a bounded cursor",
    "tests": [
      "test/lsp-index.test.ts"
    ]
  },
  {
    "name": "LSP physical descriptor authorization",
    "file": "extensions/shared/regular-file.ts",
    "find": "if (authorize && (named === undefined || !authorize(realpathSync(`/proc/self/fd/${named}`))))",
    "replace": "if (false)",
    "expect": "LSP snapshot excludes denied content, links and executable configuration",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP permission deny before index",
    "file": "extensions/permissions/index.ts",
    "find": "notStarted===undefined && !lockdown && decidePresented(\"plan\",{toolName:\"read\",input:{path:file}},{readOnly:true,openWorld:false},rules(),engineEnv(ctx)).decision.action===\"allow\"",
    "replace": "true",
    "expect": "LSP read authority follows real deny",
    "tests": [
      "test/lsp-permissions.test.ts"
    ]
  },
  {
    "name": "LSP permission reload before index",
    "file": "extensions/permissions/index.ts",
    "find": "publishReadPolicy(ctx=>{\n  if(notStarted!==undefined)throw new Error(\"SEPIA_LSP_REFUSED\");\n  reloadConfig(ctx);",
    "replace": "publishReadPolicy(ctx=>{\n  if(notStarted!==undefined)throw new Error(\"SEPIA_LSP_REFUSED\");",
    "expect": "LSP read authority follows real deny",
    "tests": [
      "test/lsp-permissions.test.ts"
    ]
  },
  {
    "name": "LSP implicit delegate retirement",
    "file": "supervisor/live-models.ts",
    "find": "for(const [id,d] of this.#delegates)if(d.lease.grant===null)this.#release(id);",
    "replace": "",
    "expect": "strict profile commit retires implicit delegates",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP explicit delegates retained",
    "file": "supervisor/live-models.ts",
    "find": "if(d.lease.grant===null)this.#release(id);",
    "replace": "this.#release(id);",
    "expect": "strict profile commit retires implicit delegates",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP provider consent scope",
    "file": "gui/child.ts",
    "find": "target.profile?.model===null?\"dialog.grantsAskProviderBody\":\"dialog.grantsAskBody\"",
    "replace": "\"dialog.grantsAskBody\"",
    "expect": "GUI provider-wide host consent",
    "tests": [
      "test/gui-child.test.ts"
    ]
  },
  {
    "name": "LSP pending prompt admission",
    "file": "gui/child.ts",
    "find": "||this.promptUnanswered||this.running()",
    "replace": "||this.running()",
    "expect": "GUI strict profile refuses a prompt",
    "tests": [
      "test/gui-child.test.ts"
    ]
  },
  {
    "name": "LSP stale optional target",
    "file": "supervisor/product-models.ts",
    "find": "try{resolved=catalog.resolve(grant.model);}catch{continue;}",
    "replace": "resolved=catalog.resolve(grant.model);",
    "expect": "stale optional grants",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "LSP fixed control envelope",
    "file": "extensions/shared/strict-control.ts",
    "find": "{...data,action,parent:strictParent()}",
    "replace": "{action,parent:strictParent(),...data}",
    "expect": "strict control data cannot replace",
    "tests": [
      "test/strict-control.test.ts"
    ]
  },
  {
    "name": "LSP startup controller absent",
    "file": "extensions/shared/session-profile-extension.ts",
    "find": "if (!controller) { notify(ctx, p(\"dialog.profilesApplyBeforeSending\"), \"error\"); return { action: \"handled\" }; }",
    "replace": "if (!controller) return;",
    "expect": "profile runtime refuses input after initial",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "LSP startup clears old controller",
    "file": "extensions/shared/session-profile-extension.ts",
    "find": "disposers.get(manager)?.(); controllers.delete(manager);",
    "replace": "disposers.get(manager)?.();",
    "expect": "profile runtime refuses input after initial",
    "tests": [
      "test/profile-runtime.test.ts"
    ]
  },
  {
    "name": "LSP native count",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "len(sources) > MaxFiles",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native per file",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "len(s.Text) > 256<<10",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native total",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "total > MaxBytes",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native duplicates",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "|| seen[s.Path]",
    "replace": "|| false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native hidden",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "strings.HasPrefix(part, \".\")",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native dependencies",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "part == \"node_modules\"",
    "replace": "false",
    "expect": "TestLanguageRejectsUnsafeSourcesBeforeStarting",
    "runner": "go"
  },
  {
    "name": "LSP native read only",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "\"--ro-bind-fd\", \"3\", \"/project\"",
    "replace": "\"--bind-fd\", \"3\", \"/project\"",
    "expect": "TestLanguageNativeBoundaryAndDeadline",
    "runner": "go"
  },
  {
    "name": "LSP native seccomp",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "\"--seccomp\", \"4\",",
    "replace": "",
    "expect": "TestLanguageNativeBoundaryAndDeadline",
    "runner": "go"
  },
  {
    "name": "LSP native deadline",
    "file": "carrier/languageowner/owner_linux_amd64.go",
    "find": "Limit: limit",
    "replace": "Limit: 30*time.Second",
    "expect": "TestLanguageNativeBoundaryAndDeadline",
    "runner": "go"
  },
  {
    "name": "LSP generic URI failure",
    "file": "supervisor/language-service.ts",
    "find": "}catch{throw lspFailure();}}",
    "replace": "}catch(error){throw error;}}",
    "expect": "LSP malformed result URIs produce only",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP snapshot files limit",
    "file": "extensions/lsp/source-index.ts",
    "find": "sources.length>=256",
    "replace": "false",
    "expect": "LSP snapshot bounds source counts",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP snapshot bytes limit",
    "file": "extensions/lsp/source-index.ts",
    "find": "bytes>1<<20",
    "replace": "false",
    "expect": "LSP snapshot bounds source counts",
    "tests": [
      "test/lsp.test.ts"
    ]
  },
  {
    "name": "LSP rule address classification",
    "file": "extensions/permissions/config.ts",
    "find": "...PATH_RULE_TOOLS, \"lsp\", \"web_search\"",
    "replace": "...PATH_RULE_TOOLS, \"web_search\"",
    "expect": "is refused when it names a site on a tool whose call has no address",
    "tests": [
      "test/dialogs-and-state.test.ts"
    ]
  },
  {
    "name": "LSP strict package entry through a link",
    "file": "scripts/strict-package.mjs",
    "find": "realpathSync(process.argv[1])",
    "replace": "resolve(process.argv[1])",
    "expect": "runs a script of this repository reached through a link",
    "tests": [
      "test/entry-points.test.ts"
    ]
  },
  {
    "name": "LSP strict package usage status",
    "file": "scripts/strict-package.mjs",
    "find": "process.exitCode=2;return;",
    "replace": "process.exitCode=0;return;",
    "expect": "runs a script of this repository reached through a link",
    "tests": [
      "test/entry-points.test.ts"
    ]
  },
  {
    "name": "BOUND6 a language failure needs a settled native cleanup",
    "file": "supervisor/language-service.ts",
    "find": "if(cleaned&&!signal.aborted&&!answered&&(",
    "replace": "if(!signal.aborted&&!answered&&(",
    "expect": "LSP host limit on an owner that does not settle stays a refusal and blocks reuse",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 a caller abort stays a refusal",
    "file": "supervisor/language-service.ts",
    "find": "cleaned&&!signal.aborted&&",
    "replace": "cleaned&&",
    "expect": "LSP caller abort during native cleanup stays a refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 the host limit marks a language failure",
    "file": "supervisor/language-service.ts",
    "find": "seen.timedOut=true;",
    "replace": "",
    "expect": "LSP host limit on a session that never answers is a language failure",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 a session that answered stays a refusal",
    "file": "supervisor/language-service.ts",
    "find": "&&!answered&&(seen.timedOut",
    "replace": "&&(seen.timedOut",
    "expect": "LSP native session that answered then exits with a refusal stays a refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 only a remote end is a language failure",
    "file": "supervisor/language-service.ts",
    "find": "channel.endedRemotely&&(seen.exit===0",
    "replace": "(seen.exit===0",
    "expect": "LSP malformed frame stays a refusal even when the controller then exits with a plain refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 only exit status 78 is a language failure",
    "file": "supervisor/language-service.ts",
    "find": "seen.exit===78&&nativeFailure",
    "replace": "nativeFailure",
    "expect": "LSP native session that ends with another status stays a refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 an admission code stays a refusal",
    "file": "supervisor/language-service.ts",
    "find": "nativeFailure(child,78).kind==='REFUSED'",
    "replace": "true",
    "expect": "LSP native session ended with an admission code stays a refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 owner time limit bounds",
    "file": "supervisor/language-service.ts",
    "find": "if(!Number.isSafeInteger(limit)||limit<1||limit>30000)throw lspFailure();",
    "replace": "",
    "expect": "LSP host service refuses an owner time limit outside its bounds",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 the packet carries the owner time limit",
    "file": "supervisor/language-service.ts",
    "find": "LimitMS:limit",
    "replace": "LimitMS:30000",
    "expect": "LSP native session the controller ends before any answer with a plain refusal is a language failure",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 the host timer uses the owner time limit",
    "file": "supervisor/language-service.ts",
    "find": "},limit);",
    "replace": "},30000);",
    "expect": "LSP host limit on a session that never answers is a language failure",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 a close of ours is no remote end",
    "file": "supervisor/lsp-client.ts",
    "find": "const ended=()=>{if(!this.#closed)this.#remote=true;this.close();};",
    "replace": "const ended=()=>{this.#remote=true;this.close();};",
    "expect": "LSP malformed frame stays a refusal even when the controller then exits with a plain refusal",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
  {
    "name": "BOUND6 a remote end is recorded",
    "file": "supervisor/lsp-client.ts",
    "find": "const ended=()=>{if(!this.#closed)this.#remote=true;this.close();};",
    "replace": "const ended=()=>{this.close();};",
    "expect": "LSP native session the controller ends before any answer with a plain refusal is a language failure",
    "tests": [
      "test/lsp-service.test.ts"
    ]
  },
{
  "name": "BOUND6 an owner that exits cleanly after a remote end is a language failure",
  "file": "supervisor/language-service.ts",
  "find": "(seen.exit===0||",
  "replace": "(false||",
  "expect": "LSP native session whose language server died before any answer, the owner exiting cleanly, is a language failure",
  "tests": [
    "test/lsp-service.test.ts"
  ]
},
{
  "name": "BOUND6 a session that answered is no language failure at the host limit",
  "file": "supervisor/language-service.ts",
  "find": "!answered&&(seen.timedOut||channel.endedRemotely&&",
  "replace": "(seen.timedOut||!answered&&channel.endedRemotely&&",
  "expect": "LSP native session that answered then outlives the host limit stays a refusal",
  "tests": [
    "test/lsp-service.test.ts"
  ]
},
{
  "name": "BOUND6B the host bounds a source path in bytes, as the owner does",
  "file": "supervisor/language-service.ts",
  "find": "Buffer.byteLength(source.path)>PATH_BYTES||",
  "replace": "source.path.length>PATH_BYTES||",
  "expect": "LSP bounds a source path in bytes, as the owner and the index do",
  "tests": [
    "test/lsp.test.ts"
  ]
}
];
