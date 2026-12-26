#!/usr/bin/env node
"use strict";

// Keeps .appstorereject/memory.md: the first-submission answers for App
// Review notes.
//
// Exit codes: 0 ok, 1 usage, 2 memory missing (read), 3 bundleId mismatch,
// 4 unknown schemaVersion, 5 malformed frontmatter,
// 6 unsafe file or folder (a link, not a regular file, owned by or writable by
//   another user); nothing was written,
// 7 input rejected because it holds or looks like a sign-in or secret, or is a
//   draft (drafts are never saved); nothing was written. The rejected text is never printed.
//
// Sign-in details are never saved: `items.testCredentials.value` is only
// "login-required" or "no-login-required". A sign-in saved by an older
// version is never printed and never deleted automatically; see
// templates/README.md.tpl for the manual removal steps.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const yaml = require(path.join(__dirname, "vendor/js-yaml.cjs"));
const { validateProjectPath } = require(path.join(__dirname, "lib/path-validation.js"));
const safety = require(path.join(__dirname, "lib/notes-safety.js"));
const {
  SIGN_IN_VALUES,
  UnsafePathError,
  normalizeSignIn,
  looksSecret,
  legacySecrets,
  holdsLegacySecret,
  hasSavedDraft,
  assertTrustedDir,
  lstatOwned,
  readTextNoFollow,
  createExclusive,
  replaceAtomic,
  O_NOFOLLOW,
} = safety;

const TEMPLATE_DIR = path.join(__dirname, "templates");
const SCHEMA_VERSION = "1";
const ITEM_KEYS = [
  "appPurpose",
  "testCredentials",
  "externalServices",
  "regional",
  "regulated",
  "screenRecording",
];
const STATUSES = ["pending", "confirmed", "na"];
const KNOWN_TOP = ["schemaVersion", "bundleId", "lastScanDate", "lastScanToken", "items"];
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/;
const MAX_VALUE_CHARS = 4000;
// SHA-256 of README.md.tpl as shipped by earlier versions. A README that
// still matches one of these was never edited, so it is safe to refresh.
const LEGACY_README_SHA256 = [
  "8d403d25168892ff984b6dc476916469890272ba726bf51c220faa1599c06321",
  "0925e41cb43f61573980ae424d129eacfb0d77fc516655a4ca7209425166c4f4",
  "c77f9b87fe351074327ddb20a3342de8d352c1e0c4aaaa16a4037150224a5a4a",
];
const LEGACY_SIGN_IN_WARNING =
  "warning: memory.md holds a reviewer sign-in saved by an older version. It was not printed or changed. " +
  "Remove it by hand: see .appstorereject/README.md, 'Removing a saved sign-in from an older version'.\n";

const SAVED_DRAFT_WARNING =
  "warning: memory.md holds a notes draft saved by an older version, which may include a reviewer sign-in. It was not printed or changed. " +
  "Remove it by hand: see .appstorereject/README.md, 'Removing a saved sign-in from an older version'.\n";

// A key is named in a message only when it can't be a saved value.
const keyName = (key) => (/^[A-Za-z][A-Za-z_-]{0,39}$/.test(key) && !looksSecret(key) ? JSON.stringify(key) : "(name not shown)");

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      args[a.slice(2)] = argv[i + 1];
      i++;
    } else {
      args._.push(a);
    }
  }
  return args;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function exitWith(code, msg) {
  if (msg) process.stderr.write(msg.endsWith("\n") ? msg : msg + "\n");
  process.exit(code);
}

function unsafe(e) {
  if (e instanceof UnsafePathError) exitWith(6, `unsafe path: ${e.message}`);
  throw e;
}

const subcommand = process.argv[2];
const args = parseArgs(process.argv.slice(3));

if (!subcommand) {
  exitWith(1, "Usage: manage-memory.js <init|read|update> [flags]");
}

// Common preflight: validate --project for all subcommands, then resolve
// links in it and validate the real folder too.
const projectInput = args.project;
if (!projectInput) {
  exitWith(1, "manage-memory: --project is required");
}
const validated = validateProjectPath(projectInput);
if (!validated.ok) {
  exitWith(1, validated.error);
}
let PROJECT;
try {
  PROJECT = assertTrustedDir(validated.resolved);
} catch (e) {
  unsafe(e);
}
const revalidated = validateProjectPath(PROJECT);
if (!revalidated.ok) exitWith(1, revalidated.error);

const ASR_DIR = path.join(PROJECT, ".appstorereject");
const MEMORY_FILE = path.join(ASR_DIR, "memory.md");
const README_FILE = path.join(ASR_DIR, "README.md");
const GITIGNORE_FILE = path.join(PROJECT, ".gitignore");


// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

// .appstorereject/ must be a real folder you own; created as 700.
function ensureAsrDir(create) {
  let st = lstatOwned(ASR_DIR, "dir");
  if (!st) {
    if (!create) return false;
    try {
      fs.mkdirSync(ASR_DIR, { mode: 0o700 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    st = lstatOwned(ASR_DIR, "dir");
    if (!st) throw new UnsafePathError(`${ASR_DIR} could not be created`);
  }
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    const fd = fs.openSync(ASR_DIR, fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY || 0) | O_NOFOLLOW);
    try { fs.fchmodSync(fd, 0o700); } finally { fs.closeSync(fd); }
  }
  return true;
}

function healMode(file) {
  if (process.platform === "win32") return;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | O_NOFOLLOW);
  try {
    if (!fs.fstatSync(fd).isFile()) throw new UnsafePathError(`${file} is not a regular file`);
    fs.fchmodSync(fd, 0o600);
  } finally {
    fs.closeSync(fd);
  }
}

function readMemoryRaw() {
  if (!lstatOwned(MEMORY_FILE, "file")) return null;
  return readTextNoFollow(MEMORY_FILE);
}

function ensureReadme() {
  const tpl = fs.readFileSync(path.join(TEMPLATE_DIR, "README.md.tpl"), "utf8");
  const st = lstatOwned(README_FILE, "file");
  if (!st) {
    createExclusive(README_FILE, tpl, 0o644);
    return;
  }
  const current = readTextNoFollow(README_FILE);
  const hash = crypto.createHash("sha256").update(current).digest("hex");
  if (LEGACY_README_SHA256.includes(hash)) replaceAtomic(README_FILE, tpl, 0o644);
}

const GITIGNORE_LINE = ".appstorereject/";
const GITIGNORE_EQUIVALENT = [
  ".appstorereject", ".appstorereject/", ".appstorereject/*", ".appstorereject/**",
  "/.appstorereject", "/.appstorereject/", "/.appstorereject/*", "/.appstorereject/**",
];

// Never fatal: a .gitignore we cannot safely change gets a warning instead.
function ensureGitignoreLine() {
  const manual = `add '${GITIGNORE_LINE}' to .gitignore yourself`;
  try {
    const st = lstatOwned(GITIGNORE_FILE, "file");
    if (!st) {
      if (createExclusive(GITIGNORE_FILE, GITIGNORE_LINE + "\n", 0o644)) return;
      process.stderr.write(`warning: .gitignore appeared while writing it; ${manual}\n`);
      return;
    }
    const existing = readTextNoFollow(GITIGNORE_FILE, { maxBytes: 1024 * 1024 });
    const lines = existing.split(/\r?\n/).map((l) => l.trim());
    if (lines.some((l) => /^!\/?\.appstorereject/.test(l))) {
      process.stderr.write("warning: .gitignore un-ignores .appstorereject; memory.md may be committed\n");
    }
    if (lines.some((l) => GITIGNORE_EQUIVALENT.includes(l))) return;
    const append = (existing.length === 0 || existing.endsWith("\n") ? "" : "\n") + GITIGNORE_LINE + "\n";
    const fd = fs.openSync(GITIGNORE_FILE, fs.constants.O_WRONLY | fs.constants.O_APPEND | O_NOFOLLOW);
    try {
      if (!fs.fstatSync(fd).isFile()) throw new UnsafePathError(".gitignore is not a regular file");
      fs.writeSync(fd, append);
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    const why = e instanceof UnsafePathError ? e.message : e.code || "error";
    process.stderr.write(`warning: could not update .gitignore (${why}); ${manual}\n`);
  }
}

// ---------------------------------------------------------------------------
// Memory contents
// ---------------------------------------------------------------------------

function parseMemoryText(raw) {
  // Frontmatter is between the first two `---` lines
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) {
    throw Object.assign(new Error("missing frontmatter"), { code: 5 });
  }
  // Reject custom YAML tags as a defense-in-depth check (FAILSAFE_SCHEMA also refuses, but be explicit)
  if (/!![a-zA-Z]+\/?[a-zA-Z]*/.test(m[1])) {
    throw Object.assign(new Error("custom YAML tag"), { code: 5 });
  }
  let parsed;
  try {
    parsed = yaml.load(m[1], { schema: yaml.FAILSAFE_SCHEMA });
  } catch (e) {
    // Never echo the error's text or source snippet: either can quote a saved secret.
    const where = e.mark && Number.isInteger(e.mark.line) ? ` at line ${e.mark.line + 1}` : "";
    throw Object.assign(new Error("malformed YAML" + where), { code: 5 });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw Object.assign(new Error("frontmatter is not a mapping"), { code: 5 });
  }
  return parsed;
}

function parseOrExit(raw) {
  try {
    return parseMemoryText(raw);
  } catch (e) {
    if (e.code === 5) exitWith(5, e.message);
    throw e;
  }
}

function strOr(v, fallback) {
  return typeof v === "string" ? v : fallback;
}

// A saved testCredentials value that is not a sign-in-required flag: an
// older version saved the sign-in itself there.
function legacySignIn(parsed) {
  const item = parsed.items && typeof parsed.items === "object" ? parsed.items.testCredentials : null;
  if (!item || typeof item !== "object") return null;
  const v = item.value;
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return v; // hand-edited mapping or list: treat as unknown, never print
  return normalizeSignIn(v) === null ? v : null;
}

// The read output: known keys only, and no value that is or may be a sign-in.
function sanitizeForOutput(parsed, secrets) {
  const out = {
    schemaVersion: parsed.schemaVersion,
    bundleId: parsed.bundleId,
    lastScanDate: strOr(parsed.lastScanDate, ""),
    items: {},
  };
  const redacted = [];
  const items = parsed.items && typeof parsed.items === "object" && !Array.isArray(parsed.items) ? parsed.items : {};
  for (const key of ITEM_KEYS) {
    const raw = items[key] && typeof items[key] === "object" && !Array.isArray(items[key]) ? items[key] : {};
    let status = STATUSES.includes(raw.status) ? raw.status : "pending";
    let value = raw.value;
    if (key === "testCredentials") {
      const norm = normalizeSignIn(typeof value === "string" ? value : "x");
      if (value === undefined || value === "") {
        value = "";
      } else if (norm === null) {
        value = "";
        status = "pending";
        redacted.push(key);
      } else {
        value = norm;
      }
    } else if (value !== undefined && typeof value !== "string") {
      value = "";
      status = "pending";
      redacted.push(key);
    } else if (looksSecret(value) || holdsLegacySecret(value, secrets)) {
      value = "";
      status = "pending";
      redacted.push(key);
    }
    out.items[key] = { status, value: value === undefined ? "" : value };
  }
  if (redacted.length) out.redacted = redacted;
  return out;
}

function doInit() {
  const bundleId = args["bundle-id"];
  if (!bundleId) exitWith(1, "init: --bundle-id is required");
  if (!BUNDLE_ID.test(bundleId)) exitWith(1, "init: --bundle-id is not a valid bundle ID or package name");

  ensureAsrDir(true);
  // Ignore the folder before anything sensitive lands in it.
  ensureGitignoreLine();

  // Write memory.md only if nothing is there; never replace or follow.
  if (!lstatOwned(MEMORY_FILE, "file")) {
    const tpl = fs.readFileSync(path.join(TEMPLATE_DIR, "memory.md.tpl"), "utf8");
    const content = tpl.replace("{{BUNDLE_ID}}", bundleId).replace("{{TODAY}}", todayUtc());
    createExclusive(MEMORY_FILE, content, 0o600);
  }
  healMode(MEMORY_FILE);
  ensureReadme();

  process.exit(0);
}

function doRead() {
  const expectedBundleId = args["bundle-id"];

  if (!ensureAsrDir(false)) process.exit(2);
  const raw = readMemoryRaw();
  if (raw === null) process.exit(2);
  const parsed = parseOrExit(raw);

  // Schema version check
  if (parsed.schemaVersion !== SCHEMA_VERSION) {
    exitWith(4, `expected<=${SCHEMA_VERSION}, got=${strOr(parsed.schemaVersion, typeof parsed.schemaVersion)}`);
  }

  // Bundle ID check
  if (expectedBundleId && parsed.bundleId !== expectedBundleId) {
    exitWith(3, `expected=${expectedBundleId} got=${strOr(parsed.bundleId, typeof parsed.bundleId)}`);
  }

  // Warnings for unknown keys (non-fatal); their values are never printed.
  for (const key of Object.keys(parsed)) {
    if (!KNOWN_TOP.includes(key)) process.stderr.write(`warning: unknown frontmatter key ignored: ${keyName(key)}\n`);
  }
  if (parsed.items && typeof parsed.items === "object") {
    for (const key of Object.keys(parsed.items)) {
      if (!ITEM_KEYS.includes(key)) process.stderr.write(`warning: unknown item key ignored: ${keyName(key)}\n`);
    }
  }

  const out = sanitizeForOutput(parsed, legacySecrets(parsed, raw));
  if (hasSavedDraft(raw)) {
    out.savedDraft = true; // never its text
    process.stderr.write(SAVED_DRAFT_WARNING);
  }
  if (legacySignIn(parsed) !== null) process.stderr.write(LEGACY_SIGN_IN_WARNING);
  else if (out.redacted) {
    process.stderr.write(`warning: not printed because they may hold a password or secret: ${out.redacted.join(", ")}\n`);
  }
  process.stdout.write(JSON.stringify(out) + "\n");
  process.exit(0);
}

function readInputFile(file, flag) {
  try {
    return readTextNoFollow(path.resolve(file));
  } catch (e) {
    if (e instanceof UnsafePathError) exitWith(6, `unsafe path: ${flag}: ${e.message}`);
    exitWith(1, `update: cannot read ${flag} (${e.code || "error"})`);
  }
}

function doUpdate() {
  const answersFile = args["answers-file"];
  const draftFile = args["draft-file"];

  // Mutual exclusion
  if ((answersFile && draftFile) || (!answersFile && !draftFile)) {
    exitWith(1, "update: pass exactly one of --answers-file or --draft-file");
  }

  // Memory.md must exist for any update
  if (!ensureAsrDir(false)) exitWith(1, "update: memory.md does not exist; run init first");
  const existingRaw = readMemoryRaw();
  if (existingRaw === null) exitWith(1, "update: memory.md does not exist; run init first");
  const parsed = parseOrExit(existingRaw);
  const legacy = legacySignIn(parsed);

  // Drafts used to be saved below the frontmatter. They're rebuilt from the
  // answers each time, so a copy here only adds a place for a sign-in to stay.
  if (draftFile) {
    exitWith(7, "update: drafts are no longer saved, so --draft-file was not read and nothing was written. Show the developer the output of render-notes-draft.js instead.");
  }

  if (answersFile) {
    let payload;
    try {
      payload = JSON.parse(readInputFile(answersFile, "--answers-file"));
    } catch {
      exitWith(1, "update: --answers-file is not valid JSON");
    }
    validateAnswersPayload(payload, legacySecrets(parsed, existingRaw)); // exits 1 or 7 on bad input, before any write
    if (legacy !== null && payload.items && payload.items.testCredentials) {
      // Keep the old entry as it is: replacing it would delete the user's
      // saved sign-in without their say.
      delete payload.items.testCredentials;
      process.stderr.write(LEGACY_SIGN_IN_WARNING);
    }
    deepMergeAnswers(parsed, payload);
  }

  // Always update lastScanDate
  parsed.lastScanDate = todayUtc();

  // The text below the frontmatter is kept as it is, never shown or replaced.
  writeMemoryFile(parsed, existingRaw);

  ensureReadme();
  ensureGitignoreLine();
  process.exit(0);
}

function writeMemoryFile(parsed, existingRaw) {
  const dumped = yaml.dump(parsed, { schema: yaml.FAILSAFE_SCHEMA, lineWidth: 0 });
  const m = existingRaw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n([\s\S]*)$/);
  const body = m ? m[1] : "\n";
  // Re-check right before the rename: memory.md must still be our own file.
  if (!lstatOwned(MEMORY_FILE, "file")) throw new UnsafePathError(`${MEMORY_FILE} disappeared during the update`);
  replaceAtomic(MEMORY_FILE, `---\n${dumped}---\n${body}`, 0o600);
}

function validateAnswersPayload(payload, secrets) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    exitWith(1, "update: answers payload must be an object");
  }
  for (const key of Object.keys(payload)) {
    if (key !== "items" && key !== "lastScanToken") {
      exitWith(1, `update: unknown top-level key: ${keyName(key)} (only items)`);
    }
  }
  if (payload.lastScanToken !== undefined) {
    assertString("lastScanToken", payload.lastScanToken);
    // A scan token is a credential. The CLI keeps it; this file never does.
    if (payload.lastScanToken !== "") exitWith(7, "update: scan tokens are never saved; nothing was written. Leave lastScanToken out.");
  }
  if (payload.items !== undefined) {
    if (typeof payload.items !== "object" || Array.isArray(payload.items) || payload.items === null) {
      exitWith(1, `update: non-string value at items: ${typeName(payload.items)}`);
    }
    for (const [itemName, itemValue] of Object.entries(payload.items)) {
      if (!ITEM_KEYS.includes(itemName)) {
        exitWith(1, `update: unknown item: ${keyName(itemName)}`);
      }
      if (!itemValue || typeof itemValue !== "object" || Array.isArray(itemValue)) {
        exitWith(1, `update: non-string value at items.${itemName}: ${typeName(itemValue)}`);
      }
      for (const field of Object.keys(itemValue)) {
        if (field !== "status" && field !== "value") exitWith(1, `update: unknown field at items.${itemName}: only status and value`);
      }
      if (itemValue.status !== undefined) {
        assertString(`items.${itemName}.status`, itemValue.status);
        if (!STATUSES.includes(itemValue.status)) exitWith(1, `update: items.${itemName}.status must be one of ${STATUSES.join(", ")}`);
      }
      if (itemValue.value !== undefined) {
        assertString(`items.${itemName}.value`, itemValue.value);
        if (itemValue.value.length > MAX_VALUE_CHARS) exitWith(1, `update: items.${itemName}.value is longer than ${MAX_VALUE_CHARS} characters`);
        if (itemName === "testCredentials") {
          const norm = normalizeSignIn(itemValue.value);
          if (norm === null) {
            exitWith(7, `update: items.testCredentials.value must be one of: ${SIGN_IN_VALUES.join(", ")}. ` +
              "Never pass a user name or password; the reviewer enters them in App Store Connect → Sign-In Information. Nothing was written.");
          }
          itemValue.value = norm;
        } else if (looksSecret(itemValue.value) || holdsLegacySecret(itemValue.value, secrets)) {
          exitWith(7, `update: items.${itemName}.value looks like it holds a sign-in or secret; nothing was written. Leave sign-in details out of every answer.`);
        }
      }
    }
  }
}

function assertString(jsonPath, val) {
  if (typeof val !== "string") {
    exitWith(1, `update: non-string value at ${jsonPath}: ${typeName(val)}`);
  }
}

function typeName(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function deepMergeAnswers(target, source) {
  // Older versions saved a scan token here. Tokens last an hour, so drop it.
  if (target.lastScanToken) target.lastScanToken = "";
  if (source.items && typeof source.items === "object") {
    if (!target.items || typeof target.items !== "object" || Array.isArray(target.items)) target.items = {};
    for (const [k, v] of Object.entries(source.items)) {
      const prev = target.items[k] && typeof target.items[k] === "object" && !Array.isArray(target.items[k]) ? target.items[k] : {};
      target.items[k] = { ...prev, ...v };
    }
  }
}

try {
  switch (subcommand) {
    case "init": doInit(); break;
    case "read": doRead(); break;
    case "update": doUpdate(); break;
    default: exitWith(1, `unknown subcommand: ${subcommand}`);
  }
} catch (e) {
  unsafe(e);
}
