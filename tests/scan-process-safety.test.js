"use strict";

// Offline checks that the scan scripts treat project paths as literal
// arguments. Run with: node --test tests/*.test.js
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
}
