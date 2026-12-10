"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  checkAxeRouteCoverage,
  parseRoutes,
  tokenize,
  normalizeRouteValue,
  findRouteLiterals,
  findAccessibleCalls,
  extractStateProperty,
  listSpecFiles,
  loadAllowlist,
  loadRequiredStates,
} = require("./check-axe-routes");

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const ALLOWLIST_NAME = "axe-route-allowlist.json";
const REQUIRED_STATES_NAME = "axe-route-required-states.json";

function tmpRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axe-routes-"));
  fs.mkdirSync(path.join(root, "frontend", "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "e2e", "tests", "support"), { recursive: true });
  fs.writeFileSync(path.join(root, "e2e", REQUIRED_STATES_NAME), "{}");
  return root;
}

function writeRoutes(root, body) {
  fs.writeFileSync(path.join(root, "frontend", "src", "routes.ts"), body);
}

function writeSpec(root, name, body, dir = "e2e/tests") {
  const full = path.join(root, dir, name);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, body);
}

function writeAllowlist(root, value) {
  fs.writeFileSync(
    path.join(root, "e2e", "axe-route-allowlist.json"),
    typeof value === "string" ? value : JSON.stringify(value),
  );
}

function writeRequiredStates(root, value) {
  fs.writeFileSync(
    path.join(root, "e2e", REQUIRED_STATES_NAME),
    typeof value === "string" ? value : JSON.stringify(value),
  );
}

const ROUTES_SRC = `
// Every client route lives under /app/.
export const ROUTES = {
  signIn: "/app/sign-in",
  student: "/app/student",
} as const;
`;

function standardRepo() {
  const root = tmpRepo();
  writeRoutes(root, ROUTES_SRC);
  writeSpec(root, "a.spec.js", `
    const { expectAccessible } = require("./support/axe");
    test("sign-in", async ({ page }) => { await expectAccessible(page, { route: "/app/sign-in" }); });
  `);
  writeSpec(root, "b.spec.js", `
    const { expectAccessible } = require("./support/axe");
    test("student", async ({ page }) => { await expectAccessible(page, { route: "/app/student" }); });
  `);
  writeAllowlist(root, {});
  return root;
}

// ---------------------------------------------------------------------------
// normalizeRouteValue
// ---------------------------------------------------------------------------

test("normalizeRouteValue ignores trailing slash, query, hash; case-sensitive", () => {
  assert.equal(normalizeRouteValue("/app/student/"), "/app/student");
  assert.equal(normalizeRouteValue("/app/student"), "/app/student");
  assert.equal(normalizeRouteValue("/app/student?x=1"), "/app/student");
  assert.equal(normalizeRouteValue("/app/student#frag"), "/app/student");
  assert.equal(normalizeRouteValue("/app/student/?x=1#f"), "/app/student");
  assert.equal(normalizeRouteValue("/app/instructor/present?class=c1"), "/app/instructor/present");
  assert.notEqual(normalizeRouteValue("/app/Student"), "/app/student");
  assert.notEqual(normalizeRouteValue("/app/student/extra"), "/app/student");
});

// ---------------------------------------------------------------------------
// parseRoutes
// ---------------------------------------------------------------------------

test("parseRoutes reads string-literal values from ROUTES", () => {
  const routes = parseRoutes(ROUTES_SRC);
  assert.deepEqual(routes, ["/app/sign-in", "/app/student"]);
});

test("parseRoutes reads single-quoted values and string keys", () => {
  const routes = parseRoutes(`export const ROUTES = { 'signIn': '/app/sign-in', "student": "/app/student", };`);
  assert.deepEqual(routes, ["/app/sign-in", "/app/student"]);
});

test("parseRoutes ignores comments inside ROUTES", () => {
  const routes = parseRoutes(`
    export const ROUTES = {
      // a comment
      signIn: "/app/sign-in", /* another */
      student: "/app/student", // trailing
    } as const;`);
  assert.deepEqual(routes, ["/app/sign-in", "/app/student"]);
});

test("parseRoutes fails when ROUTES is missing", () => {
  assert.throws(() => parseRoutes(`export const OTHER = {};`), /ROUTES not found/);
  assert.throws(() => parseRoutes(``), /ROUTES not found/);
});

test("parseRoutes fails when ROUTES is not an object literal", () => {
  assert.throws(() => parseRoutes(`export const ROUTES = makeRoutes();`), /not an object literal/);
  assert.throws(() => parseRoutes(`export const ROUTES = "/app/x";`), /not an object literal/);
  assert.doesNotThrow(() => parseRoutes(`export const ROUTES = { a: "/x", } extra;`)); // trailing content outside object is ignored
});

test("parseRoutes allows a trailing comma but rejects empty entries", () => {
  assert.deepEqual(parseRoutes(`export const ROUTES = { a: "/app/a", };`), ["/app/a"]);
  assert.throws(() => parseRoutes(`export const ROUTES = { a: "/app/a",, b: "/app/b" };`), /unparseable/);
  assert.throws(() => parseRoutes(`export const ROUTES = { , a: "/app/a" };`), /unparseable/);
});

test("parseRoutes fails when ROUTES is empty", () => {
  assert.throws(() => parseRoutes(`export const ROUTES = {};`), /empty/);
  assert.throws(() => parseRoutes(`export const ROUTES = { /* nothing */ };`), /empty/);
});

test("parseRoutes fails when a value is not a string literal", () => {
  assert.throws(() => parseRoutes(`export const ROUTES = { a: SOME_CONST };`), /non-string-literal/);
  assert.throws(() => parseRoutes(`export const ROUTES = { a: 123 };`), /non-string-literal/);
  assert.throws(() => parseRoutes(`export const ROUTES = { a: \`/app/x\` };`), /non-string-literal/); // template literal
  assert.throws(() => parseRoutes(`export const ROUTES = { a: \`/app/\${"x"}\` };`), /non-string-literal/); // template literal
  assert.throws(() => parseRoutes(`export const ROUTES = { a: "/app/x" + "/y" };`), /non-string-literal|unparseable/);
  assert.throws(() => parseRoutes(`export const ROUTES = { a: "/app/x", b: OTHER };`), /non-string-literal/);
  assert.throws(() => parseRoutes(`export const ROUTES = { a };`), /string literal/); // shorthand
  assert.throws(() => parseRoutes(`const X = "/x"; export const ROUTES = { a: X };`), /non-string-literal/);
});

test("parseRoutes fails on unterminated string", () => {
  assert.throws(() => parseRoutes(`export const ROUTES = { a: "/app/x };`), /closing brace|non-string-literal|string literal/);
});

// ---------------------------------------------------------------------------
// findRouteLiterals
// ---------------------------------------------------------------------------

function literals(src) {
  return findRouteLiterals(tokenize(src));
}

test("counts expectAccessible with string-literal route", () => {
  assert.deepEqual(literals(`await expectAccessible(page, { route: "/app/student" });`), ["/app/student"]);
  assert.deepEqual(literals(`expectAccessible(page, { route: '/app/student' })`), ["/app/student"]);
  assert.deepEqual(literals(`await expectAccessible(page, { route: "/app/student", label: "x" });`), ["/app/student"]);
  assert.deepEqual(literals(`await expectAccessible(page, { label: "x", route: "/app/student" });`), ["/app/student"]);
  assert.deepEqual(literals(`await expectAccessible(page, { route: "/app/student" , });`), ["/app/student"]);
});

test("counts a call split across multiple lines", () => {
  assert.deepEqual(
    literals(`await expectAccessible(\n  page,\n  {\n    label: "x",\n    route: "/app/student",\n  },\n);`),
    ["/app/student"],
  );
});

test("ignores trailing slash, query string, and hash on the value", () => {
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/student/" })`), ["/app/student"]);
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/student?x=1" })`), ["/app/student"]);
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/student#frag" })`), ["/app/student"]);
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/instructor/present?class=c1" })`), ["/app/instructor/present"]);
});

test("matching is case-sensitive otherwise", () => {
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/Student" })`), ["/app/Student"]);
  assert.notDeepEqual(literals(`expectAccessible(page, { route: "/app/Student" })`), ["/app/student"]);
});

test("route-less calls do not count", () => {
  assert.deepEqual(literals(`await expectAccessible(page);`), []);
  assert.deepEqual(literals(`await expectAccessible(page, { label: "x" });`), []);
  assert.deepEqual(literals(`await expectAccessible(page, { label: "x", route });`), []); // shorthand
  assert.deepEqual(literals(`await expectAccessible(page, { route: notALiteral });`), []);
  assert.deepEqual(literals(`await expectAccessible(page, { route: "/app/x" + suffix });`), []);
  assert.deepEqual(literals(`await expectAccessible(page, { route: 123 });`), []);
  assert.deepEqual(literals(`await expectAccessible(page, { label: { route: "/app/student" } });`), []); // nested
});

test("calls inside // and /* */ comments do not count", () => {
  assert.deepEqual(literals(`// await expectAccessible(page, { route: "/app/student" });`), []);
  assert.deepEqual(literals(`/* await expectAccessible(page, { route: "/app/student" }); */`), []);
  assert.deepEqual(literals(`/*\n await expectAccessible(page, { route: "/app/student" });\n*/\nfoo();`), []);
  assert.deepEqual(literals(`x(); // expectAccessible(page, { route: "/app/student" })`), []);
  // a real call after a comment still counts
  assert.deepEqual(
    literals(`// expectAccessible(page, { route: "/nope" });\nawait expectAccessible(page, { route: "/app/student" });`),
    ["/app/student"],
  );
});

test("calls inside strings do not count", () => {
  assert.deepEqual(literals(`const s = "expectAccessible(page, { route: '/app/student' })";`), []);
  assert.deepEqual(literals("const s = `expectAccessible(page, { route: '/app/student' })`;"), []);
});

test("a call to a differently-named helper does not count", () => {
  assert.deepEqual(literals(`await expectAccessibleFoo(page, { route: "/app/student" });`), []);
  assert.deepEqual(literals(`await myExpectAccessible(page, { route: "/app/student" });`), []);
  assert.deepEqual(literals(`await expectAccessibleX(page, { route: "/app/student" });`), []);
});

test("a definition of expectAccessible does not count", () => {
  assert.deepEqual(literals(`async function expectAccessible(page, { route, label } = {}) {}`), []);
});

test("template literals do not count as string-literal route values", () => {
  assert.deepEqual(literals("await expectAccessible(page, { route: `/app/student` });"), []); // no-substitution template
  assert.deepEqual(literals("await expectAccessible(page, { route: `/app/${x}` });"), []);
  assert.deepEqual(literals('await expectAccessible(page, { route: `/app/${"/app/student"}` });'), []); // template, not a string literal
});

test("route matching no ROUTES entry is not an error at scan level", () => {
  // findRouteLiterals just extracts; filtering happens against ROUTES.
  assert.deepEqual(literals(`expectAccessible(page, { route: "/app/nowhere" })`), ["/app/nowhere"]);
});

// ---------------------------------------------------------------------------
// listSpecFiles
// ---------------------------------------------------------------------------

test("listSpecFiles finds *.spec.js and *.test.js recursively, excluding support/", () => {
  const root = tmpRepo();
  const tests = path.join(root, "e2e", "tests");
  writeSpec(root, "a.spec.js", "// a");
  writeSpec(root, "b.test.js", "// b");
  writeSpec(root, "c.js", "// c");
  writeSpec(root, "nested/d.spec.js", "// d");
  writeSpec(root, "support/e.spec.js", "// e", "e2e/tests");
  writeSpec(root, "support/axe.js", "// f", "e2e/tests");
  fs.writeFileSync(path.join(tests, "support", "g.test.js"), "// g");
  const files = listSpecFiles(tests).map((f) => path.relative(tests, f)).sort();
  assert.deepEqual(files, [path.join("nested", "d.spec.js"), "a.spec.js", "b.test.js"].sort());
});

// ---------------------------------------------------------------------------
// calls in e2e/tests/support/ do not count (end-to-end through checkAxeRouteCoverage)
// ---------------------------------------------------------------------------

test("a call only in e2e/tests/support/ does not count", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { x: "/app/x" };`);
  writeAllowlist(root, {});
  writeSpec(root, "support/helper.js", `expectAccessible(page, { route: "/app/x" });`, "e2e/tests");
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/x")));
});

// ---------------------------------------------------------------------------
// allowlist
// ---------------------------------------------------------------------------

test("loadAllowlist: {} ok; valid entry ok; rejects missing/unparseable/no-reason/stale", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  const file = path.join(root, "e2e", "axe-route-allowlist.json");
  fs.writeFileSync(file, "{}");
  assert.deepEqual(loadAllowlist(file, ["/app/a"]), []);
  fs.writeFileSync(file, JSON.stringify({ "/app/a": "redirect; no UI" }));
  assert.deepEqual(loadAllowlist(file, ["/app/a"]), [{ route: "/app/a", reason: "redirect; no UI" }]);
  // missing file
  assert.throws(() => loadAllowlist(path.join(root, "nope.json"), ["/app/a"]), /missing or unreadable/);
  // unparseable
  fs.writeFileSync(file, "{ not json");
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /unparseable/);
  // not an object
  fs.writeFileSync(file, "[]");
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /JSON object/);
  // missing/empty reason
  fs.writeFileSync(file, JSON.stringify({ "/app/a": "" }));
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /empty reason/);
  fs.writeFileSync(file, JSON.stringify({ "/app/a": "   " }));
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /empty reason/);
  fs.writeFileSync(file, JSON.stringify({ "/app/a": null }));
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /empty reason/);
  fs.writeFileSync(file, JSON.stringify({ "/app/a": 5 }));
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /empty reason/);
  // stale
  fs.writeFileSync(file, JSON.stringify({ "/app/zzz": "reason" }));
  assert.throws(() => loadAllowlist(file, ["/app/a"]), /not in.*ROUTES|stale/);
});

test("allowlisted route with no check passes; allowlisted route with a check passes", () => {
  // no check + allowlisted
  let root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeAllowlist(root, { "/app/a": "redirect only, no screen" });
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true, JSON.stringify(result, null, 2));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/a"));

  // check + allowlisted
  root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, { "/app/a": "belt and braces" });
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true);
  assert.ok(result.lines.some((l) => l === "ok /app/a"));
});

test("allowlist entry with missing/empty reason fails", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, { "/app/a": "" });
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes(ALLOWLIST_NAME) && f.includes("/app/a")));
});

test("allowlist entry naming a route not in ROUTES fails (stale)", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, { "/app/a": "x", "/app/gone": "y" });
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/gone")));
});

test("missing allowlist file fails; unparseable allowlist fails; {} does not", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  // no allowlist file
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("axe-route-allowlist.json")));
  // unparseable
  writeAllowlist(root, "{ nope");
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  // {}
  writeAllowlist(root, {});
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true);
});

// ---------------------------------------------------------------------------
// safe-fail on ROUTES problems
// ---------------------------------------------------------------------------

test("fails safe when routes.ts is missing", () => {
  const root = tmpRepo();
  writeAllowlist(root, {});
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.length >= 1);
});

test("fails safe when ROUTES is missing, unparseable, empty, or non-string-literal", () => {
  const cases = [
    `export const OTHER = {};`, // ROUTES missing
    `export const ROUTES = {`, // unparseable
    `export const ROUTES = {};`, // empty
    `export const ROUTES = { a: FOO };`, // non-string-literal
    `export const ROUTES = { a: 1 };`,
    `export const ROUTES = makeRoutes();`,
  ];
  for (const body of cases) {
    const root = tmpRepo();
    writeRoutes(root, body);
    writeAllowlist(root, {});
    writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
    const result = checkAxeRouteCoverage({ repoRoot: root });
    assert.equal(result.ok, false, `expected failure for: ${body}`);
    assert.ok(result.failures.length >= 1);
  }
});

test("adding an entry to ROUTES adds it to the check automatically", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, {});
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
  // add a route without a check
  writeRoutes(root, `export const ROUTES = { a: "/app/a", b: "/app/b" };`);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/b")));
  assert.ok(result.lines.some((l) => l === "ok /app/a"));
  // then cover it
  writeSpec(root, "b.spec.js", `expectAccessible(page, { route: "/app/b" });`);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

// ---------------------------------------------------------------------------
// output shape + failure message contents
// ---------------------------------------------------------------------------

test("prints every route with ok/FAIL/allowlisted status plus a summary", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a", b: "/app/b", c: "/app/c" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, { "/app/b": "redirect" });
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.ok(result.lines.some((l) => l === "ok /app/a"));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/b"));
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/c")));
  const summary = result.lines[result.lines.length - 1];
  assert.match(summary, /3 route\(s\)/);
  assert.match(summary, /1 ok/);
  assert.match(summary, /1 allowlisted/);
  assert.match(summary, /1 FAIL/);
  assert.equal(result.ok, false);
});

test("every uncovered-route failure is self-contained: names route, axe.js, expectAccessible, route form, allowlist, #136", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeAllowlist(root, {});
  const result = checkAxeRouteCoverage({ repoRoot: root });
  const msg = result.failures.find((f) => f.startsWith("FAIL /app/a"));
  assert.ok(msg, "route failure present");
  assert.ok(msg.includes("/app/a"));
  assert.ok(msg.includes("e2e/tests/support/axe.js"));
  assert.ok(msg.includes("expectAccessible"));
  assert.ok(msg.includes('route: "/app/a"'));
  assert.ok(msg.includes("e2e/axe-route-allowlist.json"));
  assert.ok(msg.includes("#136"));
});

test("uncovered routes are listed individually", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a", b: "/app/b", c: "/app/c" };`);
  writeAllowlist(root, {});
  const result = checkAxeRouteCoverage({ repoRoot: root });
  const failLines = result.lines.filter((l) => l.startsWith("FAIL /app/"));
  assert.equal(failLines.length, 3);
  assert.ok(failLines.some((l) => l.includes("/app/a")));
  assert.ok(failLines.some((l) => l.includes("/app/b")));
  assert.ok(failLines.some((l) => l.includes("/app/c")));
});

test("every failure names the route where a route is involved", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeAllowlist(root, { "/app/a": "" }); // empty reason + hmm, route covered? no spec...
  const result = checkAxeRouteCoverage({ repoRoot: root });
  // allowlist failure names route
  assert.ok(result.failures.some((f) => f.includes("/app/a")));
});

// ---------------------------------------------------------------------------
// fail->pass proof shape
// ---------------------------------------------------------------------------

test("fail when a route is added; pass once a spec calls expectAccessible with route; or allowlisted", () => {
  const root = standardRepo();
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);

  // add a route without a check -> FAIL naming it
  writeRoutes(root, ROUTES_SRC.replace(`student: "/app/student",`, `student: "/app/student",\n  extra: "/app/extra",`));
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/extra")));

  // add an e2e spec calling expectAccessible with route -> pass
  writeSpec(root, "c.spec.js", `await expectAccessible(page, { route: "/app/extra" });`);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

test("fail when an expectAccessible call for an existing route is removed; pass when restored", () => {
  const root = standardRepo();
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);

  const specPath = path.join(root, "e2e", "tests", "b.spec.js");
  const original = fs.readFileSync(specPath, "utf8");
  // remove the student call
  fs.writeFileSync(specPath, original.replace(`await expectAccessible(page, { route: "/app/student" });`, `// removed`));
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/student")));

  // restore
  fs.writeFileSync(specPath, original);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

// ---------------------------------------------------------------------------
// the current tree passes
// ---------------------------------------------------------------------------

test("current repository tree passes", () => {
  const result = checkAxeRouteCoverage();
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.ok(result.routes.length >= 5);
  for (const r of ["/app/sign-in", "/app/student", "/app/instructor", "/app/advisor"]) {
    assert.ok(result.routes.includes(r), `route ${r} present`);
  }
  // #165 seeds: existing checks marked with `state`
  assert.ok(result.lines.includes("ok /app/sign-in state=error"), result.lines.join("\n"));
  assert.ok(result.lines.includes("ok /app/instructor state=403"), result.lines.join("\n"));
});

// ---------------------------------------------------------------------------
// #165: `state` extraction (token level)
// ---------------------------------------------------------------------------

function calls(src) {
  return findAccessibleCalls(tokenize(src));
}

test("extractStateProperty: string-literal state, ordering, any order with route/label", () => {
  assert.deepEqual(calls(`expectAccessible(page, { route: "/app/x", state: "error" })`)[0],
    { route: "/app/x", hasState: true, state: "error" });
  assert.deepEqual(calls(`expectAccessible(page, { state: "error", route: "/app/x" })`)[0],
    { route: "/app/x", hasState: true, state: "error" });
  assert.deepEqual(calls(`expectAccessible(page, { label: "x", state: "error", route: "/app/x" })`)[0],
    { route: "/app/x", hasState: true, state: "error" });
  assert.deepEqual(calls(`expectAccessible(page, { route: "/app/x", state: "error", label: "x" })`)[0],
    { route: "/app/x", hasState: true, state: "error" });
  // single and double quotes
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: 'error' })`)[0].state, "error");
  // quoted key
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", "state": "error" })`)[0].state, "error");
});

test("state matching is case-sensitive, exact, no normalization", () => {
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: "ERROR" })`)[0].state, "ERROR");
  assert.notEqual(calls(`expectAccessible(page, { route: "/app/x", state: "ERROR" })`)[0].state, "error");
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: "error " })`)[0].state, "error ");
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: " error" })`)[0].state, " error");
  // no trailing-slash/query/hash normalization on state
  assert.notEqual(calls(`expectAccessible(page, { route: "/app/x", state: "error/" })`)[0].state, "error");
  assert.notEqual(calls(`expectAccessible(page, { route: "/app/x", state: "error?x=1" })`)[0].state, "error");
  assert.notEqual(calls(`expectAccessible(page, { route: "/app/x", state: "error#f" })`)[0].state, "error");
  // route still normalized as in #157
  assert.equal(calls(`expectAccessible(page, { route: "/app/x/", state: "error" })`)[0].route, "/app/x");
  assert.equal(calls(`expectAccessible(page, { route: "/app/x?y=1", state: "error" })`)[0].route, "/app/x");
});

test("multi-line calls count; comments do not", () => {
  assert.equal(
    calls(`await expectAccessible(\n  page,\n  {\n    route: "/app/x",\n    state: "error",\n    label: "x",\n  },\n);`)[0].state,
    "error",
  );
  assert.deepEqual(calls(`// expectAccessible(page, { route: "/app/x", state: "error" })`), []);
  assert.deepEqual(calls(`/* expectAccessible(page, { route: "/app/x", state: "error" }) */`), []);
  assert.deepEqual(calls(`/*\n expectAccessible(page, { route: "/app/x", state: "error" });\n*/`), []);
  assert.deepEqual(calls(`x(); // expectAccessible(page, { route: "/app/x", state: "error" })`), []);
  // inside a string
  assert.deepEqual(calls(`const s = "expectAccessible(page, { route: '/app/x', state: 'error' })";`), []);
  // real call after comment still counts
  assert.equal(
    calls(`// nope\nawait expectAccessible(page, { route: "/app/x", state: "error" });`)[0].state,
    "error",
  );
});

test("non-string-literal state does not count (template, identifier, number, expression, shorthand, spread)", () => {
  const nonliteral = [
    `expectAccessible(page, { route: "/app/x", state: \`error\` })`,       // template literal
    `expectAccessible(page, { route: "/app/x", state: \`er\${x}ror\` })`,  // template with substitution
    `expectAccessible(page, { route: "/app/x", state: myState })`,        // identifier
    `expectAccessible(page, { route: "/app/x", state: 403 })`,            // number
    `expectAccessible(page, { route: "/app/x", state: "err" + "or" })`,   // expression
    `expectAccessible(page, { route: "/app/x", state })`,                 // shorthand
    `expectAccessible(page, { route: "/app/x", ...state })`,               // spread
    `expectAccessible(page, { route: "/app/x", state: null })`,           // null
    `expectAccessible(page, { route: "/app/x", state: undefined })`,      // undefined
  ];
  for (const src of nonliteral) {
    const c = calls(src)[0];
    assert.equal(c.state, null, `state should not count: ${src}`);
    assert.equal(c.hasState, true, `hasState should be true: ${src}`);
  }
});

test("a call carrying any state does not provide the base check", () => {
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: "error" })`)[0].hasState, true);
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state })`)[0].hasState, true); // shorthand
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: nope })`)[0].hasState, true); // non-literal
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: 1 })`)[0].hasState, true);
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", state: null })`)[0].hasState, true);
  // `state` only inside a nested object / member access does not mark top-level state
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", ...{ state: "error" } })`)[0].state, null); // spread does not count
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", label: { state: "error" } })`)[0].hasState, false);
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", label: obj.state })`)[0].hasState, false);
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", label: "state" })`)[0].hasState, false);
  // a value named `state` for another key is not a `state` key
  assert.equal(calls(`expectAccessible(page, { route: "/app/x", label: state })`)[0].hasState, false);
});

test("state-only call (no route) does not count; unknown route / unknown state names are not an error", () => {
  // no route -> scanner yields call with route null; check ignores it
  const c = calls(`expectAccessible(page, { state: "error" })`)[0];
  assert.equal(c.route, null);
  assert.equal(c.state, "error");
  // at check level, state-only call does not cover anything
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": ["error"] });
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { state: "error" });
  `);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/a state=error")));
  // unknown state name on known route: not an error, and does not cover
  const root2 = tmpRepo();
  writeRoutes(root2, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root2, {});
  writeAllowlist(root2, {});
  writeSpec(root2, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: "whatever" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root2 }).ok, true);
  // state on route not in ROUTES: not an error
  const root3 = tmpRepo();
  writeRoutes(root3, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root3, {});
  writeAllowlist(root3, {});
  writeSpec(root3, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/nowhere", state: "error" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root3 }).ok, true);
});

test("non-string-literal route does not count even with a string-literal state", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": ["error"] });
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: someVar, state: "error" });
    expectAccessible(page, { route: \`/app/a\`, state: "error" });
    expectAccessible(page, { route: 1, state: "error" });
  `);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/a state=error")));
});

// ---------------------------------------------------------------------------
// #165: required-state file parsing (loadRequiredStates)
// ---------------------------------------------------------------------------

function reqFile(root) { return path.join(root, "e2e", REQUIRED_STATES_NAME); }

test("loadRequiredStates: {} valid; absent key; empty array; duplicates; stale; bad shapes", () => {
  const root = tmpRepo();
  const routes = ["/app/a", "/app/b"];
  // {}
  fs.writeFileSync(reqFile(root), "{}");
  assert.deepEqual(loadRequiredStates(reqFile(root), routes), new Map());
  // absent key == no extra states; empty array too; duplicates harmless
  fs.writeFileSync(reqFile(root), JSON.stringify({ "/app/a": [], "/app/b": ["error", "error", "empty"] }));
  const m = loadRequiredStates(reqFile(root), routes);
  assert.deepEqual(m.get("/app/a"), []);
  assert.deepEqual(m.get("/app/b"), ["error", "empty"]);
  // stale route key fails, names file + route
  fs.writeFileSync(reqFile(root), JSON.stringify({ "/app/zzz": ["error"] }));
  assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME) && e.message.includes("/app/zzz"));
  // non-array value fails
  for (const bad of [`"error"`, `"x"`, `1`, `null`, `{}`, `true`]) {
    fs.writeFileSync(reqFile(root), `{"/app/a": ${bad}}`);
    assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME) && e.message.includes("/app/a"), `value ${bad}`);
  }
  // non-string entry fails
  for (const bad of [`1`, `null`, `{}`, `true`, `["error", 2]`, `["error", null]`, `["error", []]`, `["error", {}]`]) {
    fs.writeFileSync(reqFile(root), `{"/app/a": ${bad}}`);
    assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME) && e.message.includes("/app/a"), `entries ${bad}`);
  }
  // empty-string entry fails
  fs.writeFileSync(reqFile(root), JSON.stringify({ "/app/a": [""] }));
  assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME) && e.message.includes("/app/a"));
  fs.writeFileSync(reqFile(root), JSON.stringify({ "/app/a": ["error", ""] }));
  assert.throws(() => loadRequiredStates(reqFile(root), routes), /empty-string|non-string/);
  // top-level not an object
  for (const bad of [`[]`, `"x"`, `1`, `null`, `true`]) {
    fs.writeFileSync(reqFile(root), bad);
    assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME));
  }
  // unparseable JSON fails
  fs.writeFileSync(reqFile(root), "{ not json");
  assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME) && /unparseable/.test(e.message));
  // missing file fails
  fs.unlinkSync(reqFile(root));
  assert.throws(() => loadRequiredStates(reqFile(root), routes), (e) => e.message.includes(REQUIRED_STATES_NAME));
});

test("required-state file failures fail the whole check naming the file", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeAllowlist(root, {});
  // missing
  fs.unlinkSync(reqFile(root));
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes(REQUIRED_STATES_NAME)));
  // unparseable
  writeRequiredStates(root, "{ nope");
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes(REQUIRED_STATES_NAME)));
  // {} restores
  writeRequiredStates(root, {});
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

// ---------------------------------------------------------------------------
// #165: required-state coverage (base + state combinations)
// ---------------------------------------------------------------------------

function stateRepo(states, specBody) {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": states });
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", specBody);
  return root;
}

test("a required state is covered only by route + string-literal matching state; base is still required", () => {
  // base only, no state check -> FAIL state
  let root = stateRepo(["error"], `expectAccessible(page, { route: "/app/a" });`);
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/a state=error")));
  assert.ok(!result.failures.some((f) => f.startsWith("FAIL /app/a:")));
  assert.ok(result.lines.some((l) => l === "FAIL /app/a state=error"));
  // state only, no base -> FAIL route + state covered
  root = stateRepo(["error"], `expectAccessible(page, { route: "/app/a", state: "error" });`);
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("FAIL /app/a:")));
  assert.ok(result.lines.some((l) => l === "ok /app/a state=error"));
  assert.ok(!result.failures.some((f) => f.includes("/app/a state=error")));
  // base + matching state -> ok
  root = stateRepo(["error"], `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: "error" });
  `);
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.ok(result.lines.some((l) => l === "ok /app/a"));
  assert.ok(result.lines.some((l) => l === "ok /app/a state=error"));
  // a call with state does NOT provide base
  root = stateRepo([], `expectAccessible(page, { route: "/app/a", state: "error" });`);
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.startsWith("FAIL /app/a:")));
});

test("state matching case sensitivity and no normalization end-to-end", () => {
  const spec = (state) => `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: ${JSON.stringify(state)} });
  `;
  // wrong case fails
  assert.equal(checkAxeRouteCoverage({ repoRoot: stateRepo(["error"], spec("ERROR")) }).ok, false);
  // extra whitespace fails
  assert.equal(checkAxeRouteCoverage({ repoRoot: stateRepo(["error"], spec(" error")) }).ok, false);
  // trailing slash / query / hash on state fail
  assert.equal(checkAxeRouteCoverage({ repoRoot: stateRepo(["error"], spec("error/")) }).ok, false);
  assert.equal(checkAxeRouteCoverage({ repoRoot: stateRepo(["error"], spec("error?x=1")) }).ok, false);
  assert.equal(checkAxeRouteCoverage({ repoRoot: stateRepo(["error"], spec("error#f")) }).ok, false);
  // route normalization still applies to route
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": ["error"] });
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `
    expectAccessible(page, { route: "/app/a/" });
    expectAccessible(page, { route: "/app/a?x=1", state: "error" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

test("non-string-literal state does not cover a required state", () => {
  const variants = [
    `state: \`error\``, `state: ERR`, `state: 403`, `state: "err" + "or"`, `state`, `...rest`, `state: null`,
  ];
  for (const v of variants) {
    const root = stateRepo(["error"], `
      expectAccessible(page, { route: "/app/a" });
      expectAccessible(page, { route: "/app/a", ${v} });
    `);
    const result = checkAxeRouteCoverage({ repoRoot: root });
    assert.equal(result.ok, false, `variant ${v}`);
    assert.ok(result.failures.some((f) => f.includes("/app/a state=error")), `variant ${v}`);
  }
});

test("state in comments or strings does not count; multi-line counts; unknown states not error; *.test.js counts; support/ excluded", () => {
  // comment + string occurrences don't count
  let root = stateRepo(["error"], `
    expectAccessible(page, { route: "/app/a" });
    // expectAccessible(page, { route: "/app/a", state: "error" });
    /* expectAccessible(page, { route: "/app/a", state: "error" }) */
    const s = "expectAccessible(page, { route: '/app/a', state: 'error' })";
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
  // multi-line counts
  root = stateRepo(["error"], `
    expectAccessible(page, { route: "/app/a" });
    await expectAccessible(
      page,
      {
        route: "/app/a",
        label: "x",
        state: "error",
      },
    );
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
  // call in e2e/tests/support/ does not count
  root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": ["error"] });
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeSpec(root, "support/extra.spec.js", `expectAccessible(page, { route: "/app/a", state: "error" });`, "e2e/tests");
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
  // *.test.js (not just *.spec.js) counts
  root = stateRepo(["error"], `x`);
  fs.writeFileSync(path.join(root, "e2e", "tests", "a.spec.js"), `expectAccessible(page, { route: "/app/a" });`);
  fs.writeFileSync(path.join(root, "e2e", "tests", "b.test.js"), `expectAccessible(page, { route: "/app/a", state: "error" });`);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

test("unknown helper names and a definition of expectAccessible do not count", () => {
  let root = stateRepo(["error"], `
    expectAccessible(page, { route: "/app/a" });
    expectAccessibleFoo(page, { route: "/app/a", state: "error" });
    myExpectAccessible(page, { route: "/app/a", state: "error" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
  // a definition in a spec does not count
  root = stateRepo(["error"], `
    async function expectAccessible(page, { route, label, state } = {}) {}
    expectAccessible(page, { route: "/app/a" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
});

test("absent key and empty array both mean no extra states; state on such a route is not an error", () => {
  // absent key
  let root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, {});
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: "error" });
  `);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
  // empty array
  root = stateRepo([], `expectAccessible(page, { route: "/app/a" });`);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

test("duplicate state names in required list are harmless", () => {
  const root = stateRepo(["error", "error", "empty", "empty"], `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: "error" });
    expectAccessible(page, { route: "/app/a", state: "empty" });
  `);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.equal(result.lines.filter((l) => l === "ok /app/a state=error").length, 1);
});

// ---------------------------------------------------------------------------
// #165: allowlist interaction
// ---------------------------------------------------------------------------

test("allowlisted route needs no checks regardless of required-state list; both files may list a route", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeRequiredStates(root, { "/app/a": ["error", "empty", "403", "loading"] });
  writeAllowlist(root, { "/app/a": "no screen rendered here" });
  // no specs at all
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/a"));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/a state=error"));
  // allowlist rules unchanged: empty reason still fails; stale still fails
  writeAllowlist(root, { "/app/a": "" });
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
  writeAllowlist(root, { "/app/zzz": "x", "/app/a": "y" });
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, false);
});

// ---------------------------------------------------------------------------
// #165: failure message contents + per-route output
// ---------------------------------------------------------------------------

test("state failure names route + state; message has axe.js, suggested form, files, #136", () => {
  const root = stateRepo(["error"], `expectAccessible(page, { route: "/app/a" });`);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  const msg = result.failures.find((f) => f.startsWith("FAIL /app/a state=error"));
  assert.ok(msg, `state failure present: ${JSON.stringify(result.failures, null, 2)}`);
  assert.ok(msg.includes("FAIL /app/a state=error"));
  assert.ok(msg.includes("e2e/tests/support/axe.js"));
  assert.ok(msg.includes("expectAccessible"));
  // suggested form
  assert.ok(msg.includes(`await expectAccessible(page, { route: "/app/a", state: "error", label: "..." });`));
  assert.ok(msg.includes("e2e/axe-route-required-states.json"));
  assert.ok(msg.includes("e2e/axe-route-allowlist.json"));
  assert.ok(msg.includes("#136"));
});

test("base failure message unchanged in shape; points at required-states file too", () => {
  const root = stateRepo(["error"], ``);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  const msg = result.failures.find((f) => f.startsWith("FAIL /app/a:"));
  assert.ok(msg);
  assert.ok(msg.includes("e2e/tests/support/axe.js"));
  assert.ok(msg.includes("expectAccessible"));
  assert.ok(msg.includes('route: "/app/a"'));
  assert.ok(msg.includes("e2e/axe-route-allowlist.json"));
  assert.ok(msg.includes("e2e/axe-route-required-states.json"));
  assert.ok(msg.includes("#136"));
  // uncovered routes and uncovered states listed individually
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/a")));
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/a state=error")));
});

test("CLI prints everything on stdout: FAIL route+state, axe.js, suggested form, both JSON files, #136", () => {
  const { spawnSync } = require("node:child_process");
  const root = stateRepo(["error"], `expectAccessible(page, { route: "/app/a" });`);
  // relocate the script inside the tmp repo (it resolves repoRoot from its own location)
  const scriptsDir = path.join(root, "e2e", "scripts");
  fs.mkdirSync(scriptsDir, { recursive: true });
  const script = path.join(scriptsDir, "check-axe-routes.js");
  fs.copyFileSync(path.join(__dirname, "check-axe-routes.js"), script);
  const res = spawnSync(process.execPath, [script], { encoding: "utf8" });
  assert.notEqual(res.status, 0);
  const out = res.stdout || "";
  // per-route summary + individual failure on stdout
  assert.ok(out.includes("FAIL /app/a state=error"), out);
  assert.ok(out.includes("FAIL /app/a"), out);
  // names axe.js + expectAccessible + suggested form + both files + #136
  assert.ok(out.includes("e2e/tests/support/axe.js"), out);
  assert.ok(out.includes("expectAccessible"), out);
  assert.ok(out.includes('await expectAccessible(page, { route: "<route>", state: "<state>", label: "..." });'), out);
  assert.ok(out.includes("e2e/axe-route-required-states.json"), out);
  assert.ok(out.includes("e2e/axe-route-allowlist.json"), out);
  assert.ok(out.includes("#136"), out);
});

test("per-route summary shows route status + states' status + totals line; output ordering", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a", b: "/app/b", c: "/app/c" };`);
  writeRequiredStates(root, { "/app/a": ["error", "empty"], "/app/b": ["403"] });
  writeAllowlist(root, { "/app/b": "nope" });
  writeSpec(root, "a.spec.js", `
    expectAccessible(page, { route: "/app/a" });
    expectAccessible(page, { route: "/app/a", state: "error" });
  `);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  // route statuses
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/a")));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/b"));
  assert.ok(result.lines.some((l) => l.startsWith("FAIL /app/c")));
  // state statuses
  assert.ok(result.lines.some((l) => l === "ok /app/a state=error"));
  assert.ok(result.lines.some((l) => l === "FAIL /app/a state=empty"));
  assert.ok(result.lines.some((l) => l === "allowlisted /app/b state=403"));
  // totals line last
  const summary = result.lines[result.lines.length - 1];
  assert.match(summary, /3 route\(s\)/);
  assert.match(summary, /1 allowlisted/);
  assert.match(summary, /required state\(s\)/);
});

// ---------------------------------------------------------------------------
// #165: fail -> pass proof shape
// ---------------------------------------------------------------------------

test("fail->pass: add a required state with no matching check, then add the check (or remove the state)", () => {
  const root = tmpRepo();
  writeRoutes(root, `export const ROUTES = { a: "/app/a" };`);
  writeAllowlist(root, {});
  writeSpec(root, "a.spec.js", `expectAccessible(page, { route: "/app/a" });`);
  writeRequiredStates(root, {});
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);

  // add "error" to required list with no matching check -> FAIL naming route + state
  writeRequiredStates(root, { "/app/a": ["error"] });
  let result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("FAIL /app/a state=error")));

  // add matching e2e check -> pass
  fs.appendFileSync(path.join(root, "e2e", "tests", "a.spec.js"),
    `\ntest("error", async ({ page }) => { await expectAccessible(page, { route: "/app/a", state: "error" }); });`);
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));

  // remove the matching check -> FAIL; restore -> pass
  const specPath = path.join(root, "e2e", "tests", "a.spec.js");
  const original = fs.readFileSync(specPath, "utf8");
  fs.writeFileSync(specPath, `expectAccessible(page, { route: "/app/a" });`);
  result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("FAIL /app/a state=error")));
  fs.writeFileSync(specPath, original);
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);

  // or remove the state from the required list -> pass
  fs.writeFileSync(specPath, `expectAccessible(page, { route: "/app/a" });`);
  writeRequiredStates(root, {});
  assert.equal(checkAxeRouteCoverage({ repoRoot: root }).ok, true);
});

test("a required state named for a route whose app does not render that state still fails until a check exists", () => {
  const root = stateRepo(["loading"], `expectAccessible(page, { route: "/app/a" });`);
  const result = checkAxeRouteCoverage({ repoRoot: root });
  assert.equal(result.ok, false);
  assert.ok(result.failures.some((f) => f.includes("/app/a state=loading")));
});

test("`goto` (literal, false, or an expression) beside `route` and `state` does not change matching", () => {
  const found = calls(`
    expectAccessible(page, { route: "/app/x", state: "error", goto: false, label: "x" });
    expectAccessible(page, { goto: supportPath("s01", { classId: "c" }), route: "/app/y/:id", state: "open" });
    expectAccessible(page, { route: "/app/z", goto: "/app/z?x=1" });
  `);
  assert.deepEqual(found, [
    { route: "/app/x", hasState: true, state: "error" },
    { route: "/app/y/:id", hasState: true, state: "open" },
    { route: "/app/z", hasState: false, state: null },
  ]);
});
