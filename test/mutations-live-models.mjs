export const mutations = [
  {
    "name": "S1 live authority persist profile",
    "file": "supervisor/live-models.ts",
    "find": "await this.#product.commit(previous.record,candidate.record);",
    "replace": "",
    "expect": "strict live profile commits",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority publish profile",
    "file": "supervisor/live-models.ts",
    "find": "this.#policy=candidate;",
    "replace": "",
    "expect": "strict live profile commits",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority revoke old profile",
    "file": "supervisor/live-models.ts",
    "find": "previous.revoke();",
    "replace": "",
    "expect": "strict live profile commits",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority fail closed transaction",
    "file": "supervisor/live-models.ts",
    "find": "}catch(error){this.revoke();throw error;}",
    "replace": "}catch(error){throw error;}",
    "expect": "strict live profile failure",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority account remains pinned",
    "file": "supervisor/live-models.ts",
    "find": "if(id===null)return this.#policy.valid();",
    "replace": "if(id===null)return true;",
    "expect": "strict live control refuses",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority opaque fingerprint",
    "file": "supervisor/live-models.ts",
    "find": "authority:\"0\".repeat(64)",
    "replace": "authority:lease.target.authority",
    "expect": "strict delegation binds opaque",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority opaque baseline",
    "file": "supervisor/live-models.ts",
    "find": "baseline:\"0\".repeat(64)",
    "replace": "baseline:lease.baseline",
    "expect": "strict delegation binds opaque",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority parent admission",
    "file": "supervisor/live-models.ts",
    "find": "||!this.#valid(input.parent)||typeof input.parent==='string'",
    "replace": "||typeof input.parent==='string'",
    "expect": "strict delegation binds opaque",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority descendant revocation",
    "file": "supervisor/live-models.ts",
    "find": "&&(this.#parents.get(id as string)===null||this.#valid(this.#parents.get(id as string)))",
    "replace": "",
    "expect": "strict child authority follows a revoked parent",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority finite leases",
    "file": "supervisor/live-models.ts",
    "find": "this.#delegates.size+this.#pending>=4",
    "replace": "this.#delegates.size+this.#pending>=5",
    "expect": "strict delegation coalesces",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority coalesced consent",
    "file": "supervisor/live-models.ts",
    "find": "let pending=this.#consents.get(key);",
    "replace": "let pending:Promise<\"session\"|\"project\"|undefined>|undefined;",
    "expect": "strict delegation coalesces",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority no worker profile changes",
    "file": "supervisor/live-models.ts",
    "find": "input.action!=='prepare'",
    "replace": "!['prepare','profile'].includes(String(input.action))",
    "expect": "strict live control refuses",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "S1 live authority stored full selection",
    "file": "supervisor/session-model-store.ts",
    "find": "JSON.stringify(records[index])!==JSON.stringify(expected)",
    "replace": "false",
    "expect": "host profile replacement compares",
    "tests": [
      "test/session-model-store.test.ts"
    ]
  },
  {
    "name": "S1 live authority provider context route",
    "file": "supervisor/model-channel.ts",
    "find": "adapter = resolveModel ? resolveModel(request.model) : models.get(request.model);",
    "replace": "adapter = models.get(request.model);",
    "expect": "model channel uses the current host dispatcher",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 live authority provider context options",
    "file": "supervisor/model-channel.ts",
    "find": "Object.keys(c).some(k=>k!==\"systemPrompt\"&&k!==\"tools\")",
    "replace": "false",
    "expect": "model channel preserves tool context",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 live authority provider tool options",
    "file": "supervisor/model-channel.ts",
    "find": "Object.keys(t).some(k=>!['name','description','parameters'].includes(k))",
    "replace": "false",
    "expect": "model channel preserves tool context",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 live authority provider context forwarded",
    "file": "supervisor/model-channel.ts",
    "find": "...(context?{context}:{})",
    "replace": "",
    "expect": "model channel preserves tool context",
    "tests": [
      "test/model-channel.test.ts"
    ]
  },
  {
    "name": "S1 live authority host question reservation",
    "file": "gui/child.ts",
    "find": "typeof record.id === \"string\" && record.id.startsWith(\"sepia-host:\")",
    "replace": "false",
    "expect": "GUI host consent is answered locally",
    "tests": [
      "test/gui-child.test.ts"
    ]
  },
  {
    "name": "S1 live authority host transaction prompt race",
    "file": "gui/child.ts",
    "find": "this.strictChanging&&command.type!==\"abort\"",
    "replace": "false",
    "expect": "GUI strict profile transition blocks",
    "tests": [
      "test/gui-child.test.ts"
    ]
  },
  {
    "name": "S1 live authority host busy refusal",
    "file": "gui/child.ts",
    "find": "||this.running()||this.compacting()||this.dialogs.waiting",
    "replace": "||this.compacting()||this.dialogs.waiting",
    "expect": "GUI strict profile transition blocks",
    "tests": [
      "test/gui-child.test.ts"
    ]
  },
  {
    "name": "S1 live authority shared lease bootstrap",
    "file": "extensions/shared/strict-control.ts",
    "find": "const bootstrap=Symbol.for(\"sepia.strictLeaseBootstrap\");",
    "replace": "const bootstrap=Symbol(\"sepia.strictLeaseBootstrap\");",
    "expect": "strict lease bootstrap survives",
    "tests": [
      "test/strict-control.test.ts"
    ]
  },
  {
    "name": "S1 live authority reclaim released descendants",
    "file": "supervisor/live-models.ts",
    "find": "for(const [child,parent] of this.#parents)if(parent===id)this.#release(child);",
    "replace": "",
    "expect": "strict parent release reclaims descendant leases",
    "tests": [
      "test/live-models.test.ts"
    ]
  }
];
