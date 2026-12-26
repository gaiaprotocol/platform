import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

// Otherwise `pnpm check` passes with contracts that do not. See patchedDependencies in
// pnpm-workspace.yaml.
it("forge says so when something fails", () => {
  expect(spawnSync("forge", ["no-such-command"]).status).toBeGreaterThan(0);
  expect(spawnSync("forge", ["--version"]).status).toBe(0);
});
