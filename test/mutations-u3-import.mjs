/** U3-2 import guards and the tests that observe their removal. */
export const mutations = [
  {
    "name": "u3-import scan accepts arbitrary fields",
    "file": "gui/provider-import.ts",
    "find": "if(Object.keys(data).length!==0)throw new GuiError(400,\"provider.invalid\");",
    "replace": "",
    "expect": "rejects extra fields, replaced scans and conflicts, without accumulating credential handles",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import snapshot does not expire by time",
    "file": "gui/provider-import.ts",
    "find": "||Date.now()>=this.expires",
    "replace": "",
    "expect": "bounds redaction work and optional profile listings, and expires previews by time",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import an overlapping scan reinstates old handles",
    "file": "gui/provider-import.ts",
    "find": "if(generation!==this.generation)throw new GuiError(409,\"import.expired\");",
    "replace": "",
    "expect": "does not reinstate an earlier overlapping scan",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import metadata echoes credential fragments",
    "file": "gui/provider-import.ts",
    "find": "const safe=redactor(secrets);",
    "replace": "const safe=(value:string)=>value;",
    "expect": "redacts credential fragments echoed in metadata and reports oversized or unsupported input",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import Claude credentials become a scan candidate",
    "file": "gui/provider-import.ts",
    "find": "add(\"claude\",join(claude,\"settings.json\"),\"claude\");",
    "replace": "add(\"claude\",join(claude,\".credentials.json\"),\"claude\");",
    "expect": "previews without writes or secrets, saves the selected snapshot literally, and expires its handle",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import secret redaction has no bound",
    "file": "gui/provider-import.ts",
    "find": "if(secretChars>IMPORT_SECRET_CHARS)",
    "replace": "if(false)",
    "expect": "bounds redaction work and optional profile listings, and expires previews by time",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import failed save leaks internal credential handles",
    "file": "gui/provider-import.ts",
    "find": "if(generated!==undefined)this.providers.credentials.forget(generated);",
    "replace": "",
    "expect": "rejects extra fields, replaced scans and conflicts, without accumulating credential handles",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import custom provider needs no model",
    "file": "gui/provider-import.ts",
    "find": "if(definition!==undefined&&definition.models.length===0)",
    "replace": "if(false)",
    "expect": "requires a separate credential handoff and a model when the source has neither",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import headers are stored as executable values",
    "file": "extensions/shared/provider-store.ts",
    "find": "[name,literalKey(value)]",
    "replace": "[name,value]",
    "expect": "escapes literal values, preserves omitted headers under the revision lock and validates their bounds",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import ordinary edit loses private headers",
    "file": "extensions/shared/provider-store.ts",
    "find": "if (definition?.headers === undefined && previous?.headers !== undefined) value.headers = previous.headers;",
    "replace": "",
    "expect": "escapes literal values, preserves omitted headers under the revision lock and validates their bounds",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import ordinary edit loses auth header mode",
    "file": "extensions/shared/provider-store.ts",
    "find": "if (definition?.authHeader === undefined && previous?.authHeader !== undefined) value.authHeader = previous.authHeader;",
    "replace": "",
    "expect": "escapes literal values, preserves omitted headers under the revision lock and validates their bounds",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import invalid header values are stored",
    "file": "extensions/shared/provider-store.ts",
    "find": "if (headers !== undefined && (",
    "replace": "if (false && (",
    "expect": "escapes literal values, preserves omitted headers under the revision lock and validates their bounds",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import SQLite is opened for writing",
    "file": "gui/import-database-worker.ts",
    "find": "{readOnly:true,timeout:100}",
    "replace": "{readOnly:false,timeout:100}",
    "expect": "keeps database opening read-only and never enables extension loading or migration",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import future SQLite columns are accepted",
    "file": "gui/import-database-worker.ts",
    "find": " || columns.length!==9",
    "replace": "",
    "expect": "reads committed WAL rows in a read-only transaction and rejects unknown migrations",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import unknown SQLite migrations are accepted",
    "file": "gui/import-database-worker.ts",
    "find": "if (names.length!==OPEN_CODE_MIGRATIONS.length || new Set(names).size!==names.length || names.some(name=>!(OPEN_CODE_MIGRATIONS as readonly string[]).includes(name))) return {state:\"unsupported\"};",
    "replace": "",
    "expect": "reads committed WAL rows in a read-only transaction and rejects unknown migrations",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import missing WAL sidecars are created",
    "file": "gui/import-database-worker.ts",
    "find": "if (header.bytes[18] === 2)",
    "replace": "if (false)",
    "expect": "reads committed WAL rows in a read-only transaction and rejects unknown migrations",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import OpenCode v2 provider shape is lost",
    "file": "gui/import-formats.ts",
    "find": "obj(config.provider??config.providers)",
    "replace": "obj(config.provider)",
    "expect": "maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import ZCode encryption is said missing",
    "file": "gui/import-formats.ts",
    "find": "? \"encrypted\" : \"keyNeeded\"",
    "replace": "? \"keyNeeded\" : \"keyNeeded\"",
    "expect": "maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import interpolation is imported as literal credentials",
    "file": "gui/import-formats.ts",
    "find": "ref(options.apiKey) || ",
    "replace": "",
    "expect": "maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import unknown ZCode schemas are accepted",
    "file": "gui/import-formats.ts",
    "find": "data.schemaVersion !== 1 || ",
    "replace": "",
    "expect": "maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import models private configuration is readable",
    "file": "extensions/permissions/index.ts",
    "find": "\t\t\t`read(${agentDir}/models.json)`,\n\t\t\t\"read(/**/agent/models.json)\",\n",
    "replace": "",
    "expect": "protects Sepia's private headers and device identity in bypass",
    "tests": [
      "test/shipped-defaults.test.ts"
    ]
  },
  {
    "name": "u3-import a typed key remains in the field",
    "file": "gui/page/provider-import.js",
    "find": "let key=credential.value;credential.value=\"\";",
    "replace": "let key=credential.value;",
    "expect": "imports only after a click and confirmation, keeps keys out of the preview and clears a typed key before handoff",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import plain HTTP confirmation is assumed",
    "file": "gui/page/provider-import.js",
    "find": "let confirmed=false,questionShown=false,question,confirm;",
    "replace": "let confirmed=true,questionShown=false,question,confirm;",
    "expect": "imports only after a click and confirmation, keeps keys out of the preview and clears a typed key before handoff",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import separate OpenCode credentials are not paired",
    "file": "gui/provider-import.ts",
    "find": "entry.tool===\"opencode\"&&target.id===candidate.id",
    "replace": "false&&target.id===candidate.id",
    "expect": "pairs OpenCode custom settings with separately stored keys without choosing an account silently",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import unknown SQLite column types are accepted",
    "file": "gui/import-database-worker.ts",
    "find": "if(schema.some(([name,type])=>{const field=fields.find(field=>field.name===name);return field?.type!==type||field.pk!==(name===\"id\"?1:0)||field.notnull!==([\"label\",\"value\",\"time_created\",\"time_updated\"].includes(name)?1:0);}))return {state:\"unsupported\"};",
    "replace": "",
    "expect": "reads committed WAL rows in a read-only transaction and rejects unknown migrations",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import unsupported Kimi Vertex routing is accepted",
    "file": "gui/import-formats.ts",
    "find": "if(convention===undefined||p.type===\"google-genai\"&&(env.VERTEXAI_API_KEY!==undefined||env.GOOGLE_VERTEX_BASE_URL!==undefined))return unsupported(id);",
    "replace": "",
    "expect": "maps the pinned source shapes and leaves helpers, interpolation, OAuth and encryption explicit",
    "tests": [
      "test/provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import-review key-only preview hides a custom destination",
    "file": "gui/provider-import.ts",
    "find": "if(held.candidate.definition===undefined&&custom.has(held.candidate.id)){entry.state=\"unsupported\";held.candidate.state=\"unsupported\";}",
    "replace": "",
    "expect": "refuses credential-only imports whose id already has a custom destination across source families",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review key-only destination changes during lock wait",
    "file": "extensions/shared/provider-store.ts",
    "find": "if(imported!==undefined&&definition===undefined&&replaced)throw new Refused(\"conflict\");",
    "replace": "",
    "expect": "checks a credential-only import's actual definition under the models lock",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review an edited destination inherits private transport",
    "file": "extensions/shared/provider-store.ts",
    "find": "if(imported===undefined&&previous?.baseUrl===definition?.baseUrl&&previous?.api===definition?.api){",
    "replace": "if(imported===undefined){",
    "expect": "does not inherit hidden transport when an ordinary edit changes the destination or API",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review writer replacement omits authoritative defaults",
    "file": "extensions/shared/provider-store.ts",
    "find": "if(imported!==undefined){value.headers??={};value.authHeader??=false;}",
    "replace": "",
    "expect": "keeps authoritative replacement safe at the writer boundary even when the import omits transport fields",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review auth consent is ignored under lock",
    "file": "extensions/shared/provider-store.ts",
    "find": "if(credentialRevision(authData(authBefore),id)!==imported.credential)throw new Refused(\"conflict\");",
    "replace": "",
    "expect": "binds import replacement consent to exact per-provider credentials under the auth lock",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review auth consent never reaches writer",
    "file": "gui/provider-import.ts",
    "find": "definition,{credential:this.credentialSnapshot.get(candidate.id)??\"missing\"}",
    "replace": "definition",
    "expect": "keeps unrelated candidates importable from one scan but requires a new review for the same credential",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  },
  {
    "name": "u3-import-review close retains typed key",
    "file": "gui/page/provider-import.js",
    "find": "if(credential)credential.value=\"\";handle=undefined;",
    "replace": "handle=undefined;",
    "expect": "clears typed import keys and confirmation consent on close while keeping nonsecret model input",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import-review close retains credential handle",
    "file": "gui/page/provider-import.js",
    "find": "handle=undefined;confirmed=false;clearQuestion();",
    "replace": "confirmed=false;clearQuestion();",
    "expect": "clears typed import keys and confirmation consent on close while keeping nonsecret model input",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import-review late handoff saves after close",
    "file": "gui/page/provider-import.js",
    "find": "if(!active())return;handle=held.handle;",
    "replace": "handle=held.handle;",
    "expect": "suppresses a late credential response after close and permits a fresh import attempt",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import-review late save revives hidden confirmation",
    "file": "gui/page/provider-import.js",
    "find": "if(!active())return;\n\t\t\t\t\tif(error.status===428",
    "replace": "if(error.status===428",
    "expect": "does not revive a late save confirmation or refresh hidden import controls",
    "tests": [
      "test/gui-provider-import.test.ts"
    ]
  },
  {
    "name": "u3-import-review auth conflict temporarily publishes definition",
    "file": "extensions/shared/provider-store.ts",
    "find": "\t\t\tif(imported!==undefined){\n\t\t\t\timportAuthLock=await locked(authFileOf(agentDir));\n\t\t\t\tconst authBefore=bytesOf(importAuthLock.target,LARGEST_AUTH_FILE,\"authUnreadable\");\n\t\t\t\tif(credentialRevision(authData(authBefore),id)!==imported.credential)throw new Refused(\"conflict\");\n\t\t\t}\n\t\t\tlet after = before;\n\t\t\tif (value !== undefined) {\n\t\t\t\t// An editor never receives secret header values. Omission preserves them under the\n\t\t\t\t// same revision/lock; an explicit empty map or false replaces them.\n\t\t\t\tconst previous = read.content.providers?.[id];\n\t\t\t\tif(imported!==undefined){value.headers??={};value.authHeader??=false;}\n\t\t\t\tif(imported===undefined&&previous?.baseUrl===definition?.baseUrl&&previous?.api===definition?.api){\n\t\t\t\t\tif (definition?.headers === undefined && previous?.headers !== undefined) value.headers = previous.headers;\n\t\t\t\t\tif (definition?.authHeader === undefined && previous?.authHeader !== undefined) value.authHeader = previous.authHeader;\n\t\t\t\t}\n\t\t\t\tif (read.comments) throw new Refused(\"comments\");\n\t\t\t\t// An edit of capabilities does not erase prices supplied by an earlier import.\n\t\t\t\t// A changed destination may charge differently: its prices become unknown.\n\t\t\t\tif (previous !== undefined && previous.baseUrl === value.baseUrl && previous.api === value.api && Array.isArray(previous.models)) {\n\t\t\t\t\tfor (const model of value.models as Record<string, unknown>[]) {\n\t\t\t\t\t\tconst old = previous.models.find((item) => isRecord(item) && item.id === model.id);\n\t\t\t\t\t\tif (isRecord(old) && isRecord(old.cost)) model.cost = old.cost;\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t\tconst text = before === undefined ? `${JSON.stringify({ $schema: MODELS_SCHEMA, providers: { [id]: value } }, null, 2)}\\n` : withProvider(before.toString(\"utf8\"), id, value);\n\t\t\t\tafter = Buffer.from(text, \"utf8\");\n\t\t\t\ttry {\n\t\t\t\t\treplaceAtomically(modelsLock.target, text);\n\t\t\t\t} catch {\n\t\t\t\t\tthrow new Refused(\"writeFailed\");\n\t\t\t\t}\n\t\t\t}",
    "replace": "\t\t\tlet after = before;\n\t\t\tif (value !== undefined) {\n\t\t\t\t// An editor never receives secret header values. Omission preserves them under the\n\t\t\t\t// same revision/lock; an explicit empty map or false replaces them.\n\t\t\t\tconst previous = read.content.providers?.[id];\n\t\t\t\tif(imported!==undefined){value.headers??={};value.authHeader??=false;}\n\t\t\t\tif(imported===undefined&&previous?.baseUrl===definition?.baseUrl&&previous?.api===definition?.api){\n\t\t\t\t\tif (definition?.headers === undefined && previous?.headers !== undefined) value.headers = previous.headers;\n\t\t\t\t\tif (definition?.authHeader === undefined && previous?.authHeader !== undefined) value.authHeader = previous.authHeader;\n\t\t\t\t}\n\t\t\t\tif (read.comments) throw new Refused(\"comments\");\n\t\t\t\t// An edit of capabilities does not erase prices supplied by an earlier import.\n\t\t\t\t// A changed destination may charge differently: its prices become unknown.\n\t\t\t\tif (previous !== undefined && previous.baseUrl === value.baseUrl && previous.api === value.api && Array.isArray(previous.models)) {\n\t\t\t\t\tfor (const model of value.models as Record<string, unknown>[]) {\n\t\t\t\t\t\tconst old = previous.models.find((item) => isRecord(item) && item.id === model.id);\n\t\t\t\t\t\tif (isRecord(old) && isRecord(old.cost)) model.cost = old.cost;\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t\tconst text = before === undefined ? `${JSON.stringify({ $schema: MODELS_SCHEMA, providers: { [id]: value } }, null, 2)}\\n` : withProvider(before.toString(\"utf8\"), id, value);\n\t\t\t\tafter = Buffer.from(text, \"utf8\");\n\t\t\t\ttry {\n\t\t\t\t\treplaceAtomically(modelsLock.target, text);\n\t\t\t\t} catch {\n\t\t\t\t\tthrow new Refused(\"writeFailed\");\n\t\t\t\t}\n\t\t\t}\n\t\t\tif(imported!==undefined){\n\t\t\t\timportAuthLock=await locked(authFileOf(agentDir));\n\t\t\t\tconst authBefore=bytesOf(importAuthLock.target,LARGEST_AUTH_FILE,\"authUnreadable\");\n\t\t\t\tif(credentialRevision(authData(authBefore),id)!==imported.credential)throw new Refused(\"conflict\");\n\t\t\t}",
    "expect": "keeps the previous complete definition when a full import conflicts with a credential changed under lock",
    "tests": [
      "test/provider-import-review.test.ts"
    ]
  }
];
