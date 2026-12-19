"use strict";

// Offline checks that the scan scripts treat paths and patterns as literal
// arguments. Run with: node --test tests/scan-process-safety.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const SCRIPTS = path.resolve(__dirname, "../skills/appstorereject-scan/scripts");

// "$UNSET_NAME" is an ordinary directory name that a shell would rewrite.
const PROJECT_NAMES = ["plain", "My Cool App", "My $UNSET_NAME App", "-leading-hyphen"];

function write(root, relativePath, content = "") {
  const file = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "asr-scan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(cwd, script, args) {
  return JSON.parse(
    execFileSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
  );
}

function evaluate(cwd, projectArg, condition) {
  write(cwd, "graph.json", JSON.stringify({
    sections: [{ section: "1", label: "Test", skipCondition: { allOf: [condition] } }],
  }));
  return run(cwd, "evaluate-section.js", [projectArg, "--graph-file", "graph.json"]).results[0];
}

for (const name of PROJECT_NAMES) {
  test(`detect-platform reads a native iOS project at "${name}"`, (t) => {
    const cwd = tempDir(t);
    const root = path.join(cwd, name);
    write(root, "App.xcodeproj/project.pbxproj");
    write(root, "App/Info.plist", "<key>CFBundleIdentifier</key>\n<string>com.example.app</string>");

    const result = run(cwd, "detect-platform.js", [name]);

    assert.equal(result.framework, "native_ios");
    assert.equal(result.bundleId, "com.example.app");
  });

  test(`evaluate-section finds imports and files at "${name}"`, (t) => {
    const cwd = tempDir(t);
    write(path.join(cwd, name), "src/pay.swift", "import StoreKit\n");

    const byImport = evaluate(cwd, name, { noImports: ["StoreKit"] });
    const byFile = evaluate(cwd, name, { noFiles: ["*.swift"] });

    assert.equal(byImport.skip, false);
    assert.match(byImport.reason, /^Found StoreKit in .*src\/pay\.swift$/);
    assert.equal(byFile.skip, false);
    assert.match(byFile.reason, /^Found \*\.swift at .*src\/pay\.swift$/);
  });
}

test("evaluate-section searches for a pattern that starts with a hyphen", (t) => {
  const cwd = tempDir(t);
  write(path.join(cwd, "app"), "a.js", "run('--enable-thing');\n");

  const result = evaluate(cwd, "app", { noImports: ["--enable-thing"] });

  assert.equal(result.skip, false);
  assert.match(result.reason, /^Found --enable-thing in app\/a\.js$/);
});

test("evaluate-section skips a section when nothing matches", (t) => {
  const cwd = tempDir(t);
  write(path.join(cwd, "app"), "a.js", "const a = 1;\n");

  const result = evaluate(cwd, "app", { noImports: ["StoreKit"], noFiles: ["*.swift"] });

  assert.equal(result.skip, true);
});

test(
  "evaluate-section keeps a file match when another folder is unreadable",
  { skip: process.getuid?.() === 0 },
  (t) => {
    const cwd = tempDir(t);
    write(path.join(cwd, "app"), "found.swift");
    const locked = path.join(cwd, "app", "locked");
    fs.mkdirSync(locked, { mode: 0o000 });
    t.after(() => fs.existsSync(locked) && fs.chmodSync(locked, 0o700));

    const result = evaluate(cwd, "app", { noFiles: ["found.swift"] });
    fs.chmodSync(locked, 0o700);

    assert.equal(result.reason, "Found found.swift at app/found.swift");
  }
);
