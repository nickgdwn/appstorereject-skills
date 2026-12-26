"use strict";

// What a scan report says, and never says. Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SCAN = path.join(ROOT, "skills/appstorereject-scan");
const node = (name, args) => {
  const r = spawnSync(process.execPath, [path.join(SCAN, "scripts", name), ...args], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return JSON.parse(r.stdout);
};
const NO_CLEARANCE = /\b(passed|passes|ready to submit|will be approved|looks good|no issues|no risks)\b/i;

function report(t, ids, { evaluated = ids.length, unknown = 0, platform = "ios", framework = "expo_managed" } = {}) {
  const { dir } = node("asr-cli.js", ["workdir"]);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const findings = ids.map((checkId) => ({ checkId, guideline: "2.1", risk: "MED", slug: null }));
  fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify({
    operation: "evaluate", sessionId: "5f0c6a52-7f0e-4c0b-9d53-0f6b1f3f2a11", platform, framework,
    result: { version: 1, findings, evaluated, unknown },
  }));
  return node("format-report.js", ["--dir", dir, "--in", "result.json"]);
}
const helpOf = (out) => Object.fromEntries(out.checkHelp.map((h) => [h.checkId, `${h.label} ${h.help}`]));

test("the Expo iOS next step names no check, question, or cause", (t) => {
  const ids = JSON.parse(fs.readFileSync(path.join(SCAN, "references/inventory.json"), "utf8")).map((q) => q.id);
  for (const framework of ["expo_managed", "expo_bare"]) {
    const { nextStep } = report(t, [], { evaluated: 5, unknown: 1, framework });
    assert.match(nextStep, /Xcode/);
    assert.doesNotMatch(nextStep, /\bbecause\b|\bcaused\b|\bthe reason\b/i);
    for (const id of ["missing_privacy_manifest", "undeclared_data_collection", "missing_purpose_strings", ...ids]) assert.ok(!nextStep.includes(id), id);
    assert.doesNotMatch(nextStep, NO_CLEARANCE);
  }
});

test("no scan status reads like clearance", (t) => {
  const status = (ids, o) => report(t, ids, o).summary;
  const many = status([], { evaluated: 5, unknown: 3 });
  assert.equal(many.complete, false);
  assert.match(many.status, /^Incomplete scan: 3 checks could not be settled/);
  assert.match(many.status, /not clear/i);
  const one = status(["account_deletion"], { evaluated: 5, unknown: 1 });
  assert.match(one.status, /^Incomplete scan: 1 check could not be settled/);
  const none = status([], { evaluated: 0 });
  assert.equal(none.complete, false);
  const full = status([], { evaluated: 5 });
  assert.equal(full.complete, true);
  assert.match(full.status, /does not mean.*approve/i);
  for (const s of [many, one, none, full]) assert.doesNotMatch(s.status, NO_CLEARANCE);
});

test("help text matches what the scan asks", (t) => {
  const ios = helpOf(report(t, ["missing_purpose_strings", "missing_export_compliance", "broken_links",
    "missing_privacy_manifest", "third_party_sdk_privacy", "undeclared_data_collection"]));
  assert.match(ios.missing_purpose_strings, /vague, generic or missing/i);
  assert.match(ios.missing_purpose_strings, /expo-camera[^.]*generic/i);
  assert.match(ios.missing_export_compliance, /verify/i);
  for (const host of [".invalid", "example.com", "example.org", "example.net", ".example", ".test", "localhost"]) assert.ok(ios.broken_links.includes(host), host);
  for (const id of ["missing_privacy_manifest", "third_party_sdk_privacy", "undeclared_data_collection"]) assert.match(ios[id], /generated|merged/i, id);

  // The questions judge wording for exactly these two strings, and the help says so.
  const inventory = JSON.parse(fs.readFileSync(path.join(SCAN, "references/inventory.json"), "utf8"));
  const judged = new Set(inventory.filter((q) => /_usage_description$/.test(q.id) && /that says what the app uses/.test(q.question))
    .map((q) => q.id.match(/_has_(.+)_usage_description$/)[1]));
  assert.deepEqual([...judged].sort(), ["camera", "microphone"]);
  assert.match(ios.missing_purpose_strings, /asks about the wording of the camera and microphone strings/);
  assert.doesNotMatch(ios.missing_purpose_strings, /only asks whether each string/);

  const android = helpOf(report(t, ["target_sdk_outdated", "missing_purpose_strings"], { platform: "android" }));
  assert.match(android.target_sdk_outdated, /Wear OS and Android Automotive OS[^.;]*35/);
  assert.match(android.target_sdk_outdated, /Android TV and Android XR[^.;]*34/);
  assert.match(android.target_sdk_outdated, /Expo SDK 54[^.]*36/);
  assert.doesNotMatch(android.missing_purpose_strings, /purpose string|expo-camera/i);
});
