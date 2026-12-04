import { DatabaseSync } from "node:sqlite";
import { writeFileSync } from "node:fs";
import { commandJournal } from "../../supervisor/command-journal.ts";
const [file,stage,marker]=process.argv.slice(2);
if(!file||!marker||!["accepted","intent","effect","completed"].includes(stage??""))throw new Error("fixture arguments");
const journal=commandJournal(new DatabaseSync(file),{maxCommands:1000,maxBytes:4<<20,maxSessions:100,busyMs:50});
const owner=journal.createSession("crash-session");
journal.accept(owner,"command",'{"type":"prompt","message":"synthetic"}');
if(stage!=="accepted"){
 const {permit}=journal.dispatch(owner,"command");if(!permit)throw new Error("missing permit");
 if(stage==="effect"||stage==="completed")writeFileSync(marker,"one synthetic effect",{flag:"wx",mode:0o600});
 if(stage==="completed")journal.complete(permit,'{"answer":"saved"}');
}
process.kill(process.pid,"SIGKILL");
