// Shared helpers for driving the docker-compose stack these e2e tests run
// against. The stack runs as its own compose project with a remapped backend
// host port (docker-compose.e2e.yml), so it never collides with a stack you
// already have running via plain `docker compose up`, with the Python
// integration tests' stack (docker-compose.integration.yml), or with the e2e
// stack of another git worktree of this repo.
//
// How the project name and backend host port are chosen:
// - E2E_PROJECT and E2E_PORT, when set, win.
// - The main checkout (where `.git` is a directory) and CI use
//   `league_table_e2e` and 18010.
// - A linked worktree (`git worktree add`, where `.git` is a file) derives
//   both from a hash of its checkout path: the project is
//   `league_table_e2e_<dir>_<hash>` and the port is in 18100-18999. The same
//   path always gives the same values, so playwright.config.js, global setup,
//   global teardown and every Playwright worker agree without coordination.
//
// `node compose.js project` and `node compose.js port` print the values, so
// CI and shell scripts read them from here instead of copying them.

const { execFileSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..");
const DEFAULT_PROJECT = "league_table_e2e";
const DEFAULT_PORT = 18010;
const WORKTREE_PORT_BASE = 18100;
const WORKTREE_PORT_SPAN = 900;
// Dev stack (8000, 5433) and integration stack (18000, 15433).
const RESERVED_PORTS = new Set([8000, 5433, 18000, 15433]);
const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9_-]*$/;

function isLinkedWorktree(repoRoot) {
  try {
    return fs.lstatSync(path.join(repoRoot, ".git")).isFile();
  } catch {
    return false;
  }
}

function sanitizeProjectPart(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 30);
}

function parsePort(value, source) {
  const port = Number(value);
  if (!/^\d+$/.test(String(value).trim()) || port < 1024 || port > 65535) {
    throw new Error(`${source}=${value} is not a port number between 1024 and 65535`);
  }
  if (RESERVED_PORTS.has(port)) {
    throw new Error(
      `${source}=${port} is reserved for the dev or integration stack ` +
        `(${[...RESERVED_PORTS].join(", ")}); pick another port`,
    );
  }
  return port;
}

// Pure, so the tests can drive it without touching the real checkout.
function resolveSettings({ repoRoot, linkedWorktree, env = {} }) {
  let project = DEFAULT_PROJECT;
  let port = DEFAULT_PORT;
  if (linkedWorktree) {
    const hash = crypto.createHash("sha256").update(repoRoot).digest("hex");
    const dir = sanitizeProjectPart(path.basename(repoRoot)) || "worktree";
    project = `${DEFAULT_PROJECT}_${dir}_${hash.slice(0, 6)}`;
    port = WORKTREE_PORT_BASE + (parseInt(hash.slice(0, 8), 16) % WORKTREE_PORT_SPAN);
  }
  if (env.E2E_PROJECT) {
    if (!PROJECT_NAME_RE.test(env.E2E_PROJECT)) {
      throw new Error(
        `E2E_PROJECT=${env.E2E_PROJECT} is not a valid compose project name: ` +
          "use lowercase letters, digits, '-' and '_', starting with a letter or digit",
      );
    }
    project = env.E2E_PROJECT;
  }
  if (env.E2E_PORT) port = parsePort(env.E2E_PORT, "E2E_PORT");
  return { project, port };
}

const { project: PROJECT, port: PORT } = resolveSettings({
  repoRoot: REPO_ROOT,
  linkedWorktree: isLinkedWorktree(REPO_ROOT),
  env: process.env,
});

const BASE_URL = `http://localhost:${PORT}`;
const COMPOSE_ARGS = [
  "compose",
  "-p", PROJECT,
  "-f", path.join(REPO_ROOT, "docker-compose.yml"),
  "-f", path.join(REPO_ROOT, "docker-compose.e2e.yml"),
];
// docker-compose.e2e.yml reads the backend host port from E2E_PORT.
const COMPOSE_ENV = { ...process.env, E2E_PORT: String(PORT) };

function compose(...args) {
  return execFileSync("docker", [...COMPOSE_ARGS, ...args], {
    cwd: REPO_ROOT,
    env: COMPOSE_ENV,
    stdio: "inherit",
  });
}

function ownBackendRunning() {
  try {
    const out = execFileSync(
      "docker",
      [...COMPOSE_ARGS, "ps", "-q", "--status", "running", "backend"],
      { cwd: REPO_ROOT, env: COMPOSE_ENV, stdio: ["ignore", "pipe", "ignore"] },
    );
    return out.toString().trim() !== "";
  } catch {
    return false;
  }
}

function canListen(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

function acceptsConnections(port, host = "127.0.0.1", timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function portInUse(port) {
  return !(await canListen(port)) || (await acceptsConnections(port));
}

// Stops before `compose up` if something other than this project's own
// stack (left from an aborted run, which `compose up` reuses) holds the port,
// so the tests never run against whatever is listening there.
async function assertPortFree() {
  if (!(await portInUse(PORT)) || ownBackendRunning()) return;
  throw new Error(
    `e2e backend port ${PORT} is already in use, so compose project ${PROJECT} ` +
      `cannot publish it. Stop whatever is listening on ${PORT}, or choose ` +
      "another port, for example: E2E_PORT=18555 make e2e",
  );
}

async function waitUntilHealthy(timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/login/options`);
      if (res.ok) return;
      lastError = `status ${res.status}`;
    } catch (err) {
      lastError = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`backend never became healthy at ${BASE_URL}: ${lastError}`);
}

module.exports = {
  compose,
  waitUntilHealthy,
  assertPortFree,
  portInUse,
  resolveSettings,
  BASE_URL,
  PROJECT,
  PORT,
  DEFAULT_PROJECT,
  DEFAULT_PORT,
  RESERVED_PORTS,
};

if (require.main === module) {
  const what = process.argv[2];
  if (what === "project") console.log(PROJECT);
  else if (what === "port") console.log(PORT);
  else {
    console.error("usage: node compose.js project|port");
    process.exit(2);
  }
}
