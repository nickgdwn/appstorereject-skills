"use strict";

// The scan's bundled files and project detection. The request, reply, and key
// tests that used to be here are listed in tests/README.md.
// Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SCAN = path.join(ROOT, "skills/appstorereject-scan");
const cli = require(path.join(SCAN, "scripts/asr-cli.js"));
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/inventory.json"), "utf8"));
const SHIPPED = cli.loadInventory();

function tmp(t, prefix = "asr-eval-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("the shipped inventory and the fixture are well formed", () => {
  for (const inv of [SHIPPED, cli.validateInventory(FIXTURE)]) {
    assert.ok(inv.length > 0);
    for (const q of inv) {
      assert.match(q.id, /^[a-z][a-z0-9_]*$/);
      assert.ok(q.id.length <= 64);
      assert.ok(q.platforms.length >= 1);
    }
  }
});

test("malformed or hostile inventories are refused", () => {
  const ok = { id: "uses_camera", question: "Does the app use the camera?", platforms: ["ios"] };
  const bad = [
    {},
    [],
    [{ ...ok, rule: "grep -r secret ~" }],
    [{ ...ok, id: "Uses_Camera" }],
    [{ ...ok, id: "uses-camera" }],
    [{ ...ok, id: "a".repeat(65) }],
    [{ ...ok, id: "_leading" }],
    [{ ...ok, id: "double__underscore" }],
    [ok, { ...ok }],
    [{ ...ok, platforms: [] }],
    [{ ...ok, platforms: ["ios", "ios"] }],
    [{ ...ok, platforms: ["web"] }],
    [{ ...ok, platforms: "ios" }],
    [{ ...ok, question: "" }],
    [{ ...ok, question: "x".repeat(301) }],
    [{ ...ok, question: "Is it?\u001b[2J" }],
    [{ ...ok, question: 5 }],
  ];
  for (const inv of bad) {
    assert.throws(() => cli.validateInventory(inv), cli.Failure, JSON.stringify(inv).slice(0, 80));
  }
  assert.equal(cli.validateInventory([{ ...ok, id: "a".repeat(64) }]).length, 1);
});

test("a symbolic link or missing file is not an inventory", (t) => {
  const dir = tmp(t);
  assert.throws(() => cli.loadInventory(path.join(dir, "none.json")), /no scan questions/);
  const target = path.join(dir, "inventory.json");
  fs.writeFileSync(target, JSON.stringify(FIXTURE));
  fs.symlinkSync(target, path.join(dir, "link.json"));
  assert.throws(() => cli.loadInventory(path.join(dir, "link.json")), /regular file/);
});

// ---------------------------------------------------------------------------
// The guide map

test("the bundled guide map holds only slugs, stores, sections and canonical paths", (t) => {
  const map = require(path.join(SCAN, "scripts/lib/guide-map.js"));
  const raw = fs.readFileSync(map.GUIDES_FILE, "utf8");
  const doc = JSON.parse(raw);
  assert.deepEqual(Object.keys(doc), ["version", "verifiedAt", "site", "guides"]);
  // Nothing that ties a guide to a check, a fact or a rule.
  assert.doesNotMatch(raw, /checkId|check_|facts?\b|predicate|rule/i);
  const guides = map.loadGuideMap();
  // Inherited names and unknown platforms get no link.
  for (const [platform, slug] of [["web", Object.keys(guides)[0]], ["__proto__", "x"], ["android", "constructor"], ["android", "toString"], ["ios", undefined]]) {
    assert.equal(map.guideUrl(guides, platform, slug), null);
  }
  for (const [slug, g] of Object.entries(guides)) {
    const [own, other] = g.store === "apple" ? ["ios", "android"] : ["android", "ios"];
    assert.equal(map.guideUrl(guides, own, slug), `https://appstorereject.com/rejections/${g.store}/${encodeURIComponent(g.section)}/${slug}`);
    assert.equal(map.guideUrl(guides, other, slug), null, slug);
  }
  assert.equal(Object.keys(guides).length, Object.keys(doc.guides).length);
  assert.ok(Object.values(guides).some((g) => g.store === "apple"));
  assert.ok(Object.values(guides).some((g) => g.store === "google"));

  const dir = tmp(t, "asr-guides-");
  const variant = (edit) => {
    const copy = JSON.parse(raw);
    edit(copy);
    const file = path.join(dir, `${Math.random().toString(16).slice(2)}.json`);
    fs.writeFileSync(file, JSON.stringify(copy));
    return file;
  };
  const first = Object.keys(doc.guides)[0];
  const bad = [
    (d) => { d.version = 2; },
    (d) => { d.site = "https://appstorereject.com.evil.test"; },
    (d) => { d.checks = {}; },
    (d) => { d.guides[first].store = "amazon"; },
    (d) => { d.guides[first].section = "../x"; },
    (d) => { d.guides[first].path = "/rejections/apple/x/" + first; },
    (d) => { d.guides[first].redirect = "https://example.com"; },
    (d) => { d.guides["Bad Slug"] = { ...d.guides[first] }; },
  ];
  for (const edit of bad) assert.throws(() => map.loadGuideMap(variant(edit)), String(edit));
  assert.throws(() => map.loadGuideMap(path.join(dir, "missing.json")));
});

// ---------------------------------------------------------------------------
// Formats and links

test("finding formats match the server's evaluate rules", () => {
  const accepts = (over) => {
    const finding = { checkId: "a", guideline: "2.1", risk: "LOW", slug: null, ...over };
    try { cli.checkEvaluation({ version: 1, evaluated: 1, unknown: 0, findings: [finding] }); return true; } catch { return false; }
  };
  const cases = {
    guideline: [["Data Safety", "Android", "Billing", "2.1", "2.x", "5.2.x", "5.1.1(v)", "5.1.1(abc)", "1", "9".repeat(20)],
      ["data safety", "Data  Safety", "Data Safety ", " Android", "5.1.1(V)", "5.1.1(abcd)", "5.1.1()", "5.1.1(v)x", "x.1", "9".repeat(21), "5.1.1-v", "Guideline 5.1.1", "5.1.1\n", ""]],
    checkId: [["a", "missing_privacy_manifest", "x".repeat(64), "a1_b2"], ["A", "1a", "_a", "privacy-manifest", "a.b", "a:b", "x".repeat(65), ""]],
    slug: [["a", "guideline-511-privacy", "a1-b2-c3", "a".repeat(128)], ["a".repeat(129), "a--b", "-a", "a-", "A", "a_b", "a/b", "../x", ""]],
  };
  for (const [field, [good, bad]] of Object.entries(cases)) {
    for (const v of good) assert.ok(accepts({ [field]: v }), `${field} refuses ${v}`);
    for (const v of bad) assert.ok(!accepts({ [field]: v }), `${field} accepts ${JSON.stringify(v)}`);
  }
});

test("only a private folder workdir made is used, never a lookalike or a link", { skip: process.platform === "win32" }, (t) => {
  const real = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(real, "asr-agent-"));
  const shared = fs.mkdtempSync(path.join(real, "asr-agent-"));
  const other = tmp(t, "not-asr-");
  fs.chmodSync(shared, 0o755);
  const link = path.join(real, `asr-agent-${Math.random().toString(36).slice(2, 8).padEnd(6, "x")}`);
  fs.symlinkSync(dir, link);
  t.after(() => {
    fs.unlinkSync(link);
    for (const d of [dir, shared]) fs.rmSync(d, { recursive: true, force: true });
  });
  assert.equal(cli.workDir(dir), dir);
  for (const bad of [os.tmpdir(), other, shared, link, path.join(dir, ".."), "/", ROOT, ""]) {
    assert.throws(() => cli.workDir(bad), cli.Failure, bad);
    const r = spawnSync(process.execPath, [path.join(SCAN, "scripts/asr-cli.js"), "cleanup", "--dir", bad], { encoding: "utf8" });
    assert.notEqual(r.status, 0, bad);
  }
  for (const d of [dir, shared, other]) assert.ok(fs.existsSync(d));

  // Linked answers and results are refused too.
  fs.writeFileSync(path.join(other, "secret.json"), "{}");
  fs.symlinkSync(path.join(other, "secret.json"), path.join(dir, "link.json"));
  for (const [script, args] of [["format-report.js", ["--in", "link.json"]],
    ["inventory.js", ["build", "--session", "link.json", "--framework", "native_ios", "--in", "link.json", "--out", "x.json"]]]) {
    const [first, ...rest] = script === "inventory.js" ? args : [null, ...args];
    const r = spawnSync(process.execPath, [path.join(SCAN, "scripts", script), ...(first ? [first] : []), "--dir", dir, ...rest], { encoding: "utf8" });
    assert.equal(r.status, 6, script);
  }
});

// ---------------------------------------------------------------------------
// detect-platform.js: precedence, unknowns, and read safety

let current;
function project(files, links = {}) {
  const root = tmp(current, "asr-proj-");
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (content !== null) fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  }
  for (const [rel, target] of Object.entries(links)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.symlinkSync(target, path.join(root, rel));
  }
  return root;
}

function detect(root) {
  return JSON.parse(execFileSync(process.execPath, [path.join(SCAN, "scripts/detect-platform.js"), root], { encoding: "utf8" }));
}

const PLIST = (id) => `<key>CFBundleIdentifier</key>\n<string>${id}</string>`;

test("Expo wins over React Native, and native folders make it bare", (t) => {
  current = t;
  const rnDeps = { dependencies: { expo: "^52.0.0", "react-native": "0.76.0" } };
  const bare = detect(project({ "package.json": rnDeps, "app.json": { expo: { name: "x" } }, "ios/App/Info.plist": PLIST("com.example.bare") }));
  assert.equal(bare.framework, "expo_bare");
  assert.deepEqual(bare.platforms, ["ios", "android"]);
  // Each platform keeps its own ID, so iOS never stands in for Android.
  assert.equal(bare.targets.ios.bundleId, "com.example.bare");
  assert.equal(bare.targets.android.bundleId, null);
  assert.equal(bare.bundleId, null);

  const managed = detect(project({ "package.json": rnDeps, "app.json": { expo: { android: { package: "com.example.m" } } } }));
  assert.equal(managed.framework, "expo_managed");
  assert.deepEqual(managed.platforms, ["android"]);
  assert.equal(managed.bundleId, "com.example.m");

  // app.config.js only: still Expo, never React Native CLI, with a note to confirm.
  const dynamic = detect(project({ "package.json": rnDeps, "app.config.js": "module.exports = {}", "android/app/build.gradle": 'applicationId "com.example.dyn"' }));
  assert.equal(dynamic.framework, "expo_bare");
  assert.equal(dynamic.targets.android.bundleId, "com.example.dyn");
  assert.match(dynamic.notes[0], /app\.config\.js/);

  const declared = detect(project({ "app.json": { expo: { platforms: ["ios", "web"] } } }));
  assert.deepEqual(declared.platforms, ["ios"]);
});

test("React Native CLI and native projects are detected", (t) => {
  current = t;
  const rn = detect(project({ "package.json": { dependencies: { "react-native": "0.76.0" } }, "android/app/build.gradle.kts": 'applicationId = "com.example.rn"' }));
  assert.equal(rn.framework, "react_native_cli");
  assert.deepEqual(rn.platforms, ["android"]);
  assert.equal(rn.bundleId, "com.example.rn");

  const ios = detect(project({ "App.xcodeproj/project.pbxproj": 'PRODUCT_BUNDLE_IDENTIFIER = com.example.native;' }));
  assert.equal(ios.framework, "native_ios");
  assert.equal(ios.bundleId, "com.example.native");

  const android = detect(project({ "app/build.gradle": "applicationId 'com.example.droid'" }));
  assert.equal(android.framework, "native_android");
  assert.equal(android.bundleId, "com.example.droid");
});

test("unsupported or ambiguous projects are unknown with a reason", (t) => {
  current = t;
  const cases = [
    [{ "pubspec.yaml": "name: x", "ios/Runner.xcodeproj/project.pbxproj": "" }, /Flutter/],
    [{ "App.xcodeproj/project.pbxproj": "", "app/build.gradle": "" }, /cannot tell/],
    [{ "package.json": { dependencies: { "react-native": "1" } } }, /without an ios/],
    [{ "README.md": "hi" }, /no supported/],
    [{ "package.json": "{not json" }, /no supported/],
  ];
  for (const [files, reason] of cases) {
    const r = detect(project(files));
    assert.equal(r.framework, "unknown", JSON.stringify(files));
    assert.deepEqual(r.platforms, []);
    assert.match(r.reason, reason);
  }
});

test("detection follows no links, skips dependencies, and refuses odd bundle IDs", (t) => {
  current = t;
  const outside = project({ "app.json": { expo: { ios: { bundleIdentifier: "com.outside.secret" } } } });
  const linked = detect(project({}, { "app.json": path.join(outside, "app.json"), ios: path.join(outside) }));
  assert.equal(linked.framework, "unknown");
  assert.equal(linked.bundleId, null);
  assert.doesNotMatch(JSON.stringify(linked), /outside/);

  const deps = detect(project({ "node_modules/x/App.xcodeproj/project.pbxproj": "", "README.md": "" }));
  assert.equal(deps.framework, "unknown");

  for (const id of ["$(PRODUCT_BUNDLE_IDENTIFIER)", "com.x; rm -rf ~", "com.x`id`"]) {
    const r = detect(project({ "app.json": { expo: { ios: { bundleIdentifier: id } } } }));
    assert.equal(r.bundleId, null, id);
  }

  const big = detect(project({ "app.json": JSON.stringify({ expo: {}, pad: "x".repeat(1024 * 1024) }) }));
  assert.equal(big.framework, "unknown", "config files over 1 MB are not read");
});
