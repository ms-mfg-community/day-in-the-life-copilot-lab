#!/usr/bin/env node
"use strict";

/*
 * check-model-catalog.cjs: which models will a live Vally run actually get?
 *
 * Vally drives its own bundled Copilot runtime, not the Copilot CLI you use day to
 * day, and that runtime serves the models your account is entitled to on that day.
 * A model can be in docs/_meta/registry.yaml and still be missing from the catalog,
 * and a run that asks for it fails. Check before you spend anything.
 *
 * This lists the catalog through the @github/copilot-sdk that Vally installed: it
 * starts the bundled runtime with an empty, throwaway config home and asks for the
 * model list. There is no session and no model call, so it costs 0 AIC. It needs a
 * signed-in Copilot account, like any live run.
 *
 *   node scripts/check-model-catalog.cjs [--require <model>]... [--json]
 *        [--node-modules <dir>] [--home <dir>]
 *
 *   --require       exit 1 unless this model is listed (repeatable)
 *   --json          print the result as one JSON object
 *   --node-modules  where Vally's packages are installed (default: the global
 *                   npm root, which is where `npm install -g` puts the CLI)
 *   --home          config home to use (default: a new temp folder, removed after)
 */

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// An interactive Copilot CLI session injects these into child processes. Left set,
// they make the SDK start that outer CLI instead of the runtime Vally bundles.
const OUTER_CLI_VARIABLES = ["COPILOT_CLI_PATH", "COPILOT_CLI_BINARY_VERSION", "COPILOT_CLI_RESOLVED_DIST_DIR"];

function parseArguments(argv) {
  const options = { require: [], json: false };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === "--json") options.json = true;
    else if (key === "--require") options.require.push(argv[++i]);
    else if (key === "--node-modules") options.nodeModules = argv[++i];
    else if (key === "--home") options.home = argv[++i];
    else throw new Error("unknown argument " + key);
  }
  return options;
}

function globalNodeModules() {
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  return execFileSync(npm, ["root", "-g"], { encoding: "utf8", shell: process.platform === "win32" }).trim();
}

/** The SDK Vally uses: nested under the CLI package when npm did not hoist it. */
function resolveSdk(nodeModules) {
  const candidates = [
    path.join(nodeModules, "@microsoft", "vally-cli", "node_modules"),
    path.join(nodeModules, "@microsoft", "vally", "node_modules"),
    nodeModules,
  ];
  for (const dir of candidates) {
    const pkg = path.join(dir, "@github", "copilot-sdk", "package.json");
    if (fs.existsSync(pkg)) return { dir: path.dirname(pkg), version: JSON.parse(fs.readFileSync(pkg, "utf8")).version };
  }
  throw new Error("@github/copilot-sdk was not found under " + nodeModules + "; install the pinned @microsoft/vally-cli first");
}

async function listCatalog(options) {
  const nodeModules = options.nodeModules || globalNodeModules();
  const sdk = resolveSdk(nodeModules);
  const ownHome = !options.home;
  const home = options.home || fs.mkdtempSync(path.join(os.tmpdir(), "copilot-catalog-"));
  fs.mkdirSync(home, { recursive: true });
  const env = Object.assign({}, process.env, { COPILOT_HOME: home });
  OUTER_CLI_VARIABLES.forEach(function (name) { delete env[name]; });
  OUTER_CLI_VARIABLES.forEach(function (name) { delete process.env[name]; });
  const { CopilotClient } = require(sdk.dir);
  const client = new CopilotClient({ env, baseDirectory: home });
  try {
    await client.start();
    const status = typeof client.getStatus === "function" ? await client.getStatus() : {};
    const models = (await client.listModels()).map(function (m) { return m.id; }).sort();
    return { checkedAt: new Date().toISOString(), copilotSdkVersion: sdk.version, runtimeVersion: status.version || null, models };
  } finally {
    await client.stop().catch(function () {});
    if (ownHome) fs.rmSync(home, { recursive: true, force: true });
  }
}

async function main(argv) {
  const options = parseArguments(argv);
  const catalog = await listCatalog(options);
  const missing = options.require.filter(function (m) { return catalog.models.indexOf(m) === -1; });
  const result = Object.assign({}, catalog, { required: options.require, missing });
  if (options.json) process.stdout.write(JSON.stringify(result) + "\n");
  else {
    process.stdout.write("Copilot runtime " + catalog.runtimeVersion + " (via @github/copilot-sdk " + catalog.copilotSdkVersion + ") lists " + catalog.models.length + " models:\n");
    process.stdout.write("  " + catalog.models.join(", ") + "\n");
    options.require.forEach(function (m) { process.stdout.write((missing.indexOf(m) === -1 ? "  listed      " : "  NOT LISTED  ") + m + "\n"); });
  }
  return missing.length === 0 ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    function (code) { process.exitCode = code; },
    function (error) { process.stderr.write("check-model-catalog: " + error.message + "\n"); process.exitCode = 2; },
  );
}

module.exports = { listCatalog, resolveSdk };
