// Source rules enforced by `make check` (run through `npm run check:tokens`):
//  1. App CSS and TSX take colours, fonts, spacing and radii from the Classical
//     tokens (--color-*, --font-*, --space-*, --radius-*, --shadow-*): no hex
//     colours, no literal font names, no px lengths beyond 1px and 2px hairlines.
//  2. The app holds no scoring, score range, gap, forecast, support or risk logic and
//     no mock data source.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../src", import.meta.url));
const problems = [];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const styleRules = [
  [/#[0-9a-fA-F]{3,8}\b/, "hex colour: use a --color-* token"],
  [/font-family\s*:\s*(?!var\()\S/, "literal font-family: use --font-heading or --font-body"],
  [/\b(?!1px\b|2px\b)\d*\.?\d+px\b/, "px length: use a --space-* or --radius-* token (only 1px and 2px hairlines are allowed)"],
];
// Built from pieces so this file does not itself match a grep for the names.
const logicWords = new RegExp(
  `\\b(${["score" + "Student", "rank" + "Rows", "evaluate" + "Signals", "mock" + "Source", "compute" + "ScoreRange", "forecast" + "Score"].join("|")})\\b`,
);

for (const file of walk(root)) {
  const rel = relative(root, file);
  if (rel === join("api", "schema.d.ts") || /\.test\.tsx?$/.test(rel) || rel.startsWith("test")) continue;
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const where = `src/${rel}:${i + 1}`;
    if (/\.(css|tsx)$/.test(rel)) {
      for (const [re, msg] of styleRules) if (re.test(line)) problems.push(`${where}  ${msg}\n    ${line.trim()}`);
    }
    if (logicWords.test(line)) problems.push(`${where}  the app holds no scoring or mock-data logic\n    ${line.trim()}`);
  });
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} source rule violation(s).`);
  process.exit(1);
}
console.log("source rules: ok");
