export const mutations = [
  {
    "name": "LSP hierarchy item shape",
    "file": "extensions/lsp/hierarchy.ts",
    "find": " if(!object(value)||Object.keys(value).some(k=>!['name','kind','uri','range','selectionRange','detail','tags','data'].includes(k))||typeof value.name!=='string'||value.name.length>1024||!Number.isInteger(value.kind)||value.kind<1||value.kind>26||typeof value.uri!=='string'||value.uri.length>2048||!range(value.range)||!range(value.selectionRange)||!before(value.range.start,value.selectionRange.start)||!before(value.selectionRange.end,value.range.end))return fail();",
    "replace": " if(false)return fail();",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy optional metadata",
    "file": "extensions/lsp/hierarchy.ts",
    "find": " if(value.detail!==undefined&&(typeof value.detail!=='string'||value.detail.length>2048)||value.tags!==undefined&&(!Array.isArray(value.tags)||value.tags.length>1||value.tags.some((v:unknown)=>v!==1)))return fail();",
    "replace": " if(false)return fail();",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy call shape",
    "file": "extensions/lsp/hierarchy.ts",
    "find": " if(!object(value)||Object.keys(value).sort().join(',')!==[key,'fromRanges'].sort().join(',')||!Array.isArray(value.fromRanges)||value.fromRanges.length>4096||!value.fromRanges.every(range))return fail();",
    "replace": " if(false)return fail();",
    "expect": "LSP hierarchy distinguishes empty results",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy point fields",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "Object.keys(p).sort().join(',')==='character,line'",
    "replace": "true",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy range fields",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "Object.keys(r).sort().join(',')==='end,start'",
    "replace": "true",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy opaque depth",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(depth>16)",
    "replace": "if(false)",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy opaque bytes",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(Buffer.byteLength(JSON.stringify(value.data))>16384)",
    "replace": "if(false)",
    "expect": "LSP hierarchy distinguishes empty results",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy prepared sources",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(!uris.has(value.uri))",
    "replace": "if(false)",
    "expect": "LSP hierarchy distinguishes empty results",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy prepared budget",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "prepared.length>16",
    "replace": "false",
    "expect": "LSP hierarchy distinguishes empty results",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result call budget",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(calls>1024)",
    "replace": "if(false)",
    "expect": "LSP hierarchy stops requesting after cumulative budget exhaustion",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result range budget",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(ranges>4096)",
    "replace": "if(ranges>0)",
    "expect": "LSP hierarchy resolves the actual prepared item",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result byte budget",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "return Buffer.byteLength(JSON.stringify(value))<=256<<10;",
    "replace": "return true;",
    "expect": "LSP hierarchy bounds aggregate work",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result final verification",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(!validHierarchyResult(result,action))",
    "replace": "if(false)",
    "expect": "LSP hierarchy stops requesting after cumulative budget exhaustion",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result item opaque state",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(Object.hasOwn(entry.item,'data'))",
    "replace": "if(false)",
    "expect": "LSP hierarchy validates its public envelope",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy result call opaque state",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "if(Object.hasOwn(c[action==='incoming_calls'?'from':'to'],'data'))",
    "replace": "if(false)",
    "expect": "LSP hierarchy validates its public envelope",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy request direction",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "action==='incoming_calls'?'callHierarchy/incomingCalls':'callHierarchy/outgoingCalls'",
    "replace": "'callHierarchy/outgoingCalls'",
    "expect": "LSP hierarchy resolves the actual prepared item",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy state kept for followup",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "{item:entry.original}",
    "replace": "{item:entry.clean}",
    "expect": "LSP hierarchy resolves the actual prepared item",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy state stripped from output",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "item:entry.clean,calls:",
    "replace": "item:entry.original,calls:",
    "expect": "LSP hierarchy resolves the actual prepared item",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy client route",
    "file": "supervisor/lsp-client.ts",
    "find": "response=await queryHierarchy(client,query.action,params,new Set(sources.map(s=>'file:///project/'+s.path.split('/').map(encodeURIComponent).join('/'))));",
    "replace": "response={items:[]};",
    "expect": "LSP hierarchy resolves the actual prepared item",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy public incoming_calls",
    "file": "extensions/lsp/index.ts",
    "find": "'incoming_calls',",
    "replace": "",
    "expect": "LSP hierarchy operations are registered",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy public outgoing_calls",
    "file": "extensions/lsp/index.ts",
    "find": "'incoming_calls','outgoing_calls','rename'",
    "replace": "'incoming_calls','rename'",
    "expect": "LSP hierarchy operations are registered",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy public envelope",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "  if(!object(value)||Object.keys(value).join(',')!=='items'||!Array.isArray(value.items)||value.items.length>16)return false;",
    "replace": "   if(false)return false;",
    "expect": "LSP hierarchy validates its public envelope",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy public entry",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "   if(!object(entry)||Object.keys(entry).sort().join(',')!=='calls,item'||!Array.isArray(entry.calls))return false;",
    "replace": "   if(false)return false;",
    "expect": "LSP hierarchy validates its public envelope",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  },
  {
    "name": "LSP hierarchy range order",
    "file": "extensions/lsp/hierarchy.ts",
    "find": "a.line<b.line||a.line===b.line&&a.character<=b.character",
    "replace": "true",
    "expect": "LSP hierarchy distinguishes empty results",
    "tests": [
      "test/lsp-hierarchy.test.ts"
    ]
  }
];
