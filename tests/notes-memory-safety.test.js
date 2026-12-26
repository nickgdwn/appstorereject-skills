"use strict";

// Offline tests for the first-submission notes files: manage-memory.js and
// render-notes-draft.js. Sign-ins are never requested, saved, or printed, a
// sign-in saved by an older version is never printed nor deleted, and no
// file is read or written through a link or in a folder others can change.
// Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { projectTemp } = require("./project-temp");

const SCRIPTS = path.resolve(__dirname, "../skills/appstorereject-scan/scripts");
const MEMORY = path.join(SCRIPTS, "manage-memory.js");
const RENDER = path.join(SCRIPTS, "render-notes-draft.js");

const SECRET_USER = "reviewer.demo@example.com";
const SECRET_PASS = "Hunter2-Correct-Horse";
const POSIX = process.platform !== "win32";

// The README.md.tpl shipped before this change, byte for byte.
const LEGACY_README =
  "<!--\nThis file is managed by appstorereject-scan. The skill won't overwrite your\nedits, but the canonical version lives in the skill repo. Delete this file\nto get the latest version on your next scan.\n-->\n\n# .appstorereject/\n\nThis directory is managed by the [App Store Reject](https://appstorereject.com) scan skill (`appstorereject-scan`).\n\n## Files\n\n- `memory.md` — answers to the App Store Connect Notes Q&A. **Contains test reviewer credentials in plaintext.**\n- `README.md` — this file.\n\n## Safety\n\n- The skill adds this directory to `.gitignore`, so Git skips `memory.md` unless it is already tracked.\n- These answers are not sent to App Store Reject, but your AI agent reads them.\n- File permissions are `600` (owner read/write only).\n- If your project lives in a cloud-synced directory (iCloud Drive, Dropbox, OneDrive), credentials in `memory.md` will sync to that cloud. Move the project out of synced storage if that's a concern.\n\n## Editing\n\nYou can edit `memory.md` by hand. The skill preserves your edits (well-formed YAML in the frontmatter) on the next scan. The body section gets overwritten each scan — don't make manual edits there.\n\n## Removing\n\nDelete the directory entirely. The skill will re-create it on your next scan and re-prompt for the answers.\n";

// A private folder used as cwd, with a project in it. The mode is explicit:
// a group-writable folder (umask 002) would be refused.
function workspace(t) {
  const dir = projectTemp(t);
  fs.mkdirSync(path.join(dir, "proj"), { mode: 0o700 });
  return dir;
}

function run(cwd, script, args) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, all: r.stdout + r.stderr };
}

const mm = (cwd, ...args) => run(cwd, MEMORY, args);
const render = (cwd, ...args) => run(cwd, RENDER, args);

function init(cwd) {
  const r = mm(cwd, "init", "--project", "proj", "--bundle-id", "com.example.app");
  assert.equal(r.code, 0, r.stderr);
}

function writeJson(cwd, name, obj) {
  const file = path.join(cwd, name);
  fs.writeFileSync(file, JSON.stringify(obj));
  return file;
}

const memFile = (cwd) => path.join(cwd, "proj/.appstorereject/memory.md");

function assertNoSecret(text) {
  assert.ok(!text.includes(SECRET_PASS), "output contains the password");
  assert.ok(!text.includes(SECRET_USER), "output contains the user name");
}

// memory.md as an older version wrote it, with a saved sign-in in the
// frontmatter and in the rendered draft below it.
function writeLegacyMemory(cwd) {
  init(cwd);
  const legacy = [
    "---",
    "schemaVersion: 1",
    "bundleId: com.example.app",
    "lastScanDate: 2026-01-01",
    "lastScanToken: old",
    "items:",
    "  appPurpose:",
    "    status: confirmed",
    "    value: A running log for marathon training",
    "  testCredentials:",
    "    status: confirmed",
    `    value: "${SECRET_USER} / ${SECRET_PASS}"`,
    "  regulated:",
    "    status: na",
    "    value: ''",
    "---",
    "3. Test Credentials",
    `${SECRET_USER} / ${SECRET_PASS}`,
    "",
  ].join("\n");
  fs.writeFileSync(memFile(cwd), legacy, { mode: 0o600 });
  return legacy;
}

// ---------------------------------------------------------------------------
// Sign-ins are never saved
// ---------------------------------------------------------------------------

test("init creates a private folder, a 600 memory.md, README and .gitignore line", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const dir = path.join(cwd, "proj/.appstorereject");
  if (POSIX) {
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(memFile(cwd)).mode & 0o777, 0o600);
  }
  const readme = fs.readFileSync(path.join(dir, "README.md"), "utf8");
  assert.match(readme, /never asks for, saves, or prints/);
  assert.doesNotMatch(readme, /credentials in plaintext/);
  assert.equal(fs.readFileSync(path.join(cwd, "proj/.gitignore"), "utf8"), ".appstorereject/\n");
  init(cwd); // idempotent
  assert.equal(fs.readFileSync(path.join(cwd, "proj/.gitignore"), "utf8"), ".appstorereject/\n");
});

test("update refuses a sign-in in testCredentials and writes nothing", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const before = fs.readFileSync(memFile(cwd), "utf8");
  for (const value of [`${SECRET_USER} / ${SECRET_PASS}`, `user: ${SECRET_USER}`, SECRET_PASS]) {
    const answers = writeJson(cwd, "a.json", {
      items: {
        appPurpose: { status: "confirmed", value: "A running log for marathon training" },
        testCredentials: { status: "confirmed", value },
      },
    });
    const r = mm(cwd, "update", "--project", "proj", "--answers-file", answers);
    assert.equal(r.code, 7);
    assertNoSecret(r.all);
    assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);
  }
});

test("update refuses password-like text in any answer", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const before = fs.readFileSync(memFile(cwd), "utf8");
  const answers = writeJson(cwd, "a.json", {
    items: { appPurpose: { status: "confirmed", value: `Log in with password: ${SECRET_PASS}` } },
  });
  const r = mm(cwd, "update", "--project", "proj", "--answers-file", answers);
  assert.equal(r.code, 7);
  assertNoSecret(r.all);
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);
});

test("update keeps non-sensitive answers and normalizes sign-in flags", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const answers = writeJson(cwd, "a.json", {
    items: {
      appPurpose: { status: "confirmed", value: "A running log for marathon training" },
      testCredentials: { status: "confirmed", value: "No login required" },
      regional: { status: "confirmed", value: "Consistent globally." },
    },
  });
  assert.equal(mm(cwd, "update", "--project", "proj", "--answers-file", answers).code, 0);
  const r = mm(cwd, "read", "--project", "proj", "--bundle-id", "com.example.app");
  assert.equal(r.code, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.lastScanToken, undefined);
  assert.deepEqual(out.items.testCredentials, { status: "confirmed", value: "no-login-required" });
  assert.equal(out.items.appPurpose.value, "A running log for marathon training");
  assert.equal(out.items.regional.value, "Consistent globally.");
  assert.equal(out.redacted, undefined);
  if (POSIX) assert.equal(fs.statSync(memFile(cwd)).mode & 0o777, 0o600);
});

test("a scan token is never saved, and an old one is dropped without being printed", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const before = fs.readFileSync(memFile(cwd), "utf8");
  const token = writeJson(cwd, "token.json", { lastScanToken: "scan-token-123", items: {} });
  const r = mm(cwd, "update", "--project", "proj", "--answers-file", token);
  assert.equal(r.code, 7);
  assert.ok(!r.all.includes("scan-token-123"));
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);

  fs.writeFileSync(memFile(cwd), before.replace('lastScanToken: ""', "lastScanToken: scan-token-123"));
  const read = mm(cwd, "read", "--project", "proj", "--bundle-id", "com.example.app");
  assert.ok(!read.all.includes("scan-token-123"));
  const answers = writeJson(cwd, "a.json", { items: { regional: { status: "confirmed", value: "Consistent globally." } } });
  assert.equal(mm(cwd, "update", "--project", "proj", "--answers-file", answers).code, 0);
  assert.ok(!fs.readFileSync(memFile(cwd), "utf8").includes("scan-token-123"));
});

test("update refuses unknown keys, items, fields and statuses", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const before = fs.readFileSync(memFile(cwd), "utf8");
  for (const payload of [
    { password: SECRET_PASS },
    { items: { reviewerLogin: { status: "confirmed", value: "x" } } },
    { items: { appPurpose: { status: "confirmed", value: "ok", password: SECRET_PASS } } },
    { items: { appPurpose: { status: "done", value: "ok" } } },
  ]) {
    const r = mm(cwd, "update", "--project", "proj", "--answers-file", writeJson(cwd, "a.json", payload));
    assert.equal(r.code, 1, JSON.stringify(payload));
    assertNoSecret(r.all);
  }
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);
});

test("init refuses a bundle ID that could inject YAML", (t) => {
  const cwd = workspace(t);
  const r = mm(cwd, "init", "--project", "proj", "--bundle-id", "com.x\nitems: {}");
  assert.equal(r.code, 1);
  assert.ok(!fs.existsSync(path.join(cwd, "proj/.appstorereject/memory.md")));
});

test("render shows sign-in status with an App Store Connect placeholder, never a value", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const answers = writeJson(cwd, "a.json", {
    items: {
      appPurpose: { status: "confirmed", value: "A running log for marathon training" },
      testCredentials: { status: "confirmed", value: "login-required" },
      regulated: { status: "na", value: "" },
    },
  });
  assert.equal(mm(cwd, "update", "--project", "proj", "--answers-file", answers).code, 0);
  const r = render(cwd, "--memory-file", "proj/.appstorereject/memory.md");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /3\. Sign-In\nSign-in is required\./);
  assert.match(r.stdout, /App Store Connect → App Review Information → Sign-In Information/);
  assert.match(r.stdout, /A running log for marathon training/);
  assert.match(r.stdout, /6\. Regulated Industry\nNot applicable/);
  // --project form gives the same draft, and saving it is refused.
  const p = render(cwd, "--project", "proj", "--out", "notes.txt");
  assert.equal(p.code, 0, p.stderr);
  assert.equal(fs.readFileSync(path.join(cwd, "notes.txt"), "utf8"), r.stdout);
  const before = fs.readFileSync(memFile(cwd), "utf8");
  assert.equal(mm(cwd, "update", "--project", "proj", "--draft-file", "notes.txt").code, 7);
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);
});

// ---------------------------------------------------------------------------
// A sign-in saved by an older version: never printed, never deleted
// ---------------------------------------------------------------------------

test("read redacts a legacy sign-in and warns without printing it", (t) => {
  const cwd = workspace(t);
  writeLegacyMemory(cwd);
  const r = mm(cwd, "read", "--project", "proj", "--bundle-id", "com.example.app");
  assert.equal(r.code, 0, r.stderr);
  assertNoSecret(r.all);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.items.testCredentials, { status: "pending", value: "" });
  assert.deepEqual(out.redacted, ["testCredentials"]);
  assert.equal(out.items.appPurpose.value, "A running log for marathon training");
  assert.match(r.stderr, /Remove it by hand/);
});

test("read never prints unknown keys or secret-looking answers", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const text = fs.readFileSync(memFile(cwd), "utf8")
    .replace("lastScanToken: \"\"", `lastScanToken: ""\nreviewerPassword: ${SECRET_PASS}`)
    .replace(/appPurpose:\n    status: pending\n    value: ""/, `appPurpose:\n    status: confirmed\n    value: "pwd=${SECRET_PASS}"`);
  fs.writeFileSync(memFile(cwd), text);
  const r = mm(cwd, "read", "--project", "proj");
  assert.equal(r.code, 0, r.stderr);
  assertNoSecret(r.all);
  const out = JSON.parse(r.stdout);
  assert.equal(out.reviewerPassword, undefined);
  assert.deepEqual(out.redacted, ["appPurpose"]);
});

test("render never prints a legacy sign-in or a secret-looking answer", (t) => {
  const cwd = workspace(t);
  writeLegacyMemory(cwd);
  const r = render(cwd, "--memory-file", "proj/.appstorereject/memory.md");
  assert.equal(r.code, 0, r.stderr);
  assertNoSecret(r.all);
  assert.match(r.stdout, /3\. Sign-In\n\[TODO: enter the demo account/);
  assert.match(r.stdout, /A running log for marathon training/);
});

test("update keeps a legacy sign-in on disk (no automatic loss) and still saves other answers", (t) => {
  const cwd = workspace(t);
  writeLegacyMemory(cwd);
  const answers = writeJson(cwd, "a.json", {
    items: {
      appPurpose: { status: "confirmed", value: "A running log for marathon training and races" },
      testCredentials: { status: "confirmed", value: "login-required" },
    },
  });
  const r = mm(cwd, "update", "--project", "proj", "--answers-file", answers);
  assert.equal(r.code, 0, r.stderr);
  assertNoSecret(r.all);
  const disk = fs.readFileSync(memFile(cwd), "utf8");
  assert.ok(disk.includes(SECRET_PASS), "legacy sign-in was deleted automatically");
  assert.ok(disk.includes("A running log for marathon training and races"));
  // A draft that still carries the legacy sign-in is refused.
  fs.writeFileSync(path.join(cwd, "old-draft.txt"), `3. Test Credentials\n${SECRET_USER} / ${SECRET_PASS}\n`);
  const d = mm(cwd, "update", "--project", "proj", "--draft-file", "old-draft.txt");
  assert.equal(d.code, 7);
  assertNoSecret(d.all);
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), disk);
});

test("malformed memory never echoes its contents", (t) => {
  const cwd = workspace(t);
  init(cwd);
  fs.writeFileSync(memFile(cwd), `---\nschemaVersion: 1\nitems: [\n  ${SECRET_PASS}: {\n---\n`);
  for (const r of [
    mm(cwd, "read", "--project", "proj"),
    render(cwd, "--memory-file", "proj/.appstorereject/memory.md"),
  ]) {
    assert.equal(r.code, 5);
    assertNoSecret(r.all);
  }
});

test("an unedited legacy README is refreshed; an edited one is kept", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const readme = path.join(cwd, "proj/.appstorereject/README.md");
  fs.writeFileSync(readme, LEGACY_README);
  init(cwd);
  assert.doesNotMatch(fs.readFileSync(readme, "utf8"), /credentials in plaintext/);
  const edited = LEGACY_README + "\nMy own note.\n";
  fs.writeFileSync(readme, edited);
  init(cwd);
  assert.equal(fs.readFileSync(readme, "utf8"), edited);
});

// Every way a sign-in has been written without a "password:" label.
const LOGIN_FORMS = [
  `The password is ${SECRET_PASS}`,
  `Password ${SECRET_PASS}`,
  "Password is hunter",
  "password hunter",
  "Password\nhunter",
  `The password for the demo account is ${SECRET_PASS}`,
  `{"user": "demo", "password": "${SECRET_PASS}"}`,
  `{"demoPassword":"${SECRET_PASS}"}`,
  `{'password' : '${SECRET_PASS}'}`,
  `${SECRET_USER} / ${SECRET_PASS}`,
  `${SECRET_USER} ${SECRET_PASS}`,
  `demo / ${SECRET_PASS.replace(/-/g, "")}`,
  "Hunter2CorrectHorse",
  "pin 4821",
  "Username: demo",
];
// `value` as a YAML double-quoted string is the same as its JSON form.
const setAnswer = (text, key, value) =>
  text.replace(new RegExp(`${key}:\\n    status: pending\\n    value: ""`), () => `${key}:\n    status: confirmed\n    value: ${JSON.stringify(value)}`);

test("no form of a sign-in is saved, read back, or rendered from an ordinary answer", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const clean = fs.readFileSync(memFile(cwd), "utf8");
  for (const value of LOGIN_FORMS) {
    fs.writeFileSync(memFile(cwd), clean);
    const u = mm(cwd, "update", "--project", "proj", "--answers-file", writeJson(cwd, "a.json", { items: { externalServices: { status: "confirmed", value } } }));
    assert.equal(u.code, 7, `saved: ${value}`);
    assert.equal(fs.readFileSync(memFile(cwd), "utf8"), clean);

    fs.writeFileSync(memFile(cwd), setAnswer(clean, "externalServices", value));
    const read = mm(cwd, "read", "--project", "proj");
    assert.deepEqual(JSON.parse(read.stdout).redacted, ["externalServices"], `read: ${value}`);
    const draft = render(cwd, "--project", "proj");
    assert.match(draft.stdout, /4\. External Services\n\[TODO: this saved answer/, `rendered: ${value}`);
    for (const out of [u.all, read.all, draft.all]) assert.ok(!out.includes(value));
  }
});

test("ordinary answers that mention passwords are kept", (t) => {
  const cwd = workspace(t);
  for (const value of [
    "A password manager for families.",
    "Firebase handles password reset emails.",
    "Users sign in with an email and password, or with Apple.",
    "No password is required. Sign in uses OAuth2.",
    "The password is never stored.",
    "Stripe, Supabase, and AWS S3",
    "Recorded on iPhone 15.",
    "42",
  ]) {
    const dir = path.join(cwd, "proj/.appstorereject");
    fs.rmSync(dir, { recursive: true, force: true });
    init(cwd);
    const u = mm(cwd, "update", "--project", "proj", "--answers-file", writeJson(cwd, "a.json", { items: { appPurpose: { status: "confirmed", value } } }));
    assert.equal(u.code, 0, value);
    assert.equal(JSON.parse(mm(cwd, "read", "--project", "proj").stdout).items.appPurpose.value, value);
    assert.ok(render(cwd, "--project", "proj").stdout.includes(value));
  }
});

test("a legacy password is caught in other answers with nothing around it", (t) => {
  // A plain word no pattern could recognize.
  for (const [login, leaked] of [
    ["demo / marigold", "Ask for marigold at launch"],
    ["marigold", "marigold"],
    ["user demo, password marigold", "Stripe, marigold"],
  ]) {
    const cwd = workspace(t);
    init(cwd);
    let text = fs.readFileSync(memFile(cwd), "utf8");
    text = setAnswer(setAnswer(text, "testCredentials", login), "externalServices", leaked);
    fs.writeFileSync(memFile(cwd), text);
    const read = mm(cwd, "read", "--project", "proj");
    assert.deepEqual(JSON.parse(read.stdout).redacted, ["testCredentials", "externalServices"]);
    const draft = render(cwd, "--project", "proj");
    const u = mm(cwd, "update", "--project", "proj", "--answers-file", writeJson(cwd, "a.json", { items: { regional: { status: "confirmed", value: leaked } } }));
    assert.equal(u.code, 7);
    for (const out of [read.all, draft.all, u.all]) assert.ok(!out.includes("marigold"), out);
    assert.equal(fs.readFileSync(memFile(cwd), "utf8"), text);
  }
});

test("a draft saved by an older version is flagged, never printed, and never changed", (t) => {
  for (const login of ["demo@example.com / marigold", "marigold", "Password marigold", '{"password":"marigold"}', "The password is marigold"]) {
    const cwd = workspace(t);
    init(cwd);
    // The frontmatter was already cleaned by hand; only the draft remains.
    let text = fs.readFileSync(memFile(cwd), "utf8");
    const end = text.indexOf("\n---\n", 4) + 5;
    const body = `\n1. Screen Recording\nx\n\n3. Test Credentials\n${login}\n\n4. External Services\nStripe\n`;
    text = setAnswer(setAnswer(text.slice(0, end), "testCredentials", "login-required"), "externalServices", "Stripe and marigold") + body;
    fs.writeFileSync(memFile(cwd), text);

    const read = mm(cwd, "read", "--project", "proj");
    assert.equal(JSON.parse(read.stdout).savedDraft, true);
    assert.match(read.stderr, /draft saved by an older version/);
    const draft = render(cwd, "--project", "proj");
    fs.writeFileSync(path.join(cwd, "old.txt"), body);
    const save = mm(cwd, "update", "--project", "proj", "--draft-file", "old.txt");
    assert.equal(save.code, 7);
    const u = mm(cwd, "update", "--project", "proj", "--answers-file", writeJson(cwd, "a.json", { items: { regional: { status: "confirmed", value: "Same everywhere." } } }));
    assert.equal(u.code, 0, u.stderr);
    for (const out of [read.all, draft.all, save.all, u.all]) assert.ok(!out.includes("marigold"), out);
    assert.ok(fs.readFileSync(memFile(cwd), "utf8").endsWith(body), "the old draft was changed");
  }
});

test("a new file has no draft to flag, and errors never quote saved text", (t) => {
  const cwd = workspace(t);
  init(cwd);
  assert.equal(JSON.parse(mm(cwd, "read", "--project", "proj").stdout).savedDraft, undefined);
  // js-yaml's own message for this names the alias.
  fs.writeFileSync(memFile(cwd), "---\nschemaVersion: 1\nitems:\n  testCredentials:\n    value: *marigold\n---\n");
  for (const r of [mm(cwd, "read", "--project", "proj"), render(cwd, "--project", "proj")]) {
    assert.equal(r.code, 5);
    assert.ok(!r.all.includes("marigold"), r.all);
  }
});

// ---------------------------------------------------------------------------
// Links, shared folders, clobbering
// ---------------------------------------------------------------------------

test("a linked .appstorereject folder is refused and its target untouched", (t) => {
  const cwd = workspace(t);
  const elsewhere = path.join(cwd, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(cwd, "proj/.appstorereject"));
  for (const args of [
    ["init", "--project", "proj", "--bundle-id", "com.example.app"],
    ["read", "--project", "proj"],
  ]) {
    assert.equal(mm(cwd, ...args).code, 6, args[0]);
  }
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("a linked memory.md is never read, followed or replaced", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const victim = path.join(cwd, "victim.md");
  const original = fs.readFileSync(memFile(cwd), "utf8").replace("pending", "confirmed");
  fs.writeFileSync(victim, original);
  fs.rmSync(memFile(cwd));
  fs.symlinkSync(victim, memFile(cwd));
  const answers = writeJson(cwd, "a.json", { items: { regional: { status: "confirmed", value: "Same everywhere." } } });
  assert.equal(mm(cwd, "read", "--project", "proj").code, 6);
  assert.equal(mm(cwd, "update", "--project", "proj", "--answers-file", answers).code, 6);
  assert.equal(mm(cwd, "init", "--project", "proj", "--bundle-id", "com.example.app").code, 6);
  assert.equal(render(cwd, "--memory-file", "proj/.appstorereject/memory.md").code, 6);
  assert.equal(render(cwd, "--project", "proj").code, 6);
  assert.equal(fs.readFileSync(victim, "utf8"), original);
  assert.ok(fs.lstatSync(memFile(cwd)).isSymbolicLink());
});

test("linked input files are refused", (t) => {
  const cwd = workspace(t);
  init(cwd);
  const real = writeJson(cwd, "real.json", { items: { regional: { status: "confirmed", value: "Same." } } });
  fs.symlinkSync(real, path.join(cwd, "link.json"));
  fs.writeFileSync(path.join(cwd, "draft.txt"), "1. Screen Recording\n[TODO]\n");
  fs.symlinkSync(path.join(cwd, "draft.txt"), path.join(cwd, "draft-link.txt"));
  const before = fs.readFileSync(memFile(cwd), "utf8");
  assert.equal(mm(cwd, "update", "--project", "proj", "--answers-file", "link.json").code, 6);
  assert.equal(mm(cwd, "update", "--project", "proj", "--draft-file", "draft-link.txt").code, 7);
  assert.equal(fs.readFileSync(memFile(cwd), "utf8"), before);
});

test("render --out never replaces an existing file or writes through a link", (t) => {
  const cwd = workspace(t);
  init(cwd);
  fs.writeFileSync(path.join(cwd, "existing.txt"), "keep me");
  assert.equal(render(cwd, "--project", "proj", "--out", "existing.txt").code, 6);
  assert.equal(fs.readFileSync(path.join(cwd, "existing.txt"), "utf8"), "keep me");

  const victim = path.join(cwd, "victim.txt");
  fs.writeFileSync(victim, "keep me");
  fs.symlinkSync(victim, path.join(cwd, "out-link.txt"));
  assert.equal(render(cwd, "--project", "proj", "--out", "out-link.txt").code, 6);
  assert.equal(fs.readFileSync(victim, "utf8"), "keep me");

  // Dangling link: O_EXCL must not create the target.
  fs.symlinkSync(path.join(cwd, "created-by-link.txt"), path.join(cwd, "dangling.txt"));
  assert.equal(render(cwd, "--project", "proj", "--out", "dangling.txt").code, 6);
  assert.ok(!fs.existsSync(path.join(cwd, "created-by-link.txt")));
});

test("folders other users can change are refused", { skip: !POSIX }, (t) => {
  const cwd = workspace(t);
  const shared = path.join(cwd, "shared");
  fs.mkdirSync(path.join(shared, "proj"), { recursive: true });
  fs.chmodSync(shared, 0o777);
  t.after(() => { try { fs.chmodSync(shared, 0o700); } catch { /* already removed */ } });
  const r = mm(cwd, "init", "--project", "shared/proj", "--bundle-id", "com.example.app");
  assert.equal(r.code, 6);
  assert.ok(!fs.existsSync(path.join(shared, "proj/.appstorereject")));
  init(cwd);
  assert.equal(render(cwd, "--project", "proj", "--out", "shared/notes.txt").code, 6);
  assert.ok(!fs.existsSync(path.join(shared, "notes.txt")));
});

test("a linked .gitignore is left alone with a warning", (t) => {
  const cwd = workspace(t);
  const victim = path.join(cwd, "victim-gitignore");
  fs.writeFileSync(victim, "node_modules/\n");
  fs.symlinkSync(victim, path.join(cwd, "proj/.gitignore"));
  const r = mm(cwd, "init", "--project", "proj", "--bundle-id", "com.example.app");
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /could not update \.gitignore/);
  assert.equal(fs.readFileSync(victim, "utf8"), "node_modules/\n");
});

test(".gitignore is appended to, never rewritten, and equivalent lines count", (t) => {
  const cwd = workspace(t);
  const gi = path.join(cwd, "proj/.gitignore");
  fs.writeFileSync(gi, "node_modules/");
  init(cwd);
  assert.equal(fs.readFileSync(gi, "utf8"), "node_modules/\n.appstorereject/\n");

  const cwd2 = workspace(t);
  const gi2 = path.join(cwd2, "proj/.gitignore");
  fs.writeFileSync(gi2, "/.appstorereject\n");
  init(cwd2);
  assert.equal(fs.readFileSync(gi2, "utf8"), "/.appstorereject\n");
});

test("a linked project folder is resolved and validated as its real path", (t) => {
  const cwd = workspace(t);
  fs.symlinkSync(path.join(cwd, "proj"), path.join(cwd, "proj-link"));
  const r = mm(cwd, "init", "--project", "proj-link", "--bundle-id", "com.example.app");
  assert.equal(r.code, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(cwd, "proj/.appstorereject/memory.md")));
});
