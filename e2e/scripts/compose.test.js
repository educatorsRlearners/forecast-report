"use strict";

// Unit tests for how e2e/compose.js picks the compose project name and the
// backend host port (#217). They need no Docker.

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");

const {
  resolveSettings,
  portInUse,
  DEFAULT_PROJECT,
  DEFAULT_PORT,
  RESERVED_PORTS,
} = require("../compose");

const COMPOSE_JS = path.join(__dirname, "..", "compose.js");
const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;

test("the main checkout keeps league_table_e2e and 18010", () => {
  const s = resolveSettings({ repoRoot: "/src/league-table", linkedWorktree: false });
  assert.deepEqual(s, { project: "league_table_e2e", port: 18010 });
  assert.equal(DEFAULT_PROJECT, "league_table_e2e");
  assert.equal(DEFAULT_PORT, 18010);
});

test("a linked worktree gets a deterministic project and port from its path", () => {
  const root = "/src/league-table/.claude/worktrees/feat-195";
  const a = resolveSettings({ repoRoot: root, linkedWorktree: true });
  const b = resolveSettings({ repoRoot: root, linkedWorktree: true });
  assert.deepEqual(a, b);
  assert.match(a.project, /^league_table_e2e_feat-195_[0-9a-f]{6}$/);
  assert.ok(a.port >= 18100 && a.port < 19000, `port ${a.port} out of range`);
});

test("two worktrees get different projects and ports", () => {
  const a = resolveSettings({ repoRoot: "/src/lt/.claude/worktrees/feat-208", linkedWorktree: true });
  const b = resolveSettings({ repoRoot: "/src/lt/.claude/worktrees/feat-195", linkedWorktree: true });
  assert.notEqual(a.project, b.project);
  assert.notEqual(a.port, b.port);
  assert.notEqual(a.port, DEFAULT_PORT);
});

test("derived project names are valid compose names, whatever the path", () => {
  for (const dir of ["My Worktree!", "UPPER.case", "___", "ünïcödé", "a".repeat(80)]) {
    const { project } = resolveSettings({ repoRoot: `/tmp/${dir}`, linkedWorktree: true });
    assert.match(project, PROJECT_NAME_RE, project);
  }
});

test("derived ports never hit a reserved port", () => {
  for (let i = 0; i < 2000; i += 1) {
    const { port } = resolveSettings({ repoRoot: `/tmp/wt-${i}`, linkedWorktree: true });
    assert.ok(!RESERVED_PORTS.has(port), `derived reserved port ${port}`);
  }
  assert.deepEqual([...RESERVED_PORTS].sort(), [15433, 18000, 5433, 8000].sort());
});

test("E2E_PROJECT and E2E_PORT override the derived values", () => {
  const env = { E2E_PROJECT: "my_e2e", E2E_PORT: "18555" };
  for (const linkedWorktree of [false, true]) {
    const s = resolveSettings({ repoRoot: "/tmp/wt", linkedWorktree, env });
    assert.deepEqual(s, { project: "my_e2e", port: 18555 });
  }
});

test("an override cannot pick a reserved, invalid or out-of-range port", () => {
  for (const port of ["8000", "5433", "18000", "15433"]) {
    assert.throws(
      () => resolveSettings({ repoRoot: "/tmp/wt", linkedWorktree: false, env: { E2E_PORT: port } }),
      /reserved/,
    );
  }
  for (const port of ["80", "70000", "abc", "18010x"]) {
    assert.throws(
      () => resolveSettings({ repoRoot: "/tmp/wt", linkedWorktree: false, env: { E2E_PORT: port } }),
      /not a port number/,
    );
  }
});

test("an override cannot pick an invalid compose project name", () => {
  for (const name of ["Has Space", "UPPER", "-leading", "dot.ted"]) {
    assert.throws(
      () => resolveSettings({ repoRoot: "/tmp/wt", linkedWorktree: false, env: { E2E_PROJECT: name } }),
      /not a valid compose project name/,
    );
  }
});

test("`node compose.js project|port` prints the overridden values", () => {
  const env = { ...process.env, E2E_PROJECT: "cli_check", E2E_PORT: "18556" };
  assert.equal(execFileSync("node", [COMPOSE_JS, "project"], { env }).toString().trim(), "cli_check");
  assert.equal(execFileSync("node", [COMPOSE_JS, "port"], { env }).toString().trim(), "18556");
});

test("portInUse sees a listener and a free port", async () => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  try {
    assert.equal(await portInUse(port), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(await portInUse(port), false);
});
