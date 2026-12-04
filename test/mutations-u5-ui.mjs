export const mutations = [
	{
		name: "U5 UI an old reply overwrites a newer streamed grant",
		file: "gui/page/grants-panel.js",
		find: "if (snapshot && value.revision < snapshot.revision) return false;",
		replace: "",
		expect: "changes a grant with its displayed revision and never overwrites a newer streamed decision",
		tests: ["test/gui-grants.test.ts"],
	},
	{
		name: "U5 UI another session's delayed response replaces the current grants",
		file: "gui/page/grants-panel.js",
		find: "if (own === epoch) accept(answer);",
		replace: "accept(answer);",
		expect: "does not show another session's delayed grants and clears the panel when no session is selected",
		tests: ["test/gui-grants.test.ts"],
	},
	{
		name: "U5 UI a change omits the displayed consent revision",
		file: "gui/page/grants-panel.js",
		find: "{ thread: selected, id: row.id, active, revision }",
		replace: "{ thread: selected, id: row.id, active }",
		expect: "changes a grant with its displayed revision and never overwrites a newer streamed decision",
		tests: ["test/gui-grants.test.ts"],
	},
];
