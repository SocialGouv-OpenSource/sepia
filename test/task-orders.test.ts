import assert from "node:assert/strict";
import { it } from "node:test";
import { randomUUID } from "node:crypto";
import { TaskOrders, type TaskLaunchPlan } from "../supervisor/task-orders.ts";
const plan = (): TaskLaunchPlan => ({ owner: randomUUID(), run: randomUUID(), task: "t1", claim: randomUUID(), actor: randomUUID(), branch: "entry1", generation: 1, agent: "worker", definition: "a".repeat(64) });
it("task launch order binds the whole operator selection and is consumed exactly once", async () => {
 const orders = new TaskOrders(), selected = plan(); let starts = 0;
 const id = orders.issue(selected, () => true), permit = orders.consume(id, selected);
 assert.equal(await permit.commit(() => ++starts), 1); assert.equal(permit.current(), true);
 assert.throws(() => permit.commit(() => ++starts)); assert.throws(() => orders.consume(id, selected));
 assert.equal(starts, 1); assert.throws(() => { (permit.plan as TaskLaunchPlan).task = "t2"; });
 permit.revoke(); assert.equal(permit.current(), false);
 for (const field of ["owner", "run", "claim", "actor", "branch", "agent", "definition", "task", "generation"] as const) {
  const original = plan(), id = orders.issue(original, () => true), changed = { ...original, [field]: field === "generation" ? 2 : field === "task" ? "t2" : field === "definition" ? "b".repeat(64) : field === "branch" || field === "agent" ? "other" : randomUUID() };
  assert.throws(() => orders.consume(id, changed)); assert.throws(() => orders.consume(id, original));
 }
});
it("task launch order rechecks branch and lifetime before admission and never replays failed admission", async () => {
 let time = 0, current = true, starts = 0; const orders = new TaskOrders(() => time), selected = plan();
 const id = orders.issue(selected, () => current), permit = orders.consume(id, selected);
 current = false; assert.throws(() => permit.commit(() => ++starts)); assert.equal(starts, 0);
 current = true; assert.throws(() => permit.commit(() => ++starts)); const expired = orders.consume(orders.issue(selected, () => current), selected);
 time = 30_000; assert.throws(() => expired.commit(() => ++starts));
 const failure = orders.consume(orders.issue(selected, () => current), selected);
 assert.throws(() => failure.commit(() => { starts++; throw new Error("native refusal"); }));
 assert.throws(() => failure.commit(() => ++starts)); assert.equal(starts, 1);
 time = 60_001; assert.equal(failure.current(), false); orders.close(); assert.equal(failure.current(), false);
 assert.throws(() => orders.issue(selected, () => true));
});
it("task launch orders bound pending capabilities and refuse stale or mutated plans", () => {
 let time = 0; const orders = new TaskOrders(() => time), selected = plan();
 const old = orders.issue(selected, () => true); selected.task = "t2";
 assert.throws(() => orders.consume(old, selected));
 for (let i = 0; i < 8; i++) orders.issue(plan(), () => true);
 assert.throws(() => orders.issue(plan(), () => true));
 time = 30_000; assert.equal(typeof orders.issue(plan(), () => true), "string");
 assert.throws(() => orders.issue({ ...plan(), path: "/host" } as TaskLaunchPlan, () => true));
});
it("task order refuses expiration after preparation and consumes before a reentrant freshness check",()=>{
 let now=0,checking=false;const orders=new TaskOrders(()=>now),selected=plan();let permit:ReturnType<TaskOrders["consume"]>|undefined,starts=0;
 const current=()=>{if(checking){assert.throws(()=>permit!.commit(()=>++starts));}return true;};
 permit=orders.consume(orders.issue(selected,current),selected);checking=true;
 permit.commit(()=>++starts);assert.equal(starts,1);
 now=30_001;assert.equal(permit.current(),true);checking=false;
 const stale=orders.consume(orders.issue(selected,()=>true),selected);now+=30_000;
 assert.throws(()=>stale.commit(()=>++starts));assert.equal(starts,1);
});
