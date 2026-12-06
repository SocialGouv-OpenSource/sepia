export const mutations = [
  {
    "name": "S1 session models account pin",
    "file": "supervisor/stored-model-auth.ts",
    "find": "current === this.#expected || current === this.#candidate",
    "replace": "true",
    "expect": "stored auth binds one account",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models permanent revocation",
    "file": "supervisor/stored-model-auth.ts",
    "find": "if (this.#revoked) return false;",
    "replace": "",
    "expect": "stored auth binds one account",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models no linked credential",
    "file": "supervisor/stored-model-auth.ts",
    "find": "{ follow: false }",
    "replace": "{ follow: true }",
    "expect": "stored auth keeps keys literal",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models credential size",
    "file": "supervisor/stored-model-auth.ts",
    "find": "Buffer.byteLength(JSON.stringify(entry))>65536",
    "replace": "false",
    "expect": "stored auth rejects invalid credentials",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models no credential environment",
    "file": "supervisor/stored-model-auth.ts",
    "find": "entry.env!==undefined",
    "replace": "false",
    "expect": "stored auth rejects invalid credentials",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models OAuth access bound",
    "file": "supervisor/stored-model-auth.ts",
    "find": "entry.access.length <= 16384",
    "replace": "true",
    "expect": "stored auth rejects invalid credentials",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models OAuth expiry",
    "file": "supervisor/stored-model-auth.ts",
    "find": "Number.isFinite(entry.expires)",
    "replace": "true",
    "expect": "stored auth rejects invalid credentials",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models refresh pins account after await",
    "file": "supervisor/stored-model-auth.ts",
    "find": "if(!this.live())return refused();\n       if (next",
    "replace": "if (next",
    "expect": "OAuth refuses replacement during refresh",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models rotation write bound",
    "file": "supervisor/stored-model-auth.ts",
    "find": "if (next && Buffer.byteLength(JSON.stringify(next)) > 65536) return refused();",
    "replace": "",
    "expect": "stored auth rejects invalid credentials",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models drain cancelled rotation",
    "file": "supervisor/stored-model-auth.ts",
    "find": "while (this.#writes.size) await Promise.allSettled([...this.#writes]);",
    "replace": "",
    "expect": "cancelled OAuth waits",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models accept own rotation",
    "file": "supervisor/stored-model-auth.ts",
    "find": "this.#expected = digest(result);",
    "replace": "/* keep stale account fingerprint */",
    "expect": "stored OAuth refresh persists",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models primary cannot use grant",
    "file": "supervisor/session-models.ts",
    "find": "options.primary.grant !== undefined",
    "replace": "false",
    "expect": "session policy rejects a grant as primary",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models classifier reference",
    "file": "supervisor/session-models.ts",
    "find": "reference(classifier.model)!==(options.classifierRef??options.primary.profile?.classifier??defaultClassifierOf(options.primary.model.provider))",
    "replace": "false",
    "expect": "session policy rejects a grant as primary",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models delegate has lease",
    "file": "supervisor/session-models.ts",
    "find": " if (choices.some((c, i) => !(c.auth instanceof StoredModelAuth) || i >= privileged && (!c.grant || c.grant.project !== project || c.grant.session !== session))) return refused();\n let revoked = false;\n const active = new Set<AbortController>();\n const adapters = new Map<string, ModelAdapter>();\n for (const [index, choice] of choices.entries()) {\n  const name = reference(choice.model);\n  const eligible = (authority = choice.grant?.target): boolean => {\n   try {\n    if (revoked || !choice.auth.live() || choice.live&&!choice.live()) return false;\n    if (index < privileged) return true;\n    return authority !== undefined && leaseAllowed(agent, choice.grant!, authority, readProfiles(agent).profiles);\n   } catch { return false; }\n  };\n  if (!eligible()) return refused();",
    "replace": " if (choices.some((c, i) => !(c.auth instanceof StoredModelAuth) || i >= privileged && (c.grant && (c.grant.project !== project || c.grant.session !== session)))) return refused();\n let revoked = false;\n const active = new Set<AbortController>();\n const adapters = new Map<string, ModelAdapter>();\n for (const [index, choice] of choices.entries()) {\n  const name = reference(choice.model);\n  const eligible = (authority = choice.grant?.target): boolean => {\n   try {\n    if (revoked || !choice.auth.live() || choice.live&&!choice.live()) return false;\n    if (index < privileged || !choice.grant) return true;\n    return authority !== undefined && leaseAllowed(agent, choice.grant!, authority, readProfiles(agent).profiles);\n   } catch { return false; }\n  };\n  if (!eligible()) return refused();",
    "expect": "session policy rejects a grant as primary",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models delegate project",
    "file": "supervisor/session-models.ts",
    "find": "c.grant.project !== project",
    "replace": "false",
    "expect": "session policy rejects a grant as primary",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models delegate session",
    "file": "supervisor/session-models.ts",
    "find": "c.grant.session !== session",
    "replace": "false",
    "expect": "session grants cannot cross sessions",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models grant generation",
    "file": "supervisor/session-models.ts",
    "find": "return authority !== undefined && leaseAllowed(agent, choice.grant!, authority, readProfiles(agent).profiles);",
    "replace": "return true;",
    "expect": "session grants cannot cross sessions",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models request identity",
    "file": "supervisor/session-models.ts",
    "find": "request.model !== name",
    "replace": "false",
    "expect": "session model catalog contains no private",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models request cancellation",
    "file": "supervisor/session-models.ts",
    "find": "incoming.aborted || request.model",
    "replace": "false || request.model",
    "expect": "session policy binds live metadata",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models live definitions",
    "file": "supervisor/session-models.ts",
    "find": "choice.live&&!choice.live()",
    "replace": "false",
    "expect": "session policy binds live metadata",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models resolved authority recheck",
    "file": "supervisor/session-models.ts",
    "find": "!eligible(actual)",
    "replace": "false",
    "expect": "session policy binds live metadata",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models active revocation poll",
    "file": "supervisor/session-models.ts",
    "find": "if (!eligible(target)) cancel.abort();",
    "replace": "/* no revocation polling */",
    "expect": "session policy aborts active provider work after grant",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models capture adapter",
    "file": "supervisor/session-models.ts",
    "find": "const adapter = buildAdapter(authority);",
    "replace": "const adapter = (options.adapter??buildAdapter)(authority);",
    "expect": "session model catalog contains no private",
    "tests": [
      "test/session-models.test.ts"
    ]
  },
  {
    "name": "S1 session models no command headers",
    "file": "supervisor/session-catalog.ts",
    "find": "value.startsWith(\"!\")",
    "replace": "false",
    "expect": "host catalog rejects executable",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models no variable headers",
    "file": "supervisor/session-catalog.ts",
    "find": "else return refused();",
    "replace": "else result+=\"$\";",
    "expect": "host catalog rejects executable",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models stored credentials only",
    "file": "supervisor/session-catalog.ts",
    "find": "definition.apiKey!==undefined",
    "replace": "false",
    "expect": "host catalog rejects executable",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models no custom OAuth",
    "file": "supervisor/session-catalog.ts",
    "find": "definition.oauth!==undefined",
    "replace": "false",
    "expect": "host catalog rejects executable",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models OAuth endpoint pin",
    "file": "supervisor/session-catalog.ts",
    "find": "if(definition||!builtin||model.api!==builtin.api||model.baseUrl!==builtin.baseUrl||fingerprint(model.headers)!==fingerprint(builtin.headers))return refused();",
    "replace": "/* permit OAuth retargeting */",
    "expect": "host catalog rejects executable",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models definition revocation",
    "file": "supervisor/session-catalog.ts",
    "find": "fingerprint(current.content.providers?.[provider])===stamp",
    "replace": "true",
    "expect": "host catalog admits stored custom models",
    "tests": [
      "test/session-catalog.test.ts"
    ]
  },
  {
    "name": "S1 session models resume preserves binding",
    "file": "supervisor/session-model-store.ts",
    "find": "if(existing)return structuredClone(existing);",
    "replace": "if(false)return structuredClone(existing!);",
    "expect": "host session identities serialize binding",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models read record bound",
    "file": "supervisor/session-model-store.ts",
    "find": "value.records.length>recordsLimit",
    "replace": "false",
    "expect": "host binding store refuses malformed",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models write record bound",
    "file": "supervisor/session-model-store.ts",
    "find": "if(records.length>=recordsLimit)return refused();",
    "replace": "",
    "expect": "host binding store refuses malformed",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models store byte bound",
    "file": "supervisor/session-model-store.ts",
    "find": "readRegularBytes(this.#file,bytesLimit,",
    "replace": "readRegularBytes(this.#file,bytesLimit*2,",
    "expect": "host binding store refuses malformed",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models binding schema",
    "file": "supervisor/session-model-store.ts",
    "find": "value.version!==1",
    "replace": "false",
    "expect": "host binding store refuses malformed",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models binding link",
    "file": "supervisor/session-model-store.ts",
    "find": "{follow:false}",
    "replace": "{follow:true}",
    "expect": "host binding store refuses malformed",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models private binding permissions",
    "file": "supervisor/session-model-store.ts",
    "find": "mode:0o600,flush:true",
    "replace": "mode:0o644,flush:true",
    "expect": "host session identities serialize binding",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 session models default profile snapshot",
    "file": "supervisor/product-models.ts",
    "find": "captured??new Profiles(this.#agent).selection(null)",
    "replace": "captured??{profile:null,overrides:{}}",
    "expect": "product sessions bind the host profile",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models public profile projection",
    "file": "supervisor/product-models.ts",
    "find": "profiles:JSON.stringify({version:1,default:record.selection.profile?.id??null,profiles})",
    "replace": "profiles:JSON.stringify({version:1,default:null,profiles:[]})",
    "expect": "product sessions bind the host profile",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models reactivation account fingerprint",
    "file": "supervisor/product-models.ts",
    "find": "grant.authority!==authorityFingerprint(selected.model.provider,selected.model.baseUrl,{ok:true,...auth},selected.model.headers)",
    "replace": "false",
    "expect": "product sessions bind the host profile",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models await policy preparation",
    "file": "supervisor/session-controller.ts",
    "find": "await owned.prepare?.({session:capturedSession[3]!,selection:capturedSelection});",
    "replace": "void owned.prepare?.({session:capturedSession[3]!,selection:capturedSelection});",
    "expect": "async controller binds the captured session",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 session models capture selection",
    "file": "supervisor/session-controller.ts",
    "find": "selection===undefined?undefined:structuredClone(selection);",
    "replace": "selection;",
    "expect": "async controller binds the captured session",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 session models no synchronous policy bypass",
    "file": "supervisor/session-controller.ts",
    "find": "if(this.#projects.get(project)?.prepare)return refused();",
    "replace": "",
    "expect": "async controller binds the captured session",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 session models project profile field",
    "file": "supervisor/session-controller.ts",
    "find": "Profiles:generated.profiles??\"\"",
    "replace": "Profiles:\"\"",
    "expect": "async controller binds the captured session",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 session models grants session path",
    "file": "supervisor/session-controller.ts",
    "find": "owned.paths.arguments([\"--session-dir\",owned.paths.sessions,\"--session\",file]);\n  return owned.grants",
    "replace": "return owned.grants",
    "expect": "async controller binds the captured session",
    "tests": [
      "test/session-controller.test.ts"
    ]
  },
  {
    "name": "S1 session models readonly profile mount",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "mounted = append(mounted, \"--ro-bind-data\", descriptor, \"/agent/sepia/profiles.json\")",
    "replace": "mounted = append(mounted, \"--bind-data\", descriptor, \"/agent/sepia/profiles.json\")",
    "expect": "TestProfileMountIsReadonlyAndUsesItsOwnDescriptor",
    "runner": "go"
  },
  {
    "name": "S1 session models profile descriptor follows optional broker",
    "file": "carrier/product/session_linux_amd64.go",
    "find": "descriptor := strconv.Itoa(3 + len(files))",
    "replace": "descriptor := strconv.Itoa(8)",
    "expect": "TestProfileMountIsReadonlyAndUsesItsOwnDescriptor",
    "runner": "go"
  },
  {
    "name": "S1 session models profile packet bound",
    "file": "carrier/product/control_linux_amd64.go",
    "find": "len(request.Profiles) > 512<<10",
    "replace": "false",
    "expect": "TestControllerPacketIsBoundedAndClosed",
    "runner": "go"
  },
  {
    "name": "S1 session models GUI rejects forged grants",
    "file": "gui/server.ts",
    "find": "if(options.controller&&record.type===\"extension_ui_request\"&&record.method===\"setStatus\"&&record.statusKey===GRANTS_STATUS)return;",
    "replace": "",
    "expect": "strict GUI resolves profile selection on the host and never accepts worker grant status",
    "tests": [
      "test/gui-strict-models.test.ts"
    ]
  },
  {
    "name": "S1 session models decode stored literal key",
    "file": "supervisor/stored-model-auth.ts",
    "find": "apiKey: literalKey(credential.key!)",
    "replace": "apiKey: credential.key",
    "expect": "stored auth decodes GUI literal escaping",
    "tests": [
      "test/stored-model-auth.test.ts"
    ]
  },
  {
    "name": "S1 session models case insensitive resolved headers",
    "file": "supervisor/session-models.ts",
    "find": "old.toLowerCase()===name.toLowerCase()",
    "replace": "old===name",
    "expect": "strict session authority matches the pinned SDK",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models custom headers remain resolved auth",
    "file": "supervisor/session-catalog.ts",
    "find": "headers:undefined,reasoning:",
    "replace": "headers:configuredHeaders,reasoning:",
    "expect": "strict session authority matches the pinned SDK",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models resolve configured headers before broker grant",
    "file": "supervisor/session-models.ts",
    "find": ")),choice.configuredHeaders);",
    "replace": ")));",
    "expect": "strict session authority matches the pinned SDK",
    "tests": [
      "test/product-models.test.ts"
    ]
  },
  {
    "name": "S1 session models resolve configured headers before reactivation",
    "file": "supervisor/product-models.ts",
    "find": ")),selected.configuredHeaders);",
    "replace": ")));",
    "expect": "strict session authority matches the pinned SDK",
    "tests": [
      "test/product-models.test.ts"
    ]
  }
];
