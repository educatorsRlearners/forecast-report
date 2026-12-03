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
  listSpecFiles,
  loadAllowlist,
} = require("./check-axe-routes");

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const ALLOWLIST_NAME = "axe-route-allowlist.json";

function tmpRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "axe-routes-"));
  fs.mkdirSync(path.join(root, "frontend", "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "e2e", "tests", "support"), { recursive: true });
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
  for (const r of ["/app/sign-in", "/app/student", "/app/instructor", "/app/instructor/present", "/app/advisor"]) {
    assert.ok(result.routes.includes(r), `route ${r} present`);
  }
});
