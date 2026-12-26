#!/usr/bin/env node
"use strict";

// Renders the App Review notes draft from .appstorereject/memory.md.
//
//   render-notes-draft.js (--memory-file <path> | --project <dir>)
//                         [--features-file <path>] [--out <path>]
//
// Without --out the draft goes to stdout. With --out it is written to a new
// file (mode 600) that must not exist yet, in a folder only you can change;
// a link or an existing file there is refused, never followed or replaced.
//
// The draft never contains a sign-in. Section 3 says whether sign-in is
// required and points to App Store Connect's Sign-In Information fields.
// Any saved value that is, or looks like, a password or secret (including a
// sign-in saved by an older version) is replaced with a placeholder.
//
// Exit codes: 0 ok, 1 usage, 5 malformed memory file, 6 unsafe path.

const fs = require("fs");
const path = require("path");
const yaml = require(path.join(__dirname, "vendor/js-yaml.cjs"));
const { validateProjectPath } = require(path.join(__dirname, "lib/path-validation.js"));
const {
  UnsafePathError,
  normalizeSignIn,
  looksSecret,
  legacySecrets,
  holdsLegacySecret,
  assertTrustedDir,
  lstatOwned,
  readTextNoFollow,
  createExclusive,
} = require(path.join(__dirname, "lib/notes-safety.js"));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

function fail(code, msg) {
  process.stderr.write(msg.endsWith("\n") ? msg : msg + "\n");
  process.exit(code);
}

const USAGE = "Usage: render-notes-draft.js (--memory-file <path> | --project <dir>) [--features-file <path>] [--out <path>]\n";
const args = parseArgs(process.argv.slice(2));
let memFile = args["memory-file"];
const featFile = args["features-file"];
const outFile = args.out;

if (args.project && memFile) fail(1, "pass only one of --memory-file or --project\n" + USAGE);
if (args.project) {
  const v = validateProjectPath(args.project);
  if (!v.ok) fail(1, v.error);
  try {
    memFile = path.join(assertTrustedDir(v.resolved), ".appstorereject", "memory.md");
    lstatOwned(path.dirname(memFile), "dir");
  } catch (e) {
    if (e instanceof UnsafePathError) fail(6, `unsafe path: ${e.message}`);
    throw e;
  }
}
if (!memFile) fail(1, USAGE);

let memory;
let secrets = [];
try {
  const raw = readTextNoFollow(path.resolve(memFile));
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) throw new Error("missing frontmatter");
  if (/!![a-zA-Z]+\/?[a-zA-Z]*/.test(m[1])) throw new Error("custom YAML tag");
  memory = yaml.load(m[1], { schema: yaml.FAILSAFE_SCHEMA });
  if (!memory || typeof memory !== "object" || Array.isArray(memory)) throw new Error("frontmatter is not a mapping");
  secrets = legacySecrets(memory, raw);
} catch (e) {
  if (e instanceof UnsafePathError) fail(6, `unsafe path: ${e.message}`);
  // Never echo a YAML error's text or source snippet: either can quote a saved secret.
  const where = e.mark && Number.isInteger(e.mark.line) ? ` at line ${e.mark.line + 1}` : "";
  fail(5, "malformed memory file: " + (e.mark || e.name === "YAMLException" ? "invalid YAML" : e.code || e.message) + where);
}

let features = null;
if (featFile) {
  try {
    features = JSON.parse(readTextNoFollow(path.resolve(featFile), { maxBytes: 1024 * 1024 }));
    if (!features || typeof features !== "object" || Array.isArray(features)) features = null;
  } catch {
    features = null;
  }
}

const SIGN_IN_PLACEHOLDER =
  "[TODO: enter the demo account's user name and password in App Store Connect → App Review Information → Sign-In Information. Do not put them in these notes.]";

function buildRecordingHint() {
  if (!features) return "show launch + main flow + permission prompts";
  const parts = ["launch", "main flow"];
  if (features.authFlows?.detected) parts.push("auth flow (sign-in)");
  if (features.paidContent?.detected) parts.push("purchase / IAP flow");
  const perms = features.sensitivePermissions?.detected;
  if (Array.isArray(perms) && perms.length) {
    parts.push("permission prompts: " + perms.filter((p) => typeof p === "string").join(", "));
  }
  if (features.userGeneratedContent?.detected) {
    parts.push("UGC reporting / blocking");
  }
  return parts.join(" → ");
}

function pendingHint(itemKey) {
  if (itemKey === "screenRecording") {
    const hint = buildRecordingHint();
    if (!features) {
      // No features file: use bare fallback
      return `[TODO: ${hint}]`;
    }
    // Features file provided: wrap with "Attach screen recording showing:"
    return `[TODO: Attach screen recording showing: ${hint}]`;
  }
  return "[TODO: fill in before submitting]";
}

function itemOf(itemKey) {
  const items = memory.items && typeof memory.items === "object" && !Array.isArray(memory.items) ? memory.items : {};
  const item = items[itemKey];
  return item && typeof item === "object" && !Array.isArray(item) ? item : { status: "pending", value: "" };
}

// Section 3 is built only from the sign-in-required flag, never from text.
function renderSignIn() {
  const item = itemOf("testCredentials");
  const flag = typeof item.value === "string" ? normalizeSignIn(item.value) : null;
  let body;
  if (item.status === "confirmed" && flag === "no-login-required") {
    body = "No sign-in is required. All features can be reviewed without an account.";
  } else if (item.status === "confirmed" && flag === "login-required") {
    body = "Sign-in is required. The demo account is provided in the Sign-In Information fields of this submission.\n" + SIGN_IN_PLACEHOLDER;
  } else {
    body = SIGN_IN_PLACEHOLDER;
  }
  return `3. Sign-In\n${body}`;
}

function renderItem(itemKey, sectionTitle, naMsg) {
  const item = itemOf(itemKey);
  const value = typeof item.value === "string" ? item.value : "";
  let body;
  if (item.status === "na" && naMsg) {
    body = naMsg;
  } else if (item.status === "confirmed" && value && (looksSecret(value) || holdsLegacySecret(value, secrets))) {
    body = "[TODO: this saved answer looks like it holds a sign-in or secret, so it was left out. Rewrite it without sign-in details.]";
  } else if (item.status === "confirmed" && value) {
    body = value;
  } else {
    body = pendingHint(itemKey);
  }
  return `${sectionTitle}\n${body}`;
}

const sections = [
  renderItem("screenRecording", "1. Screen Recording", null),
  renderItem("appPurpose", "2. App Purpose", null),
  renderSignIn(),
  renderItem("externalServices", "4. External Services", null),
  renderItem("regional", "5. Regional Differences", null),
  renderItem(
    "regulated",
    "6. Regulated Industry",
    "Not applicable — this app does not operate in a regulated industry."
  ),
];

const draft = sections.join("\n\n") + "\n";

if (outFile) {
  try {
    const target = path.resolve(outFile);
    const dir = assertTrustedDir(path.dirname(target));
    lstatOwned(dir, "dir");
    if (!createExclusive(path.join(dir, path.basename(target)), draft, 0o600)) {
      fail(6, `unsafe path: ${target} already exists; refusing to replace it`);
    }
  } catch (e) {
    if (e instanceof UnsafePathError) fail(6, `unsafe path: ${e.message}`);
    if (e.code === "ELOOP") fail(6, "unsafe path: --out is a link");
    throw e;
  }
} else {
  process.stdout.write(draft);
}
process.exit(0);
