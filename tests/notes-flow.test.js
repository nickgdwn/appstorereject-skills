"use strict";

// Runs the first-submission notes flow offline, using the commands exactly as
// the scan skill's references/app-review-notes.md writes them: a real project folder reached through a
// symbolic link, and a scan folder made by `workdir` in the system temp folder.
// The project is under the home folder: the helpers refuse projects in /tmp.
// Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { projectTemp } = require("./project-temp");

const ROOT = path.resolve(__dirname, "..");
const BASE = path.join(ROOT, "skills/appstorereject-scan");
const SKILL = fs.readFileSync(path.join(BASE, "SKILL.md"), "utf8");
const STEP = fs.readFileSync(path.join(BASE, "references/app-review-notes.md"), "utf8");
const POSIX = process.platform !== "win32";

// The bash blocks in the notes steps, without their list indentation.
const BLOCKS = [...STEP.matchAll(/^( *)```bash\n([\s\S]*?)^ *```$/gm)]
  .map(([, indent, body]) => body.replace(new RegExp(`^${indent}`, "gm"), ""));

function block(needle) {
  const found = BLOCKS.filter((b) => b.includes(needle));
  assert.equal(found.length, 1, `the notes steps need one bash block with ${needle}`);
  return found[0];
}

const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;

function sh(cwd, command, vars) {
  const filled = command
    .replaceAll("{baseDir}", quote(BASE))
    .replaceAll("<scanDir>", vars.scanDir)
    .replaceAll("<bundleId>", "com.example.app");
  // The skill has the agent write the answers with its file tool.
  if (command.includes("--answers-file")) fs.writeFileSync(path.join(vars.scanDir, "memory-answers.json"), vars.payload ?? "{}");
  const r = spawnSync("bash", ["-c", filled], { cwd, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, all: r.stdout + r.stderr };
}

// A project folder and a symbolic link to it, plus a scan folder from `workdir`.
function setup(t) {
  const root = projectTemp(t);
  const real = path.join(root, "app");
  fs.mkdirSync(real, { mode: 0o700 });
  fs.writeFileSync(path.join(real, "package.json"), JSON.stringify({ dependencies: { "react-native-iap": "1.0.0" } }));
  const cwd = path.join(root, "app-link");
  fs.symlinkSync(real, cwd);
  const made = spawnSync(process.execPath, [path.join(BASE, "scripts/asr-cli.js"), "workdir"], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const scanDir = JSON.parse(made.stdout).dir;
  assert.doesNotMatch(scanDir, /[\s'"$`\\]/, "the commands put <scanDir> in unquoted");
  t.after(() => fs.rmSync(scanDir, { recursive: true, force: true }));
  return { root, real, cwd, scanDir };
}

function start(cwd, vars) {
  assert.equal(sh(cwd, block("manage-memory.js read"), vars).code, 2);
  const init = sh(cwd, block("manage-memory.js init"), vars);
  assert.equal(init.code, 0, init.stderr);
  const detect = sh(cwd, block("detect-recording-features.js"), vars);
  assert.equal(detect.code, 0, detect.stderr);
}

const answers = (items) => JSON.stringify({ items });
const confirmed = (value) => ({ status: "confirmed", value });
const memoryOf = (real) => path.join(real, ".appstorereject/memory.md");

test("the notes commands run from a linked project folder to a saved draft", { skip: !POSIX }, (t) => {
  const { real, cwd, scanDir } = setup(t);
  const vars = {
    scanDir,
    payload: answers({
      appPurpose: confirmed("A running log that doesn't need $HOME or `ls`"),
      testCredentials: confirmed("login-required"),
      externalServices: confirmed("Apple in-app purchases only"),
      regional: confirmed("Consistent globally."),
      regulated: { status: "na", value: "" },
      screenRecording: { status: "pending", value: "" },
    }),
  };
  start(cwd, vars);
  const save = sh(cwd, block("--answers-file"), vars);
  assert.equal(save.code, 0, save.stderr);

  const render = block("render-notes-draft.js");
  const done = sh(cwd, render, vars);
  assert.equal(done.code, 0, done.stderr);
  const draftFile = path.join(scanDir, "notes-draft.txt");
  const draft = fs.readFileSync(draftFile, "utf8");
  assert.match(draft, /A running log that doesn't need \$HOME or `ls`/);
  assert.match(draft, /3\. Sign-In\nSign-in is required\./);
  assert.match(draft, /App Store Connect → App Review Information → Sign-In Information/);
  assert.match(draft, /purchase \/ IAP flow/);
  assert.equal(fs.statSync(draftFile).mode & 0o777, 0o600);
  // The draft stays in the scan folder. It's never saved in the project.
  assert.ok(!fs.readFileSync(memoryOf(real), "utf8").includes("3. Sign-In"));
  assert.equal(fs.readFileSync(path.join(real, ".gitignore"), "utf8"), ".appstorereject/\n");

  // Rendering again never replaces the first draft; a new name works.
  const [renderOnly] = render.split("\n");
  const again = sh(cwd, renderOnly, vars);
  assert.equal(again.code, 6);
  assert.match(again.stderr, /already exists/);
  assert.equal(fs.readFileSync(draftFile, "utf8"), draft);
  const second = sh(cwd, render.replaceAll("notes-draft.txt", "notes-draft-2.txt"), vars);
  assert.equal(second.code, 0, second.stderr);

  // Without detected features: the flag left out, or naming a missing file.
  const noFlag = renderOnly.replace(" --features-file <scanDir>/recording-features.json", "")
    .replace("notes-draft.txt", "notes-draft-3.txt");
  assert.ok(!noFlag.includes("--features-file"));
  fs.rmSync(path.join(scanDir, "recording-features.json"));
  for (const command of [noFlag, renderOnly.replace("notes-draft.txt", "notes-draft-4.txt")]) {
    const r = sh(cwd, command, vars);
    assert.equal(r.code, 0, r.stderr);
  }
  assert.match(fs.readFileSync(path.join(scanDir, "notes-draft-4.txt"), "utf8"), /show launch \+ main flow/);

  const cleanup = SKILL.match(/^node \{baseDir\}\/scripts\/asr-cli\.js cleanup --dir <scanDir>$/m)[0];
  assert.equal(sh(cwd, cleanup, vars).code, 0);
  assert.ok(!fs.existsSync(scanDir));
});

test("notes with a login saved by an older version: redacted, kept, never drafted", { skip: !POSIX }, (t) => {
  const { real, cwd, scanDir } = setup(t);
  const vars = {
    scanDir,
    payload: answers({ appPurpose: confirmed("A running log for marathons"), testCredentials: confirmed("login-required") }),
  };
  start(cwd, vars);
  const legacy = "demo@example.com / Hunter2-Horse";
  fs.writeFileSync(memoryOf(real), fs.readFileSync(memoryOf(real), "utf8")
    .replace('testCredentials:\n    status: pending\n    value: ""', `testCredentials:\n    status: confirmed\n    value: "${legacy}"`));

  const outputs = [];
  const step = (command) => {
    const r = sh(cwd, command, vars);
    outputs.push(r.all);
    assert.equal(r.code, 0, r.stderr);
    return r;
  };
  assert.deepEqual(JSON.parse(step(block("manage-memory.js read")).stdout).redacted, ["testCredentials"]);
  step(block("--answers-file"));
  step(block("render-notes-draft.js"));
  const draft = fs.readFileSync(path.join(scanDir, "notes-draft.txt"), "utf8");
  assert.match(draft, /3\. Sign-In\n\[TODO: enter the demo account/);
  assert.ok(fs.readFileSync(memoryOf(real), "utf8").includes(legacy), "the saved login was removed");
  for (const text of [...outputs, draft]) assert.ok(!text.includes("Hunter2") && !text.includes("demo@example.com"));
});

test("the notes refusals: exit 7 saves nothing, exit 6 leaves links alone", { skip: !POSIX }, (t) => {
  const { root, real, cwd, scanDir } = setup(t);
  const vars = { scanDir, payload: answers({ appPurpose: confirmed("password: Hunter2-Horse") }) };
  start(cwd, vars);
  const before = fs.readFileSync(memoryOf(real), "utf8");
  const refused = sh(cwd, block("--answers-file"), vars);
  assert.equal(refused.code, 7);
  assert.ok(!refused.all.includes("Hunter2"));
  assert.equal(fs.readFileSync(memoryOf(real), "utf8"), before);

  const victim = path.join(root, "victim.md");
  fs.writeFileSync(victim, before);
  fs.rmSync(memoryOf(real));
  fs.symlinkSync(victim, memoryOf(real));
  assert.equal(sh(cwd, block("manage-memory.js read"), vars).code, 6);
  assert.equal(sh(cwd, block("--answers-file"), { scanDir, payload: answers({}) }).code, 6);
  assert.equal(sh(cwd, block("render-notes-draft.js"), vars).code, 6);
  assert.ok(!fs.existsSync(path.join(scanDir, "notes-draft.txt")));
  assert.equal(fs.readFileSync(victim, "utf8"), before);
});

test("the developer can start over after moving a file aside", { skip: !POSIX }, (t) => {
  const { real, cwd, scanDir } = setup(t);
  const vars = { scanDir };
  start(cwd, vars);
  for (const [suffix, text, code] of [
    ["bak", fs.readFileSync(memoryOf(real), "utf8").replace("com.example.app", "com.example.old"), 3],
    ["broken", "---\nitems: [\n---\n", 5],
  ]) {
    fs.writeFileSync(memoryOf(real), text);
    assert.equal(sh(cwd, block("manage-memory.js read"), vars).code, code);
    // The skill leaves this move to the developer.
    fs.renameSync(memoryOf(real), `${memoryOf(real)}.${suffix}`);
    assert.equal(sh(cwd, block("manage-memory.js init"), vars).code, 0);
    assert.equal(sh(cwd, block("manage-memory.js read"), vars).code, 0);
    assert.equal(fs.readFileSync(`${memoryOf(real)}.${suffix}`, "utf8"), text);
  }
});
