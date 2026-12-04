export const mutations = [{
  name: "session harness loses settlement before prompt acknowledgement",
  file: "test/e2e/harness.ts",
  find: "await this.waitForSettles(1, before);",
  replace: "await this.waitForSettles(1);",
  expect: "the session harness accepts settlement before a prompt acknowledgement",
  tests: ["test/e2e/harness-order.e2e.ts"],
}];
