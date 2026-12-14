export const mutations = [
  {
    "name": "LSP5 cache constructor bounds",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(!isAbsolute(folder)||normalize(folder)!==folder||folder==='/'||!Number.isSafeInteger(limits.entries)||limits.entries<1||limits.entries>8192||!Number.isSafeInteger(limits.bytes)||limits.bytes<512||limits.bytes>64<<20)throw fail();",
    "replace": "  if(false&&(!isAbsolute(folder)||normalize(folder)!==folder||folder==='/'||!Number.isSafeInteger(limits.entries)||limits.entries<1||limits.entries>8192||!Number.isSafeInteger(limits.bytes)||limits.bytes<512||limits.bytes>64<<20))throw fail();",
    "expect": "semantic cache validates budgets",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache canonical location",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(realpathSync(this.#folder)!==this.#folder)throw fail();",
    "replace": "  if(realpathSync(this.#folder)===this.#folder)throw fail();",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache private directory",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   const directory=lstatSync(this.#folder);if(directory.uid!==process.getuid!()||(directory.mode&0o077)!==0)throw fail();",
    "replace": "   const directory=lstatSync(this.#folder);if(false)throw fail();",
    "expect": "semantic cache refuses foreign entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache bounded inventory",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   try{for(;;){const entry=reader.next();if(!entry)break;if(++count>this.#entries+2)throw fail();const name=entry.name.toString('utf8');",
    "replace": "   try{for(;;){const entry=reader.next();if(!entry)break;if(++count>0)throw fail();const name=entry.name.toString('utf8');",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache unexpected entries",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    if(name!=='pending'&&!/^[a-f0-9]{64}\\.json$/.test(name)||!entry.isFile())throw fail();",
    "replace": "    if(false&&(name!=='pending'&&!/^[a-f0-9]{64}\\.json$/.test(name)||!entry.isFile()))throw fail();",
    "expect": "semantic cache refuses foreign entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache inventory file safety",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    const stat=lstatSync(path+'/'+name);if(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes)throw fail();",
    "replace": "    const stat=lstatSync(path+'/'+name);if(false&&(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes))throw fail();",
    "expect": "semantic cache refuses foreign entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache pending recovery",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    if(name==='pending'){unlinkSync(path+'/'+name);continue;}",
    "replace": "    if(name==='pending'){continue;}",
    "expect": "semantic artifacts recover interrupted",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache aggregate budget",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   if(files.length>this.#entries||total>this.#bytes)throw fail();",
    "replace": "   if(files.length>=0)throw fail();",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache namespace admission",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(typeof replace!=='boolean'||!/^[a-f0-9]{64}$/.test(namespace)||signal.aborted||!valid())throw fail();const encoded=JSON.stringify(input);if(Buffer.byteLength(encoded)>2<<20)throw fail();",
    "replace": "  if(false)throw fail();const encoded=JSON.stringify(input);if(Buffer.byteLength(encoded)>2<<20)throw fail();",
    "expect": "semantic cache validates budgets",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache input budget",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(typeof replace!=='boolean'||!/^[a-f0-9]{64}$/.test(namespace)||signal.aborted||!valid())throw fail();const encoded=JSON.stringify(input);if(Buffer.byteLength(encoded)>2<<20)throw fail();",
    "replace": "  if(typeof replace!=='boolean'||!/^[a-f0-9]{64}$/.test(namespace)||signal.aborted||!valid())throw fail();const encoded=JSON.stringify(input);if(false)throw fail();",
    "expect": "semantic cache validates budgets",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache content identity",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "namespace+'\\n'+encoded",
    "replace": "namespace+'\\n'+'constant'",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache authority namespace",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "const scope=authority?digest('authority-v1\\n'+namespace+'\\n'+authority.key):namespace;",
    "replace": "const scope=namespace;",
    "expect": "semantic artifacts isolate host authorities",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache selected file safety",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   if(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes)throw fail();",
    "replace": "   if(false&&(!stat.isFile()||stat.nlink!==1||stat.uid!==process.getuid!()||(stat.mode&0o077)!==0||stat.size>this.#fileBytes))throw fail();",
    "expect": "semantic cache refuses foreign entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache envelope integrity",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    if(Object.keys(saved).sort().join(',')!=='data,key,sha256,version'||saved.version!==1||saved.key!==key||typeof saved.data!=='string'||saved.sha256!==digest(saved.data))throw fail();",
    "replace": "    if(false&&(Object.keys(saved).sort().join(',')!=='data,key,sha256,version'||saved.version!==1||saved.key!==key||typeof saved.data!=='string'||saved.sha256!==digest(saved.data)))throw fail();",
    "expect": "semantic cache validates budgets",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache hit reuse",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(signal.aborted||!valid())throw fail();if(cached)return {value:cached.value,cache:'hit'};",
    "replace": "  if(signal.aborted||!valid())throw fail();if(false)return {value:cached.value,cache:'hit'};",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache answer byte limit",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "  if(size>this.#fileBytes||size>this.#bytes)return {value,cache:'bypassed'};",
    "replace": "  if(false)return {value,cache:'bypassed'};",
    "expect": "semantic cache refuses foreign entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache eviction",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    if(count<this.#entries&&total+size<=this.#bytes)break;unlinkSync(path+'/'+file.name);count--;total-=file.size;",
    "replace": "    if(count<this.#entries&&total+size<=this.#bytes)break;count--;total-=file.size;",
    "expect": "semantic persistence bounds entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache eviction budget",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "    if(count<this.#entries&&total+size<=this.#bytes)break;unlinkSync(path+'/'+file.name);count--;total-=file.size;",
    "replace": "    if(true)break;unlinkSync(path+'/'+file.name);count--;total-=file.size;",
    "expect": "semantic persistence bounds entries",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache commit capacity",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   if(count>=this.#entries||total+size>this.#bytes||signal.aborted||!valid())throw fail();",
    "replace": "   if(true)throw fail();",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache atomic publication",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   try{writeFileSync(temporary,saved,{flag:'wx',mode:0o600,flush:true});if(signal.aborted||!valid())throw fail();renameSync(temporary,path+'/'+name);",
    "replace": "   try{writeFileSync(temporary,saved,{flag:'wx',mode:0o600,flush:true});if(signal.aborted||!valid())throw fail();",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache hit fast path",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   const files:{name:string;size:number;time:number}[]=[];if(!scan)return run(path,files);",
    "replace": "   const files:{name:string;size:number;time:number}[]=[];if(false)return run(path,files);",
    "expect": "semantic cache hits avoid a full",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache validity bridge",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": " const valid=()=>!authority||authority.valid(),alive=()=>{if(signal.aborted||!valid())throw fail();};alive();",
    "replace": " const valid=()=>true,alive=()=>{if(signal.aborted||!valid())throw fail();};alive();",
    "expect": "semantic artifacts isolate host authorities",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache authority shape",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": " if(authority&&(typeof authority.key!=='string'||authority.key.length>4096||typeof authority.valid!=='function'))throw fail();",
    "replace": " if(false&&authority&&(typeof authority.key!=='string'||authority.key.length>4096||typeof authority.valid!=='function'))throw fail();",
    "expect": "semantic artifacts isolate host authorities",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache native failure retained",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": " catch(error){alive();if(attempted&&!completed)throw error;return {value:completed?completed.value:await once(),cache:'bypassed'};}",
    "replace": " catch(error){alive();return {value:completed?completed.value:await once(),cache:'bypassed'};}",
    "expect": "semantic cache fallback preserves exactly",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache completed computation retained",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": " catch(error){alive();if(attempted&&!completed)throw error;return {value:completed?completed.value:await once(),cache:'bypassed'};}",
    "replace": " catch(error){alive();if(attempted&&!completed)throw error;return {value:await once(),cache:'bypassed'};}",
    "expect": "semantic cache fallback preserves exactly",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache read failure bypass",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": " catch(error){alive();if(attempted&&!completed)throw error;return {value:completed?completed.value:await once(),cache:'bypassed'};}",
    "replace": " catch(error){throw error;alive();if(attempted&&!completed)throw error;return {value:completed?completed.value:await once(),cache:'bypassed'};}",
    "expect": "semantic cache fallback preserves exactly",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 graph offset authority",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(!Number.isSafeInteger(offset)||offset<0||offset>0&&expectedGeneration===undefined)throw fail();",
    "replace": "  if(false&&(!Number.isSafeInteger(offset)||offset<0||offset>0&&expectedGeneration===undefined))throw fail();",
    "expect": "call graph discovers reverse callers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph page width",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(offset>candidates.length)throw fail();const page=candidates.slice(offset,offset+16);",
    "replace": "  if(offset>candidates.length)throw fail();const page=candidates.slice(offset,offset+100000);",
    "expect": "call graph discovers reverse callers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph incoming candidate walk",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  const candidates=action==='incoming_calls'?await this.catalog.candidateFiles(path,line,character,allowed,query,signal):[];",
    "replace": "  const candidates=false?await this.catalog.candidateFiles(path,line,character,allowed,query,signal):[];",
    "expect": "call graph discovers reverse callers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph response shape",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  snapshot.verify(allowed);if(!validHierarchyResult(answer?.result,action))throw fail();",
    "replace": "  snapshot.verify(allowed);if(false)throw fail();",
    "expect": "call graph refuses malformed answers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph final live generation",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(!validHierarchyResult({items},action))throw fail();await this.catalog.verify(path,allowed,signal,generation);",
    "replace": "  if(!validHierarchyResult({items},action))throw fail();",
    "expect": "call graph walks declaration candidates",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph Go declaration kinds",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  const at=page.symbols.findIndex(s=>[6,9,12].includes(s.kind)||languageOf(s.uri)!=='go'&&[5,13,14].includes(s.kind));",
    "replace": "  const at=page.symbols.findIndex(s=>[6,9,12].includes(s.kind)||[5,13,14].includes(s.kind));",
    "expect": "call graph skips noncallable Go",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph continuation",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  const next=offset+at+1;",
    "replace": "  const next=page.total;",
    "expect": "call graph walks declaration candidates",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 catalog graph membership",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "  await this.#verify(allowed,signal);if(!this.#indexed(file)||expectedGeneration!==undefined&&expectedGeneration!==this.#generation)throw fail();return this.#generation;",
    "replace": "  await this.#verify(allowed,signal);if(false)throw fail();return this.#generation;",
    "expect": "call graph refuses its answer when a refresh publishes a new generation during the native query",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 catalog first-page generation",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "  if(query.length>200||!Number.isSafeInteger(offset)||offset<0||(offset>0||expectedGeneration!==undefined)&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;await this.#verify(allowed,signal);",
    "replace": "  if(query.length>200||!Number.isSafeInteger(offset)||offset<0||offset>0&&expectedGeneration!==this.#generation)throw fail();const generation=this.#generation;await this.#verify(allowed,signal);",
    "expect": "call graph rejects an explicit stale",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 catalog flat symbol order",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "    this.#records=state.records;this.#folders=state.folders;this.#symbols=[];for(const entry of state.records.values())for(const symbol of entry.symbols)this.#symbols.push(symbol);this.#versions=versions;this.#resolutions=resolutions;this.#directories=directories;this.#reverse=new Map();",
    "replace": "    this.#records=state.records;this.#folders=state.folders;this.#symbols=[];this.#versions=versions;this.#resolutions=resolutions;this.#directories=directories;this.#reverse=new Map();",
    "expect": "call graph walks declaration candidates",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 catalog symbol fast page",
    "file": "extensions/lsp/monorepo-index.ts",
    "find": "  if(query==='')return {symbols:this.#symbols.slice(offset,offset+200),next:offset+200<this.#symbols.length?offset+200:null,total:this.#symbols.length,generation,...this.#partial()};",
    "replace": "  if(query==='')return {symbols:[],next:offset+200<this.#symbols.length?offset+200:null,total:this.#symbols.length,generation,...this.#partial()};",
    "expect": "call graph walks declaration candidates",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 native cache edit exclusion",
    "file": "supervisor/language-service.ts",
    "find": "   if(!persistence||!['symbols','symbols_batch','definition','references','workspace_symbols','incoming_calls','outgoing_calls'].includes(input.query.action))return await compute();",
    "replace": "   if(!persistence)return await compute();",
    "expect": "semantic service cache hits retain",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 host root cache authority",
    "file": "supervisor/live-models.ts",
    "find": "   const authority={key:JSON.stringify(input.parent===null?['root',owner.identity,owner.selection]:['delegate',owner.identity,input.parent]),valid};",
    "replace": "   const authority={key:JSON.stringify(input.parent===null?['root']:['delegate',owner.identity,input.parent]),valid};",
    "expect": "strict language cache authority separates",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP5 host delegate cache authority",
    "file": "supervisor/live-models.ts",
    "find": "   const authority={key:JSON.stringify(input.parent===null?['root',owner.identity,owner.selection]:['delegate',owner.identity,input.parent]),valid};",
    "replace": "   const authority={key:JSON.stringify(input.parent===null?['root',owner.identity,owner.selection]:['root',owner.identity,owner.selection]),valid};",
    "expect": "strict language cache authority separates",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP5 host immediate language release",
    "file": "supervisor/live-models.ts",
    "find": "  for(const work of this.#languageWork)if(work.parent===id)work.cancel.abort();",
    "replace": "  for(const work of this.#languageWork)if(work.parent===id)void 0;",
    "expect": "strict language release aborts owned",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP5 host hides cache history",
    "file": "supervisor/live-models.ts",
    "find": "    if(object(answer)){const visible={...answer};delete visible.cache;return visible;}return answer;}",
    "replace": "    if(object(answer)){const visible={...answer};return visible;}return answer;}",
    "expect": "strict language responses do not disclose",
    "tests": [
      "test/live-models.test.ts"
    ]
  },
  {
    "name": "LSP5 graph offset bound",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(offset>candidates.length)throw fail();const page=candidates.slice(offset,offset+16);",
    "replace": "  if(offset>=0)throw fail();const page=candidates.slice(offset,offset+16);",
    "expect": "call graph discovers reverse callers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph mapped output budget",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(!validHierarchyResult({items},action))throw fail();await this.catalog.verify(path,allowed,signal,generation);",
    "replace": "  if(true)throw fail();await this.catalog.verify(path,allowed,signal,generation);",
    "expect": "call graph discovers reverse callers",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph empty candidate page",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(at<0)return {items:[],next:page.next,total:page.total,generation:page.generation,omitted:page.omitted,",
    "replace": "  if(false)return {items:[],next:page.next,total:page.total,generation:page.generation,omitted:page.omitted,",
    "expect": "call graph skips noncallable Go",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 graph selected position",
    "file": "extensions/lsp/call-graph.ts",
    "find": "  if(!Number.isSafeInteger(position?.line)||position.line<0||!Number.isSafeInteger(position?.character)||position.character<0)throw fail();",
    "replace": "  if(true||(!Number.isSafeInteger(position?.line)||position.line<0||!Number.isSafeInteger(position?.character)||position.character<0))throw fail();",
    "expect": "call graph walks declaration candidates",
    "tests": [
      "test/lsp-callgraph.test.ts"
    ]
  },
  {
    "name": "LSP5 cache target presence",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   const stat=lstatSync(path+'/'+name,{throwIfNoEntry:false});if(!stat)return undefined;",
    "replace": "   const stat=lstatSync(path+'/'+name,{throwIfNoEntry:false});if(true)return undefined;",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
  {
    "name": "LSP5 cache bounded regular read",
    "file": "extensions/lsp/semantic-cache.ts",
    "find": "   const read=readRegularBytes(path+'/'+name,this.#fileBytes,{follow:false});if(!('bytes' in read))throw fail();",
    "replace": "   const read=readRegularBytes(path+'/'+name,this.#fileBytes,{follow:false});if(true)throw fail();",
    "expect": "semantic artifacts survive owner restart",
    "tests": [
      "test/lsp-persistence.test.ts"
    ]
  },
{
  "name": "OMIT checkpoint carries a root's omission",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "...(e.omitted?{omitted:e.omitted}:{})}])};",
  "replace": "}])};",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT checkpoint carries unlistable folders",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "folders:logical(this.#folders,true),",
  "replace": "folders:[],",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore declares a root's omission",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": ",bytes:0,...(e.omitted?{omitted:e.omitted as OmissionReason}:{}),",
  "replace": ",bytes:0,",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore refuses a forged omission reason",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(e?.omitted!==undefined&&(!OMISSION_REASONS.includes(e.omitted)||",
  "replace": "if(e?.omitted!==undefined&&(false||",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore refuses symbols or dependencies on an omission",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "||e.dependencies.length||e.symbols.length))throw fail();",
  "replace": "))throw fail();",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore refuses a forged folder reason",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(reason!=='unreadable'||!directories.has(folder)",
  "replace": "if(!directories.has(folder)",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore refuses a folder outside the validated folders",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "||!directories.has(folder)||folder===",
  "replace": "||folder===",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore refuses the root as a folder",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "||folder===this.#source.root)throw fail();folders.set",
  "replace": "||false)throw fail();folders.set",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT restore publishes its folders",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "this.#records=records;this.#folders=folders;",
  "replace": "this.#records=records;",
  "expect": "semantic catalog checkpoint carries its omissions",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT host declares its omission count",
  "file": "supervisor/catalog-service.ts",
  "find": "complete:true,files:state.files,omitted,bytes:",
  "replace": "complete:true,files:state.files,omitted:0,bytes:",
  "expect": "catalog service declares the omissions",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT worker validates the host count",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(!Number.isSafeInteger(reply.omitted)||reply.omitted<0||reply.omitted>state.total)throw fail();",
  "replace": "",
  "expect": "worker catalogue refuses a host count of omissions",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT worker holds the host count to the restored catalog",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "if(result.omitted!==state.omitted){this.catalog.invalidate();throw fail();}",
  "replace": "",
  "expect": "worker catalogue refuses a host count of omissions",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT2 restore accepts the invalid-content reason",
  "file": "extensions/lsp/source-index.ts",
  "find": "export const OMISSION_REASONS=['projection-too-large','work-budget','unreadable','invalid-content','native-failure'] as const;",
  "replace": "export const OMISSION_REASONS=['projection-too-large','work-budget','unreadable','native-failure'] as const;",
  "expect": "semantic catalog leaves out a source that is not UTF-8",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT3 an omitted root is no graph member",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "#indexed(file:string){const entry=this.#records.get(file);return !!entry&&!entry.omitted;}",
  "replace": "#indexed(file:string){const entry=this.#records.get(file);return !!entry;}",
  "expect": "call graph membership refuses an omitted root",
  "tests": [
    "test/lsp-callgraph.test.ts"
  ]
},
{
  "name": "OMIT4 a lease omission is never persisted",
  "file": "supervisor/semantic-catalog.ts",
  "find": "if(catalog.generation!==generation||catalog.holdsTransient())return false;",
  "replace": "if(catalog.generation!==generation)return false;",
  "expect": "host catalog store refuses to save a catalog holding a lease omission",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT4 a catalog sees its lease omissions",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "holdsTransient(){for(const entry of this.#records.values())if(entry.transient)return true;return false;}",
  "replace": "holdsTransient(){return false;}",
  "expect": "catalog service never persists an omission a write lease caused",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT4 notIndexed refuses a path that is not representable",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(!representablePath(file))throw fail();\n  await this.#verify(allowed,signal);",
  "replace": "  await this.#verify(allowed,signal);",
  "expect": "semantic notIndexed admits the queried path",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT4 notIndexed refuses a path the live policy denies",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "  if(!this.#source.admitted(allowed)(resolve(this.#source.root,file)))throw fail();\n  const reason=this.#omission(file);",
  "replace": "  const reason=this.#omission(file);",
  "expect": "semantic notIndexed admits the queried path",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "OMIT5 a native view that cannot attest contents is no refusal by itself",
  "file": "supervisor/catalog-service.ts",
  "find": "if(content&&reply?.available===false)throw unavailable;",
  "replace": "",
  "expect": "catalog service steps aside when the native view cannot attest a file under a lease, and the worker builds its own catalog",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 the build steps aside when attestation is unavailable",
  "file": "supervisor/catalog-service.ts",
  "find": "    if(error!==unavailable)throw error;drop(state);return {available:false};\n   }finally{state.busy=false;}",
  "replace": "    throw error;\n   }finally{state.busy=false;}",
  "expect": "catalog service steps aside when the native view cannot attest a file under a lease, and the worker builds its own catalog",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 the download steps aside when attestation is unavailable",
  "file": "supervisor/catalog-service.ts",
  "find": "try{await current(state,active);}catch(error){if(error!==unavailable)throw error;drop(state);return {available:false};}",
  "replace": "await current(state,active);",
  "expect": "catalog service steps aside when a lease starts during the download of its catalog",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 the worker builds its own catalog when the download steps aside",
  "file": "extensions/lsp/catalog-resume.ts",
  "find": "    // The host can no longer attest what it built (a lease): the worker builds its own.\n    if(reply?.available===false){",
  "replace": "    // The host can no longer attest what it built (a lease): the worker builds its own.\n    if(false){",
  "expect": "catalog service steps aside when a lease starts during the download of its catalog",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 an attestation the worker asked for refuses",
  "file": "supervisor/catalog-service.ts",
  "find": "await attested(state,active);",
  "replace": "await current(state,active);",
  "expect": "catalog service refuses the attestation of a restored catalog that the native view cannot attest",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 no worker is handed a catalog holding a lease omission",
  "file": "supervisor/catalog-service.ts",
  "find": "  if(state.index!.holdsTransient()){drop(state);return {available:false};}\n",
  "replace": "",
  "expect": "catalog service never persists an omission a write lease caused: a restart after the lease indexes the file",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 a store judges the generation it checkpoints",
  "file": "supervisor/semantic-catalog.ts",
  "find": "if(catalog.generation!==generation||catalog.holdsTransient())return false;",
  "replace": "if(catalog.holdsTransient())return false;",
  "expect": "host catalog store stores no checkpoint of a generation that moved before it is stored",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "OMIT5 a store judges a lease omission after its attestation",
  "file": "supervisor/semantic-catalog.ts",
  "find": "  await binding.attest();\n  // A catalog with an omission a write lease caused is never stored: after the lease, a\n  // restart would restore that omission where a fresh refresh indexes the file. It is\n  // judged on the generation checkpointed, after the last await before the checkpoint.\n  const generation=catalog.generation;\n  const checkpoint=await catalog.checkpoint(allowed,signal);\n  if(catalog.generation!==generation||catalog.holdsTransient())return false;\n",
  "replace": "  if(catalog.holdsTransient())return false;\n  await binding.attest();\n  const checkpoint=await catalog.checkpoint(allowed,signal);\n",
  "expect": "host catalog store judges a lease omission on the generation it checkpoints, after its attestation",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "BOUND6 only a language failure becomes nativeFailed",
  "file": "supervisor/catalog-service.ts",
  "find": "if(isLanguageFailure(error)&&(value as any)?.query?.action==='symbols_batch')return {nativeFailed:true};",
  "replace": "if((value as any)?.query?.action==='symbols_batch')return {nativeFailed:true};",
  "expect": "catalog service passes on a native failure of another action and any other error of a symbol batch",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "BOUND6 only a symbol batch becomes nativeFailed",
  "file": "supervisor/catalog-service.ts",
  "find": "if(isLanguageFailure(error)&&(value as any)?.query?.action==='symbols_batch')return {nativeFailed:true};",
  "replace": "if(isLanguageFailure(error))return {nativeFailed:true};",
  "expect": "catalog service passes on a native failure of another action and any other error of a symbol batch",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "BOUND6 the worker's query maps a native failure",
  "file": "supervisor/catalog-service.ts",
  "find": "return ask(value,signal,authority);",
  "replace": "return query(value,signal,authority);",
  "expect": "catalog service answers a native failure of a symbol batch as nativeFailed to the worker",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "BOUND6 the host index maps a native failure",
  "file": "supervisor/catalog-service.ts",
  "find": "request=>ask(request,active,authority)",
  "replace": "request=>query(request,active,authority)",
  "expect": "catalog service steps aside and stores nothing when a symbol batch failed natively, then serves once it answers",
  "tests": [
    "test/catalog-service.test.ts"
  ]
},
{
  "name": "BOUND6 a native failure is exactly one own key",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "Reflect.ownKeys(answer).length===1&&",
  "replace": "",
  "expect": "semantic catalog refuses an answer that only resembles a native failure",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a native failure is exactly true",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "answer.nativeFailed===true",
  "replace": "!!answer.nativeFailed",
  "expect": "semantic catalog refuses an answer that only resembles a native failure",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a native failure omission is transient",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "omitted:'native-failure',transient:true});}",
  "replace": "omitted:'native-failure'});}",
  "expect": "semantic catalog leaves out every root of a symbol batch whose native session failed, transient, and indexes them once it answers",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a native failure omission names its reason",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "omitted:'native-failure',transient:true});}",
  "replace": "omitted:'unreadable',transient:true});}",
  "expect": "semantic catalog leaves out every root of a symbol batch whose native session failed, transient, and indexes them once it answers",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a long symbol name leaves its root out",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(v.name.length>512)throw symbolBound;",
  "replace": "if(v.name.length>512)throw fail();",
  "expect": "semantic catalog leaves out a root whose native symbol name passes 512 characters, and still refuses a malformed name",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a restored native failure stays transient",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": ",...(e.omitted==='native-failure'?{transient:true}:{})",
  "replace": "",
  "expect": "semantic restore keeps a native-failure omission transient",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 restore accepts the native-failure reason",
  "file": "extensions/lsp/source-index.ts",
  "find": "export const OMISSION_REASONS=['projection-too-large','work-budget','unreadable','invalid-content','native-failure'] as const;",
  "replace": "export const OMISSION_REASONS=['projection-too-large','work-budget','unreadable','invalid-content'] as const;",
  "expect": "semantic restore keeps a native-failure omission transient",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a catalogue of native failures alone is refused",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "    if(nativeAny&&!indexedAny)throw fail();",
  "replace": "    if(false)throw fail();",
  "expect": "semantic catalog refuses a catalogue in which every native batch failed and no root is indexed",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 an indexed root lets native failures publish",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "if(!entry.omitted)indexedAny=true;else if",
  "replace": "if(false)indexedAny=true;else if",
  "expect": "semantic catalog leaves out every root of a symbol batch whose native session failed, transient, and indexes them once it answers",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
},
{
  "name": "BOUND6 a restore of native failures alone is refused",
  "file": "extensions/lsp/monorepo-index.ts",
  "find": "   if([...records.values()].some(e=>e.omitted==='native-failure')&&![...records.values()].some(e=>!e.omitted))throw fail();",
  "replace": "   if(false)throw fail();",
  "expect": "semantic restore refuses a checkpoint of native failures with no indexed root",
  "tests": [
    "test/lsp-monorepo.test.ts"
  ]
}
];
