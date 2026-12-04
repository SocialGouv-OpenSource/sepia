/** Read OpenCode 2.4.3's existing SQLite database; never migrate or change a pragma. */
import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";
import { readRegularBytes, withNoLeaseWait } from "../extensions/shared/regular-file.ts";

/** Pinned packages/core/src/database/migration.gen.ts, OpenCode 2.4.3. */
export const OPEN_CODE_MIGRATIONS = [
"20260127222353_familiar_lady_ursula", "20260211171708_add_project_commands", "20260213144116_wakeful_the_professor", "20260225215848_workspace", "20260227213759_add_session_workspace_id", "20260228203230_blue_harpoon", "20260303231226_add_workspace_fields", "20260309230000_move_org_to_state", "20260312043431_session_message_cursor", "20260323234822_events", "20260410174513_workspace-name", "20260413175956_chief_energizer", "20260423070820_add_icon_url_override", "20260427172553_slow_nightmare", "20260428004200_add_session_path", "20260501142318_next_venus", "20260504145000_add_sync_owner", "20260507164347_add_workspace_time", "20260510033149_session_usage", "20260511000411_data_migration_state", "20260511173437_session-metadata", "20260601010001_normalize_storage_paths", "20260601202201_amazing_prowler", "20260602002951_lowly_union_jack", "20260602182828_add_project_directories", "20260603001617_session_message_projection_indexes", "20260603040000_session_message_projection_order", "20260603141458_session_input_inbox", "20260603160727_jittery_ezekiel_stane", "20260604172448_event_sourced_session_input", "20260605003541_add_session_context_snapshot", "20260605042240_add_context_epoch_agent", "20260611035744_credential", "20260611192811_lush_chimera", "20260612174303_project_dir_strategy", "20260622142730_simplify_session_context_epoch", "20260622170816_reset_v2_session_state", "20260622202450_simplify_session_input", "20260804233008_loose_psylocke", "20260805200742_import_legacy_credentials", "20260808023530_workspace_domain", "20260811161259_execution_claim_attempts", "20260812181746_session_inbox", "20260812213948_worktree", "20260819222447_session_viewed_state", "20260823191254_nullable_workspace_binding", "20260910120000_clear_v1_session_permission", "20260923013825_project_time_active", "20261007190000_azure_cli_external_credential", "20261010180456_project_time_archived", "20261024002554_session_allowance", "20261024175301_drop_session_allowance", "20261025123711_blob", "20261025154125_drop_session_pending", "20261026223005_schedule", "20261029002625_session_part", "20261029073502_session_time_busy", "20261029165540_schedule_checks", "20261030054400_job", "20261116043204_automation", "20261116181958_automation_event_position", "20261116213417_automation_active_index", "20261119211416_machine", "20261120004954_machine-key", "20261123115523_space",
] as const;

function read(file: string): unknown {
	const header = withNoLeaseWait(() => readRegularBytes(file,32,{cut:true}));
	if ("missing" in header) return {state:"missing"};
	if (!("bytes" in header) || header.bytes.subarray(0,16).toString() !== "SQLite format 3\0") return {state:"unsupported"};
	// An existing WAL reader must not create missing sidecars. Do not copy the main file, which
	// would omit committed data still in the WAL. SQLite owns WAL visibility and read locking.
	if (header.bytes[18] === 2) for (const suffix of ["-wal","-shm"]) if (!("bytes" in withNoLeaseWait(() => readRegularBytes(file+suffix,32,{cut:true})))) return {state:"unreadable"};
	const db = new DatabaseSync(file,{readOnly:true,timeout:100});
	try {
		db.exec("BEGIN");
		const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('credential','migration','__drizzle_migrations')").all().map(row=>row.name);
		if (!tables.includes("credential")) return {state:"unsupported"};
		const fields = db.prepare("SELECT name,type,\"notnull\",pk FROM pragma_table_info('credential')").all();
		const columns = fields.map(row=>row.name);
		if (!["id","integration_id","label","value","connector_id","method_id","active","time_created","time_updated"].every(name=>columns.includes(name)) || columns.length!==9) return {state:"unsupported"};
		// Exact types/constraints from the pinned lush_chimera migration, also in schema.gen.ts.
		const schema=[...["id","integration_id","label","value","connector_id","method_id"].map(name=>[name,"TEXT"]),...["active","time_created","time_updated"].map(name=>[name,"INTEGER"])];
		if(schema.some(([name,type])=>{const field=fields.find(field=>field.name===name);return field?.type!==type||field.pk!==(name==="id"?1:0)||field.notnull!==(["label","value","time_created","time_updated"].includes(name)?1:0);}))return {state:"unsupported"};
		let names: string[];
		if (tables.includes("migration")) names = db.prepare("SELECT id FROM migration LIMIT 1000").all().map(row=>String(row.id));
		else if (tables.includes("__drizzle_migrations")) {
			const named = db.prepare("SELECT name FROM pragma_table_info('__drizzle_migrations')").all().some(row=>row.name==="name");
			if (!named) return {state:"unsupported"};
			names = db.prepare("SELECT name FROM __drizzle_migrations LIMIT 1000").all().map(row=>String(row.name));
		} else return {state:"unsupported"};
		if (names.length!==OPEN_CODE_MIGRATIONS.length || new Set(names).size!==names.length || names.some(name=>!(OPEN_CODE_MIGRATIONS as readonly string[]).includes(name))) return {state:"unsupported"};
		const count = db.prepare("SELECT count(*) AS n FROM credential WHERE active=1").get();
		if (Number(count?.n)>128) return {state:"tooLarge"};
		const rows = db.prepare("SELECT integration_id,value,active FROM credential WHERE active=1 AND length(value)<=65536 AND length(integration_id)<=128 LIMIT 129").all();
		if (rows.length!==Number(count?.n)) return {state:"tooLarge"};
		return {state:"read",rows};
	} finally { try { db.exec("ROLLBACK"); } finally { db.close(); } }
}
if (parentPort !== null) {
	try { parentPort.postMessage(read(String(workerData.file))); }
	catch { parentPort.postMessage({state:"unreadable"}); }
}
