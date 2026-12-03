"use strict";

// Route-coverage guard for accessibility checks (#136, #157).
//
// Reads every client route from the ROUTES object in frontend/src/routes.ts
// (read, never modified) and verifies that at least one e2e spec calls
// `expectAccessible` (the helper exported by e2e/tests/support/axe.js) with a
// string-literal `route:` equal to that route. A matching trailing slash and
// an optional query string or hash on the call's value are ignored; matching
// is case-sensitive otherwise. A route with no check can be excused in
// e2e/axe-route-allowlist.json (route -> non-empty reason).
//
// Calls inside // or /* */ comments, calls without a `route`, calls in
// e2e/tests/support/, and calls with a route matching no ROUTES entry do not
// count. A missing, unparseable, or empty ROUTES, a value that is not a
// string literal, a missing or unparseable allowlist, an allowlist entry
// without a non-empty reason, or an allowlist entry naming a route not in
// ROUTES all fail the check rather than silently passing.
//
// Runs standalone with no Docker and no browser:
//   cd e2e && npm run check-axe-routes
// Exit 0 when every route is covered or allowlisted; non-zero otherwise.

const fs = require("node:fs");
const path = require("node:path");

const HELPER_NAME = "expectAccessible";
const AXE_HELPER_PATH = "e2e/tests/support/axe.js";
const ALLOWLIST_PATH = "e2e/axe-route-allowlist.json";
const ROUTES_PATH = "frontend/src/routes.ts";
const ROUTES_EXPORT = "ROUTES";
const ISSUE = "#136";

// ---------------------------------------------------------------------------
// Small tokenizer for the JavaScript/TypeScript subset we need to scan.
// Produces { type, value } tokens; drops comments; keeps string contents as a
// single token so `expectAccessible` inside a string or comment never matches.
// Types: ident | string | template | number | regex | punct. Template-literal
// parts are dropped, but expressions inside ${...} are tokenized in place.
// ---------------------------------------------------------------------------

const IDENT_START = /[A-Za-z_$]/;
const IDENT_PART = /[A-Za-z0-9_$]/;
const DIGIT = /[0-9]/;
const REGEX_ALLOWED_AFTER_KEYWORD = new Set([
  "return", "typeof", "instanceof", "in", "of", "new", "delete", "void",
  "do", "else", "case", "throw", "yield", "await", "in", "of",
]);

function readString(source, i, end, quote) {
  let value = "";
  let j = i + 1;
  while (j < end) {
    const c = source[j];
    if (c === quote) return { value, end: j + 1, terminated: true };
    if (c === "\n" || c === "\r") return { value, end: j, terminated: false };
    if (c === "\\") {
      const e = source[j + 1];
      if (e === undefined) break;
      if (e === "\n") { j += 2; continue; } // line continuation
      if (e === "\r") { j += source[j + 2] === "\n" ? 3 : 2; continue; }
      if (e === "n") { value += "\n"; j += 2; continue; }
      if (e === "t") { value += "\t"; j += 2; continue; }
      if (e === "r") { value += "\r"; j += 2; continue; }
      if (e === "b") { value += "\b"; j += 2; continue; }
      if (e === "f") { value += "\f"; j += 2; continue; }
      if (e === "v") { value += "\v"; j += 2; continue; }
      if (e === "0" && !DIGIT.test(source[j + 2] || "")) { value += "\0"; j += 2; continue; }
      if (e === "x") {
        const hex = source.slice(j + 2, j + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) { value += String.fromCharCode(parseInt(hex, 16)); j += 4; continue; }
        value += "x"; j += 2; continue;
      }
      if (e === "u") {
        if (source[j + 2] === "{") {
          const close = source.indexOf("}", j + 3);
          if (close !== -1) {
            const hex = source.slice(j + 3, close);
            if (/^[0-9a-fA-F]+$/.test(hex)) { value += String.fromCodePoint(parseInt(hex, 16)); j = close + 1; continue; }
          }
          value += "u"; j += 2; continue;
        }
        const hex = source.slice(j + 2, j + 6);
        if (/^[0-9a-fA-F]{4}$/.test(hex)) { value += String.fromCharCode(parseInt(hex, 16)); j += 6; continue; }
        value += "u"; j += 2; continue;
      }
      value += e; j += 2; continue; // \' \" \\ \` \/ and anything else -> literal char
    }
    value += c;
    j++;
  }
  return { value, end, terminated: false };
}

// source[i] is a backtick. Skip a template literal without emitting tokens,
// used while matching ${...} inside nested templates.
function skipTemplate(source, i, end) {
  let j = i + 1;
  while (j < end) {
    const c = source[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "`") return j + 1;
    if (c === "$" && source[j + 1] === "{") { j = findTemplateExprEnd(source, j + 2, end) + 1; continue; }
    j++;
  }
  return end;
}

// source[start] is just past "${". Find the matching "}" (nesting strings,
// comments, templates, and braces inside the expression).
function findTemplateExprEnd(source, start, end) {
  let depth = 1;
  let i = start;
  while (i < end) {
    const c = source[i];
    if (c === "'" || c === '"') { i = readString(source, i, end, c).end; continue; }
    if (c === "`") { i = skipTemplate(source, i, end); continue; }
    if (c === "/" && source[i + 1] === "/") { while (i < end && source[i] !== "\n") i++; continue; }
    if (c === "/" && source[i + 1] === "*") {
      let j = i + 2;
      while (j < end && !(source[j] === "*" && source[j + 1] === "/")) j++;
      i = Math.min(end, j + 2);
      continue;
    }
    if (c === "{") { depth++; i++; continue; }
    if (c === "}") { depth--; if (depth === 0) return i; i++; continue; }
    i++;
  }
  return end;
}

// source[i] is a backtick. Tokenize any ${...} expressions into `tokens`;
// template text itself emits nothing. Returns index just past the template.
function readTemplate(source, i, end, tokens) {
  // A template literal is NOT a string literal: emit markers around it, and
  // tokenize any ${...} expression inside in place. (Template text itself is
  // dropped.) Calls inside ${...} still count; values read from a template
  // never count as string-literal values.
  tokens.push({ type: "templateStart", value: "" });
  let j = i + 1;
  while (j < end) {
    const c = source[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "`") { tokens.push({ type: "templateEnd", value: "" }); return j + 1; }
    if (c === "$" && source[j + 1] === "{") {
      const exprEnd = findTemplateExprEnd(source, j + 2, end);
      tokenizeRange(source, j + 2, exprEnd, tokens);
      j = exprEnd + 1;
      continue;
    }
    j++;
  }
  tokens.push({ type: "templateEnd", value: "" });
  return end;
}

function readRegex(source, i, end) {
  // source[i] is "/". Return index just past the regex (and flags).
  let j = i + 1;
  let inClass = false;
  while (j < end) {
    const c = source[j];
    if (c === "\\") { j += 2; continue; }
    if (c === "[") inClass = true;
    else if (c === "]") inClass = false;
    else if (c === "/" && !inClass) {
      j++;
      while (j < end && IDENT_PART.test(source[j])) j++; // flags
      return j;
    } else if (c === "\n") return j; // unterminated; bail
    j++;
  }
  return end;
}

function regexAllowed(tokens) {
  const t = tokens[tokens.length - 1];
  if (!t) return true;
  if (t.type === "ident") return REGEX_ALLOWED_AFTER_KEYWORD.has(t.value);
  if (t.type === "punct") return t.value !== ")" && t.value !== "]" && t.value !== "}";
  return false; // number, string, template, regex
}

function tokenizeRange(source, start, end, tokens) {
  let i = start;
  while (i < end) {
    const c = source[i];
    // whitespace
    if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\v" || c === "\f" || c === " ") { i++; continue; }
    // comments
    if (c === "/" && source[i + 1] === "/") {
      let j = i + 2;
      while (j < end && source[j] !== "\n" && source[j] !== "\r") j++;
      i = j;
      continue;
    }
    if (c === "/" && source[i + 1] === "*") {
      let j = i + 2;
      while (j < end && !(source[j] === "*" && source[j + 1] === "/")) j++;
      i = Math.min(end, j + 2);
      continue;
    }
    // strings
    if (c === "'" || c === '"') {
      const r = readString(source, i, end, c);
      tokens.push({ type: "string", value: r.value, terminated: r.terminated });
      i = r.end;
      continue;
    }
    // template literal
    if (c === "`") { i = readTemplate(source, i, end, tokens); continue; }
    // regex literal
    if (c === "/" && regexAllowed(tokens)) { i = readRegex(source, i, end); tokens.push({ type: "regex", value: "" }); continue; }
    // number
    if (DIGIT.test(c) || (c === "." && DIGIT.test(source[i + 1] || ""))) {
      let j = i + 1;
      while (j < end && /[A-Za-z0-9_.]/.test(source[j])) j++; // permissive; we never inspect numbers
      tokens.push({ type: "number", value: source.slice(i, j) });
      i = j;
      continue;
    }
    // identifier / keyword
    if (IDENT_START.test(c)) {
      let j = i + 1;
      while (j < end && IDENT_PART.test(source[j])) j++;
      tokens.push({ type: "ident", value: source.slice(i, j) });
      i = j;
      continue;
    }
    // punctuation
    tokens.push({ type: "punct", value: c });
    i++;
  }
  return tokens;
}

function tokenize(source) {
  return tokenizeRange(source, 0, source.length, []);
}

// ---------------------------------------------------------------------------
// Balanced-structure helpers over a token array.
// ---------------------------------------------------------------------------

function matchParen(tokens, openIdx) {
  let depth = 0;
  for (let k = openIdx; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== "punct") continue;
    if (t.value === "(") depth++;
    else if (t.value === ")") { depth--; if (depth === 0) return k; }
  }
  return -1;
}

function matchBrace(tokens, openIdx) {
  let depth = 0;
  for (let k = openIdx; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== "punct") continue;
    if (t.value === "{") depth++;
    else if (t.value === "}") { depth--; if (depth === 0) return k; }
  }
  return -1;
}

// Split tokens in [start, end) at top-level commas.
function splitTopLevel(tokens, start, end) {
  const parts = [];
  let depth = 0;
  let current = [];
  for (let k = start; k < end; k++) {
    const t = tokens[k];
    if (t.type === "punct") {
      if (t.value === "(" || t.value === "{" || t.value === "[") depth++;
      else if (t.value === ")" || t.value === "}" || t.value === "]") depth--;
      else if (t.value === "," && depth === 0) { parts.push(current); current = []; continue; }
    }
    current.push(t);
  }
  if (current.length > 0) parts.push(current);
  return parts;
}

// ---------------------------------------------------------------------------
// Route value normalization: ignore a trailing slash and an optional query
// string or hash; otherwise case-sensitive.
// ---------------------------------------------------------------------------

function normalizeRouteValue(value) {
  let s = value;
  const cut = s.search(/[?#]/);
  if (cut !== -1) s = s.slice(0, cut);
  s = s.replace(/\/+$/, "");
  return s === "" ? "/" : s;
}

// ---------------------------------------------------------------------------
// Find expectAccessible calls in a token stream and extract any string-literal
// `route` property from a top-level property of an object-literal argument.
// ---------------------------------------------------------------------------

function isPunct(t, v) { return t && t.type === "punct" && t.value === v; }

// Inside object-literal tokens (excluding outer braces), find a top-level
// `route` property whose value is a string literal. JS duplicate keys: last
// wins. Returns the raw string, or null when absent or not a string literal.
function extractRouteProperty(inner) {
  let result = null;
  let depth = 0;
  for (let k = 0; k < inner.length; k++) {
    const t = inner[k];
    if (t.type === "punct") {
      if (t.value === "(" || t.value === "{" || t.value === "[") { depth++; continue; }
      if (t.value === ")" || t.value === "}" || t.value === "]") { depth--; continue; }
    }
    if (depth !== 0) continue;
    const isRouteKey =
      (t.type === "ident" && t.value === "route") ||
      (t.type === "string" && t.value === "route");
    if (!isRouteKey) continue;
    const next = inner[k + 1];
    if (!isPunct(next, ":")) { result = null; continue; } // shorthand or default -> not a literal
    const val = inner[k + 2];
    const after = inner[k + 3];
    const literalValue =
      val && val.type === "string" && val.terminated !== false &&
      (after === undefined || isPunct(after, ","));
    result = literalValue ? val.value : null;
  }
  return result;
}

function findRouteLiterals(tokens) {
  const found = []; // normalized route values
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type !== "ident" || t.value !== HELPER_NAME) continue;
    const prev = tokens[k - 1];
    if (prev && prev.type === "ident" && prev.value === "function") continue; // definition, not a call
    if (!isPunct(tokens[k + 1], "(")) continue;
    const close = matchParen(tokens, k + 1);
    if (close === -1) continue;
    const args = splitTopLevel(tokens, k + 2, close);
    for (const arg of args) {
      if (arg.length === 0 || !isPunct(arg[0], "{")) continue;
      const braceClose = matchBrace(arg, 0);
      if (braceClose === -1) continue;
      const route = extractRouteProperty(arg.slice(1, braceClose));
      if (route !== null) found.push(normalizeRouteValue(route));
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Parse ROUTES from frontend/src/routes.ts.
// ---------------------------------------------------------------------------

function parseRoutes(source) {
  const tokens = tokenize(source);
  let idx = -1;
  for (let k = 0; k < tokens.length; k++) {
    if (tokens[k].type === "ident" && tokens[k].value === ROUTES_EXPORT) { idx = k; break; }
  }
  if (idx === -1) throw new Error(`${ROUTES_EXPORT} not found in ${ROUTES_PATH}`);

  // `ROUTES` `=` `{` ...
  let k = idx + 1;
  if (!isPunct(tokens[k], "=")) throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} is not an object literal assignment`);
  k++;
  if (!isPunct(tokens[k], "{")) throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} is not an object literal`);
  const close = matchBrace(tokens, k);
  if (close === -1) throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} has no closing brace`);

  const entries = splitTopLevel(tokens, k + 1, close);
  // An empty object yields no entries.
  const routes = [];
  const seen = new Set();
  for (const entry of entries) {
    // key : string-literal
    if (entry.length === 0) throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} has an empty entry (unparseable)`);
    let keyToken = entry[0];
    if (keyToken.type === "string" && keyToken.terminated !== false) keyToken = { type: "ident", value: keyToken.value };
    if (keyToken.type !== "ident") throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} has an unparseable key`);
    if (!isPunct(entry[1], ":")) throw new Error(`${ROUTES_EXPORT}.${keyToken.value} in ${ROUTES_PATH} is not a key/value pair with a string literal`);
    const value = entry[2];
    if (!value || value.type !== "string" || value.terminated === false) {
      throw new Error(`${ROUTES_EXPORT}.${keyToken.value} in ${ROUTES_PATH} has a non-string-literal value; every route value must be a string literal`);
    }
    // allow a trailing `as const` on an individual string-literal value
    const rest = entry.slice(3);
    const restOk =
      rest.length === 0 ||
      (rest.length === 2 && rest[0].type === "ident" && rest[0].value === "as" && rest[1].type === "ident" && rest[1].value === "const");
    if (!restOk) throw new Error(`${ROUTES_EXPORT}.${keyToken.value} in ${ROUTES_PATH} has unparseable content after its value`);
    const route = normalizeRouteValue(value.value);
    if (!seen.has(route)) { seen.add(route); routes.push(route); }
  }
  if (routes.length === 0) throw new Error(`${ROUTES_EXPORT} in ${ROUTES_PATH} is empty; at least one route is required`);
  return routes;
}

// ---------------------------------------------------------------------------
// Allowlist.
// ---------------------------------------------------------------------------

function loadAllowlist(file, routes) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    throw new Error(`allowlist ${ALLOWLIST_PATH} is missing or unreadable (${err.message}); create it ({} when empty)`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`allowlist ${ALLOWLIST_PATH} is unparseable JSON: ${err.message}`);
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`allowlist ${ALLOWLIST_PATH} must be a JSON object mapping route -> non-empty reason ({} when empty)`);
  }
  const known = new Set(routes);
  const entries = []; // { route, reason }
  for (const [route, reason] of Object.entries(parsed)) {
    const key = normalizeRouteValue(route);
    if (typeof reason !== "string" || reason.trim() === "") {
      throw new Error(`allowlist entry "${route}" in ${ALLOWLIST_PATH} has a missing or empty reason; every allowlisted route needs a non-empty reason`);
    }
    if (!known.has(key)) {
      throw new Error(`allowlist entry "${route}" in ${ALLOWLIST_PATH} names a route not in ${ROUTES_PATH} ${ROUTES_EXPORT}; remove the stale entry`);
    }
    entries.push({ route: key, reason });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Spec discovery.
// ---------------------------------------------------------------------------

function listSpecFiles(testsDir) {
  const out = [];
  const supportDir = path.join(testsDir, "support");
  function walk(dir) {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (full === supportDir) continue; // calls in e2e/tests/support/ do not count
        walk(full);
      } else if (e.isFile() && (e.name.endsWith(".spec.js") || e.name.endsWith(".test.js"))) {
        out.push(full);
      }
    }
  }
  walk(testsDir);
  return out;
}

// ---------------------------------------------------------------------------
// Main check.
// ---------------------------------------------------------------------------

function guidanceFor(route) {
  return (
    `Add a call in an e2e spec (e2e/tests/**/*.spec.js or *.test.js, not e2e/tests/support/): ` +
    `await ${HELPER_NAME}(page, { route: "${route}" }); ` +
    `${HELPER_NAME} is exported by ${AXE_HELPER_PATH}. ` +
    `Or allowlist "${route}" in ${ALLOWLIST_PATH} with a non-empty reason. ` +
    `See ${ISSUE}.`
  );
}

function checkAxeRouteCoverage(options = {}) {
  const repoRoot = options.repoRoot || path.resolve(__dirname, "..", "..");
  const e2eDir = options.e2eDir || path.join(repoRoot, "e2e");
  const routesPath = options.routesPath || path.join(repoRoot, ROUTES_PATH);
  const testsDir = options.testsDir || path.join(e2eDir, "tests");
  const allowlistPath = options.allowlistPath || path.join(e2eDir, "axe-route-allowlist.json");

  const result = { ok: false, routes: [], lines: [], failures: [] };

  // --- routes (safe-fail) ---
  let routes;
  try {
    routes = parseRoutes(fs.readFileSync(routesPath, "utf8"));
  } catch (err) {
    const message =
      `FAIL ${ROUTES_PATH}: ${err.message}. ` +
      `Every client route in ${ROUTES_PATH} ${ROUTES_EXPORT} needs an axe check via ${HELPER_NAME} (${AXE_HELPER_PATH}) or an allowlist entry in ${ALLOWLIST_PATH}; see ${ISSUE}.`;
    result.failures.push(message);
    result.lines.push(message);
    return result;
  }
  result.routes = routes;

  // --- allowlist (safe-fail) ---
  let allowlist = [];
  try {
    allowlist = loadAllowlist(allowlistPath, routes);
  } catch (err) {
    result.failures.push(`FAIL ${ALLOWLIST_PATH}: ${err.message}`);
  }

  // --- coverage scan ---
  const covered = new Set();
  try {
    for (const file of listSpecFiles(testsDir)) {
      let source;
      try { source = fs.readFileSync(file, "utf8"); } catch { continue; }
      for (const route of findRouteLiterals(tokenize(source))) covered.add(route);
    }
  } catch (err) {
    result.failures.push(`FAIL scanning e2e specs in ${testsDir}: ${err.message}`);
  }

  const allowed = new Set(allowlist.map((e) => e.route));
  let okCount = 0;
  let allowCount = 0;
  let failCount = 0;

  for (const route of routes) {
    if (covered.has(route)) {
      okCount++;
      result.lines.push(`ok ${route}`);
    } else if (allowed.has(route)) {
      allowCount++;
      result.lines.push(`allowlisted ${route}`);
    } else {
      failCount++;
      const message =
        `FAIL ${route}: no e2e spec calls ${HELPER_NAME} with route: "${route}" and it is not allowlisted. ` +
        guidanceFor(route);
      result.failures.push(message);
      result.lines.push(message);
    }
  }

  // re-emit non-route failures after route lines for readability
  const otherFailures = result.failures.filter((f) => !f.startsWith("FAIL /"));
  for (const f of otherFailures) result.lines.push(f);

  result.lines.push(
    `${routes.length} route(s): ${okCount} ok, ${allowCount} allowlisted, ${failCount} FAIL` +
    (otherFailures.length ? `, ${otherFailures.length} other failure(s)` : ""),
  );

  result.ok = result.failures.length === 0;
  return result;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const FAILURE_FOOTER =
  `Every route in ${ROUTES_PATH} ${ROUTES_EXPORT} needs an axe accessibility check (${ISSUE}). ` +
  `Add a call in an e2e spec: await ${HELPER_NAME}(page, { route: "<route>" }); ` +
  `${HELPER_NAME} is exported by ${AXE_HELPER_PATH}. ` +
  `Or allowlist a route in ${ALLOWLIST_PATH} with a non-empty reason ({} when empty).`;

function main() {
  let result;
  try {
    result = checkAxeRouteCoverage();
  } catch (err) {
    console.error(`FAIL: ${err.message}`);
    console.error(FAILURE_FOOTER);
    process.exit(1);
  }
  for (const line of result.lines) console.log(line);
  if (!result.ok) {
    console.error(`\n${FAILURE_FOOTER}`);
    process.exit(1);
  }
}

if (require.main === module) main();

module.exports = {
  checkAxeRouteCoverage,
  parseRoutes,
  tokenize,
  normalizeRouteValue,
  findRouteLiterals,
  listSpecFiles,
  loadAllowlist,
  guidanceFor,
};
