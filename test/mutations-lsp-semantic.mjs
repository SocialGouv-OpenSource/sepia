export const mutations = [
  {
    "name": "LSP3 UTF16 boundaries",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(offset>end||offset>0&&",
    "replace": "if(offset>end||false&&",
    "expect": "LSP text edits preserve UTF-16",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 overlap",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "ranges[i]!.start<ranges[i-1]!.end",
    "replace": "false",
    "expect": "LSP text edits preserve UTF-16",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 output size",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "Buffer.byteLength(result)>256<<10",
    "replace": "false",
    "expect": "LSP text edits preserve UTF-16",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 surrogate output",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "Buffer.from(e.newText).toString('utf8')!==e.newText",
    "replace": "false",
    "expect": "LSP text edits preserve UTF-16",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 mixed endings",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "lf.includes('\\r')||text.includes('\\r\\n')&&lf.includes('\\n')",
    "replace": "false",
    "expect": "LSP proposals preserve ordinary SDK",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 BOM addition",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "result.startsWith('\\uFEFF')",
    "replace": "false",
    "expect": "LSP proposals preserve ordinary SDK",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 newline convention",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "text.includes('\\r\\n')?'\\r\\n':'\\n'",
    "replace": "'\\n'",
    "expect": "LSP proposals preserve ordinary SDK",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 one shot apply",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#proposals.delete(id);clearTimeout(proposal.timer);",
    "replace": "clearTimeout(proposal.timer);",
    "expect": "LSP proposal preparation writes nothing",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 proposal expiry",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "120000);timer.unref();this.#proposals.set",
    "replace": "240000);timer.unref();this.#proposals.set",
    "expect": "LSP proposal refuses stale files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 uncertain write",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(attempted&&!uncertain.includes(attempted))uncertain.push(attempted);",
    "replace": "",
    "expect": "LSP application records uncertain writes",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 rename continuation isolation",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(action==='rename'){if(this.#rename)clearTimeout(this.#rename.timer);this.#rename=undefined;}",
    "replace": "if(this.#rename)clearTimeout(this.#rename.timer);this.#rename=undefined;",
    "expect": "LSP unrelated refused formatting",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 foreign URI",
    "file": "extensions/lsp/edit-data.ts",
    "find": "!path.startsWith('/project/')||!paths.has(path.slice(9))",
    "replace": "false",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 URI host",
    "file": "extensions/lsp/edit-data.ts",
    "find": "u.host||u.search||u.hash",
    "replace": "false",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit version",
    "file": "extensions/lsp/edit-data.ts",
    "find": "![null,1].includes(edit.textDocument.version)",
    "replace": "false",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit annotations",
    "file": "extensions/lsp/edit-data.ts",
    "find": "Object.keys(v).sort().join(',')==='newText,range'",
    "replace": "true",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 workspace annotations",
    "file": "extensions/lsp/edit-data.ts",
    "find": "Object.keys(v).length!==1",
    "replace": "false",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 codeaction commands",
    "file": "extensions/lsp/edit-data.ts",
    "find": "item.command!==undefined||",
    "replace": "false||",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 cache source change",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "sourceRevision(file,allowed)===version",
    "replace": "true",
    "expect": "semantic index batches roots",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 query source change",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "sourceRevision(path,allowed)!==stamp",
    "replace": "false",
    "expect": "semantic generation refuses partial",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 refresh preserves old generation",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "}catch(error){this.#refresh=undefined;throw error;}",
    "replace": "}catch(error){this.invalidate();throw error;}",
    "expect": "semantic refresh failure preserves",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 cache metadata reuse",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "old&&state.policy===this.#policy&&this.#current(old,allowed)",
    "replace": "false",
    "expect": "semantic no-op refresh does not reread",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 refresh yields cancellation",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "    await new Promise<void>(r=>setImmediate(r));this.#alive(signal);if(state.policy!==this.#policyVersion()||this.#refresh!==state)throw fail();",
    "replace": "    this.#alive(signal);if(state.policy!==this.#policyVersion()||this.#refresh!==state)throw fail();",
    "expect": "semantic no-op refresh yields",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 reverse definition roots",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "if(this.#indexed(file))roots.add(file);",
    "replace": "",
    "expect": "semantic references selected at an imported use",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 reverse links",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "    for(const [file,entry] of this.#records)for(const dependency of entry.dependencies){let users=this.#reverse.get(dependency);if(!users)this.#reverse.set(dependency,users=new Set());users.add(file);}",
    "replace": "    for(const [file,entry] of this.#records)for(const dependency of entry.dependencies){let users=this.#reverse.get(dependency);if(!users)this.#reverse.set(dependency,users=new Set());}",
    "expect": "reverse dependency candidates are confirmed",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 catalog page size",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "matches.length<200",
    "replace": "matches.length<201",
    "expect": "semantic index scales to twenty thousand",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 batch target membership",
    "file": "supervisor/language-service.ts",
    "find": "typeof p!=='string'||!paths.has(p)",
    "replace": "false",
    "expect": "batch symbol requests reject",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 batch target duplicates",
    "file": "supervisor/language-service.ts",
    "find": "new Set(v.query.targets).size!==v.query.targets.length",
    "replace": "false",
    "expect": "batch symbol requests reject",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 batch target empty",
    "file": "supervisor/language-service.ts",
    "find": "v.query.targets.length<1",
    "replace": "false",
    "expect": "batch symbol requests reject",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 invalid permission reads",
    "file": "extensions/permissions/index.ts",
    "find": " && !lockdown && decidePresented",
    "replace": " && decidePresented",
    "expect": "LSP read authority refuses invalid",
    "tests": [
      "test/lsp-permissions.test.ts"
    ]
  },
  {
    "name": "LSP3 invalid permission revision",
    "file": "extensions/permissions/index.ts",
    "find": "if(lockdown)throw new Error(\"SEPIA_LSP_REFUSED\");",
    "replace": "",
    "expect": "LSP read authority refuses invalid",
    "tests": [
      "test/lsp-permissions.test.ts"
    ]
  },
  {
    "name": "LSP3 missing import candidate",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "candidateRevision(file,allowed)===version",
    "replace": "true",
    "expect": "semantic new source reads",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 new source reuse",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "directories:new Map(item.snapshot.language==='go'?item.snapshot.directoryVersions:[])",
    "replace": "directories:new Map(item.snapshot.directoryVersions)",
    "expect": "semantic new source reads",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 rename identifier bound",
    "file": "supervisor/language-service.ts",
    "find": "v.query.newName.length>128",
    "replace": "false",
    "expect": "semantic host rename packets",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 rename identifier grammar",
    "file": "supervisor/language-service.ts",
    "find": "!/^[$_\\p{ID_Start}][$_\\u200c\\u200d\\p{ID_Continue}]*$/u.test(v.query.newName)",
    "replace": "false",
    "expect": "semantic host rename packets",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP3 empty action result",
    "file": "extensions/lsp/edit-data.ts",
    "find": "if(value===null)value=[];",
    "replace": "",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 nullable action response",
    "file": "supervisor/lsp-client.ts",
    "find": "if(action==='code_actions')return value===null||Array.isArray(value);",
    "replace": "if(action==='code_actions')return Array.isArray(value);",
    "expect": "LSP edits reject resource operations",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit count",
    "file": "extensions/lsp/edit-data.ts",
    "find": "value.length<=4096",
    "replace": "true",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit bytes",
    "file": "extensions/lsp/edit-data.ts",
    "find": "Buffer.byteLength(v.newText)<=256<<10",
    "replace": "true",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit file count",
    "file": "extensions/lsp/edit-data.ts",
    "find": "++count>256",
    "replace": "false",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 edit aggregate bytes",
    "file": "extensions/lsp/edit-data.ts",
    "find": "Buffer.byteLength(JSON.stringify(result))>256<<10",
    "replace": "false",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 action count",
    "file": "extensions/lsp/edit-data.ts",
    "find": "value.length>128",
    "replace": "false",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 action title size",
    "file": "extensions/lsp/edit-data.ts",
    "find": "item.title.length>512",
    "replace": "false",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 duplicate edit target",
    "file": "extensions/lsp/edit-data.ts",
    "find": "seen.has(path)",
    "replace": "false",
    "expect": "LSP edit data enforces",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 proposal bytes",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "bytes>2<<20",
    "replace": "false",
    "expect": "LSP proposal stores enforce",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 proposal handle count",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#proposals.size>=4",
    "replace": "false",
    "expect": "LSP proposal stores enforce",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 proposal store bytes",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "[...this.#proposals.values()].reduce((n,p)=>n+p.bytes,bytes)>4<<20",
    "replace": "false",
    "expect": "LSP proposal stores enforce",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 session write consent continues",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#alive(signal);this.#policy();if(result.isError)",
    "replace": "this.#alive(signal);if(proposal.policy!==this.#policy())throw fail();if(result.isError)",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 live read reload after edit",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#alive(signal);this.#policy();if(result.isError)",
    "replace": "this.#alive(signal);if(result.isError)",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 cancellation after edit",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#alive(signal);this.#policy();if(result.isError)",
    "replace": "this.#policy();if(result.isError)",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "LSP3 apply rule address classification",
    "file": "extensions/permissions/config.ts",
    "find": "\"stop_agent\", \"lsp_apply\"]);",
    "replace": "\"stop_agent\"]);",
    "expect": "is refused when it names a site on a tool whose call has no address",
    "tests": [
      "test/dialogs-and-state.test.ts"
    ]
  },
  {
    "name": "LSP6 canonical roots",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "state.files.sort();",
    "replace": "state.files.reverse();",
    "expect": "semantic restart reuses exact",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 canonical source order",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "sources:[...sources.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)",
    "replace": "sources:[...sources.values()]",
    "expect": "semantic native batch executes",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 discovery count bound",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "state.files.length>=LIMIT_FILES||",
    "replace": "false||",
    "expect": "semantic discovery bounds names",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 discovery byte bound",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "state.discoveryBytes>DISCOVERY_BYTES",
    "replace": "false",
    "expect": "semantic discovery bounds names",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 duplicate discovery",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "if(state.files.some((file,i)=>i>0&&file===state.files[i-1]))throw fail();",
    "replace": "",
    "expect": "semantic discovery bounds names",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 discovery directory freshness",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "await this.#validate(new Map(),state.directories,allowed,signal,new Map());",
    "replace": "",
    "expect": "semantic discovery revalidates",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "LSP6 discovery before native",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "if(!state.scanComplete)return progress();",
    "replace": "if(false)return progress();",
    "expect": "semantic discovery finishes",
    "tests": [
      "test/lsp-monorepo.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview keeps the handle",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "const kept=this.#proposals.get(id);",
    "replace": "const kept=this.#proposals.get(id);if(kept)this.#proposals.delete(id);",
    "expect": "LSP preview neither consumes nor extends",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview keeps the expiry",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "const kept=this.#proposals.get(id);",
    "replace": "const kept=this.#proposals.get(id);if(kept){clearTimeout(kept.timer);kept.timer=setTimeout(()=>this.#proposals.delete(id),120000);}",
    "expect": "LSP preview neither consumes nor extends",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview refuses a busy store",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(this.#busy)throw fail();const kept=",
    "replace": "const kept=",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview stored policy",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "kept.policy!==policy",
    "replace": "false",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview live policy",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(this.#policy()!==policy)throw fail();",
    "replace": "",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview cancellation",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "this.#alive(signal);if(this.#policy()!==policy)",
    "replace": "if(this.#policy()!==policy)",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 unauthorized state",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(!this.#source.admitted(allowed)(absolute))return 'unauthorized';",
    "replace": "",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 missing state",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(!entryAt(absolute))return 'missing';",
    "replace": "",
    "expect": "LSP preview reports unauthorized and missing files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 fresh means the stored preimage",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "current.revision===c.revision&&current.text===c.before",
    "replace": "true",
    "expect": "LSP preview marks only a concurrently edited file stale",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview diffs fresh files only",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(state!=='fresh')return file;",
    "replace": "",
    "expect": "LSP preview marks only a concurrently edited file stale",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply refuses before any write",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(reasons.size)throw fail();",
    "replace": "",
    "expect": "LSP preview marks only a concurrently edited file stale",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply denied reason before writing",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "reasons.set(c.path,state==='unauthorized'?'denied':'stale')",
    "replace": "reasons.set(c.path,'stale')",
    "expect": "LSP application names a reason",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply edit-error reason on a thrown edit",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "catch(error){failure='edit-error';throw error;}",
    "replace": "catch(error){failure='stale';throw error;}",
    "expect": "LSP application names a reason",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply edit-error reason on an edit error result",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(result.isError)failure='edit-error';",
    "replace": "",
    "expect": "LSP multi-file application preserves completed files",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply stale reason after another writer",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "failure??='stale';",
    "replace": "failure??='edit-error';",
    "expect": "LSP application names a reason",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply interrupted reason",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(this.#closed||signal?.aborted)return 'interrupted';",
    "replace": "",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply denied reason on a policy failure",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "try{this.#policy();}catch{return 'denied';}",
    "replace": "",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 apply denied reason on a revoked read",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "return this.#state(c,allowed)==='unauthorized'?'denied':'stale';",
    "replace": "return 'stale';",
    "expect": "LSP application accepts live write grants",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff budget",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "export const DIFF_BYTES=64<<10;",
    "replace": "export const DIFF_BYTES=64<<20;",
    "expect": "LSP preview diffs stay within their budget",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff omitted lines counted",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "if(budget.truncated){budget.omittedLines++;return;}",
    "replace": "if(budget.truncated)return;",
    "expect": "LSP preview diffs stay within their budget",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff omitted files counted",
    "file": "extensions/lsp/edit-proposals.ts",
    "find": "if(shown.lines&&!shown.shown)omittedFiles++;",
    "replace": "",
    "expect": "LSP preview diffs stay within their budget",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff cut line counted",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "if(kept.length>prefix.length){shown.push(kept);budget.left-=used+1;budget.cutLines++;}else budget.omittedLines++;",
    "replace": "budget.omittedLines++;",
    "expect": "LSP preview diffs stay within their budget",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff spells out control characters",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "const line=prefix+printable(piece)",
    "replace": "const line=prefix+(piece)",
    "expect": "LSP preview diffs show hunks",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff separate hunks",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "<=2*CONTEXT_LINES",
    "replace": "<=Infinity",
    "expect": "LSP preview diffs show hunks",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff unchanged line ends",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "const whole=atLineStart(b,end)&&atLineStart(a,aEnd);",
    "replace": "const whole=false;",
    "expect": "LSP preview diffs show hunks",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 diff CRLF lines",
    "file": "extensions/lsp/edit-diff.ts",
    "find": "if(s.crlf&&line.endsWith('\\r'))",
    "replace": "if(false)",
    "expect": "LSP preview diffs show hunks",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 preview registered",
    "file": "extensions/lsp/index.ts",
    "find": "'code_actions','preview','index'",
    "replace": "'code_actions','index'",
    "expect": "LSP preview is an action of the lsp tool",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
  {
    "name": "EDIT1 proposal handle bound",
    "file": "extensions/lsp/index.ts",
    "find": "proposal:Type.Optional(Type.String({maxLength:64}))",
    "replace": "proposal:Type.Optional(Type.String())",
    "expect": "LSP preview is an action of the lsp tool",
    "tests": [
      "test/lsp-edits.test.ts"
    ]
  },
{
  "name": "OMIT a projection omission is saved, not fatal",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "     if(error instanceof ProjectionOmitted){",
  "replace": "     if(false){",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT an omission is never reused as an indexed root",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(old&&!old.omitted&&old.versions.size",
  "replace": "if(old&&old.versions.size",
  "expect": "semantic catalog never reuses an omission as an indexed root",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT discovery declares an unlistable folder",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "seen(path,stamp);state.folders.set(path,'unreadable');",
  "replace": "seen(path,stamp);",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a path below an unlistable folder is not indexed",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "for(const [folder,reason] of this.#folders){const inside=",
  "replace": "for(const [folder,reason] of new Map<string,OmissionReason>()){const inside=",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT references on an omitted root say so",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "  if(skipped){if(skipped.generation!==generation)throw fail();return",
  "replace": "  if(false){if(skipped.generation!==generation)throw fail();return",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT call graph on an omitted root says so",
  "file": "extensions/lsp/call-graph.ts",
  "find": "  if(skipped)return {items:[],next:null,candidates:0,...skipped,",
  "replace": "  if(false)return {items:[],next:null,candidates:0,...skipped,",
  "expect": "call graph says an omitted root is not indexed",
  "tests": [
    "test/lsp-callgraph.test.ts"
  ]
},
{
  "name": "OMIT the omission count is whole",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "let omitted=folders.size;for(const entry",
  "replace": "let omitted=0;for(const entry",
  "expect": "semantic catalog lists the first omissions by path and counts them all",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT omissions are listed by path",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "return all.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0).slice(0,LISTED_OMISSIONS);",
  "replace": "return all.slice(0,LISTED_OMISSIONS);",
  "expect": "semantic catalog leaves out an unlistable folder and a root that imports through one",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT omissions are listed at most 64",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "return all.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0).slice(0,LISTED_OMISSIONS);",
  "replace": "return all.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);",
  "expect": "semantic catalog lists the first omissions by path and counts them all",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT the completion carries the omission list",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "...(complete?{omissions:this.#listed(state.records,state.folders)}:{})",
  "replace": "...{}",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT a partial answer says so in its coverage",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "#coverage(omitted:number,text:string){return omitted?`partial catalog",
  "replace": "#coverage(omitted:number,text:string){return false?`partial catalog",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT symbol answers carry the omission count",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "total:this.#symbols.length,generation,...this.#partial()};",
  "replace": "total:this.#symbols.length,generation};",
  "expect": "semantic catalog leaves out a root past its projection bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a transient omission is never reused",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "#current(entry:Entry,allowed:Policy){if(entry.transient)return false;try{",
  "replace": "#current(entry:Entry,allowed:Policy){try{",
  "expect": "semantic catalog leaves out a source held under a write lease",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a transient omission is recorded so",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": ",omitted:error.reason,...(error.transient?{transient:true}:{})});",
  "replace": ",omitted:error.reason});",
  "expect": "semantic catalog leaves out a source held under a write lease",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 too many native symbols leave the root out",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(result.length>2048)throw symbolBound;",
  "replace": "if(result.length>2048)throw fail();",
  "expect": "semantic catalog leaves out a root whose native symbols pass their bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 too deep native symbols leave the root out",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(depth>32)throw symbolBound;",
  "replace": "if(depth>32)throw fail();",
  "expect": "semantic catalog leaves out a root whose native symbols pass their bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a symbol bound is saved as an omission",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(error!==symbolBound)throw error;",
  "replace": "throw error;",
  "expect": "semantic catalog leaves out a root whose native symbols pass their bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT2 a malformed native answer stays fatal",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(typeof v?.name!=='string'||v.name.length>512||!Number.isInteger(v.kind))throw fail();",
  "replace": "if(typeof v?.name!=='string'||v.name.length>512||!Number.isInteger(v.kind))continue;",
  "expect": "semantic catalog leaves out a root whose native symbols pass their bounds",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT5 dependents of an omitted root are refused",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(!this.#indexed(file))throw fail();const found=new Set<string>(),pending=[file];",
  "replace": "const found=new Set<string>(),pending=[file];",
  "expect": "LSP an omitted root is no member of the graph: no rename, no dependents, no reverse candidates",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "OMIT5 a rename of an omitted root dispatches nothing",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(!this.#indexed(path))throw fail();const generation=this.#generation;",
  "replace": "const generation=this.#generation;",
  "expect": "LSP an omitted root is no member of the graph: no rename, no dependents, no reverse candidates",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "OMIT5 an omitted root adds no reverse candidates",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(this.#indexed(file))roots.add(file);",
  "replace": "if(this.#records.has(file))roots.add(file);",
  "expect": "LSP an omitted root is no member of the graph: no rename, no dependents, no reverse candidates",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "OMIT5 a rename on a partial catalog is said partial",
  "file": "extensions/lsp/edit-proposals.ts",
  "find": "   if(declared.partial)return {complete:true,partial:true,",
  "replace": "   if(false)return {complete:true,partial:true,",
  "expect": "LSP rename on a catalog that left an importer out says the proposal is partial",
  "tests": [
    "test/lsp-edits.test.ts"
  ]
},
{
  "name": "OMIT5 notIndexed judges admission after its verification",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "  if(!representablePath(file))throw fail();\n  await this.#verify(allowed,signal);if(expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();\n  if(!this.#source.admitted(allowed)(resolve(this.#source.root,file)))throw fail();\n",
  "replace": "  if(!representablePath(file)||!this.#source.admitted(allowed)(resolve(this.#source.root,file)))throw fail();\n  await this.#verify(allowed,signal);if(expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();\n",
  "expect": "semantic notIndexed judges admission after its verification, and refuses a path that is no member",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT5 notIndexed refuses a path that is no member",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "  if(!this.#indexed(file))throw fail();\n  return undefined;",
  "replace": "  return undefined;",
  "expect": "semantic notIndexed judges admission after its verification, and refuses a path that is no member",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
}
];
