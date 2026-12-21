"use strict";

// Keeps the user-facing docs honest. Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const SCAN = "skills/appstorereject-scan/SKILL.md";
const DOCS = [
  "README.md",
  "skills/appstorereject/SKILL.md",
  SCAN,
  "skills/appstorereject-resolve/SKILL.md",
  "skills/appstorereject/scripts/asr-client.js",
  "skills/appstorereject-scan/scripts/templates/README.md.tpl",
];

test("docs do not repeat outdated claims", () => {
  const outdated = [
    /1 app, 1 scan/i,
    /never leaves? your machine/i,
    /no code leaves the machine/i,
    /summary only/i,
    /scan summaries/i,
    /full resolution (details|steps)[^.]*(require|set up)/i,
    /auth: full details/i,
    /bash` 4\+/,
    /include upgrade URL/i,
    /settings\/subscription/,
    // A local model sends nothing to a provider.
    /under your model provider's data terms/i,
    /does send what it reads to its model provider/i,
    // The agent no longer handles the key.
    /can appear in your agent's context/i,
    /Manage API keys through the API/i,
    // The scan no longer downloads checks, rules, or version messages.
    /check definitions/i,
    /downloading its checks/i,
    /list of checks\. It is not in this repository/i,
    /fall back to `curl`/i,
  ];
  for (const file of DOCS) {
    const text = read(file);
    for (const claim of outdated) {
      assert.doesNotMatch(text, claim, `${file} still matches ${claim}`);
    }
  }
});

test("README does not present the helper as a security boundary", () => {
  const readme = read("README.md");
  assert.doesNotMatch(readme, /key never appears/i);
  assert.doesNotMatch(readme, /an agent cannot/i);
  assert.doesNotMatch(readme, /after you agree/i);
  assert.match(readme, /the helper reads the key itself/i);
  assert.match(readme, /In the normal flow, the key stays out of command arguments and your agent's context/);
  assert.match(readme, /not a security boundary/);
  assert.match(readme, /could still read the key/);
  assert.match(readme, /cannot prove that you approved/);
});

test("README and scan skill state the free allowance", () => {
  for (const file of ["README.md", SCAN]) {
    assert.match(read(file), /3 apps/, file);
    assert.match(read(file), /12 scans per calendar month/, file);
  }
});

test("README install commands name skills and a plugin that exist", () => {
  const readme = read("README.md");
  const named = [...readme.matchAll(/--skill ([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(named.length > 0);
  for (const name of named) {
    assert.ok(fs.existsSync(path.join(ROOT, "skills", name, "SKILL.md")), name);
  }
  const market = JSON.parse(read(".claude-plugin/marketplace.json"));
  const plugin = `${market.plugins[0].name}@${market.name}`;
  assert.ok(readme.includes(`/plugin install ${plugin}`), plugin);
});

// Runs a scanner helper script and returns its parsed JSON output.
function runHelper(name, args) {
  const script = path.join(ROOT, "skills/appstorereject-scan/scripts", name);
  return JSON.parse(execFileSync(process.execPath, [script, ...args]));
}

test("helpers carry an Expo bare project from detection to the report", () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "asr-docs-"));
  try {
    const expo = { ios: { bundleIdentifier: "com.example.bare" } };
    fs.writeFileSync(path.join(project, "app.json"), JSON.stringify({ expo }));
    fs.mkdirSync(path.join(project, "ios"));
    const detected = runHelper("detect-platform.js", [project]);
    assert.equal(detected.framework, "expo_bare");
    assert.equal(detected.bundleId, "com.example.bare");
    assert.deepEqual(detected.platforms, ["ios"]);

    const result = path.join(project, "result.json");
    fs.writeFileSync(result, JSON.stringify({
      ok: true, status: 200, endpoint: "scan-evaluate",
      result: { version: 1, findings: [], evaluated: 3, unknown: 0 },
    }));
    const report = runHelper("format-report.js", [
      "--result-file", result, "--scan-token", "tok_1", "--bundle-id", detected.bundleId,
      "--platform", "ios", "--framework", detected.framework,
    ]);
    // The granular framework is sent as is.
    assert.equal(report.analyticsPayload.framework, "expo_bare");
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test("scan skill runs Expo bare through the normal flow", () => {
  const skill = read(SCAN);
  const builds = skill.match(/^ *node [^\n]*inventory\.js build[^\n]*$/gm);
  assert.equal(builds.length, 1, "expected one evaluate request build");
  assert.match(builds[0], /--framework <framework from step 1>/);
  assert.match(builds[0], /--scan-token <scanToken>/);
  assert.ok(skill.indexOf(builds[0]) > skill.indexOf("send scan-start"));
  assert.ok(skill.indexOf("send scan-evaluate") > skill.indexOf(builds[0]));
  assert.doesNotMatch(skill, /support-probe|Invalid scan token|framework must be one of/);
  assert.match(skill, /Expo is detected before React Native/);
});

test("scan skill downloads no rules and has no fallback", () => {
  const skill = read(SCAN);
  assert.doesNotMatch(skill, /asr-client\.js get /, "the scan makes no lookups");
  assert.match(skill, /\{baseDir\}\/references\/inventory\.json/);
  assert.match(skill, /No fallback/);
  assert.match(skill, /Never invent findings/);
  for (const secret of [".env*", "*.p8", "*.keystore", "google-services.json", ".appstorereject/"]) {
    assert.ok(skill.includes(`\`${secret}\``), `scan skill does not rule out ${secret}`);
  }
});

test("scan skill still stops on unknown projects before using a scan", () => {
  const skill = read(SCAN);
  const stop = skill.indexOf("`framework` is `unknown`, stop");
  assert.ok(stop > -1, "no stop instruction");
  const start = skill.indexOf("send scan-start");
  assert.ok(start > -1, "no scan start");
  assert.ok(stop < start, "stop comes too late");
});

test("docs list Expo bare as supported and describe no separate check", () => {
  for (const file of ["README.md", SCAN]) {
    const text = read(file);
    assert.match(text, /`ios\/` or `android\/` folder \(bare workflow or prebuild\)/, file);
    assert.match(text, /Flutter/, file);
    assert.doesNotMatch(text, /support check|API accepts/i, file);
  }
});

test("release guidance ships the skill only after the app backend", () => {
  const guide = read("RELEASING.md");
  assert.match(guide, /expo_bare/);
  assert.match(guide, /deploy the app backend[\s\S]*merge[^\n]*`main`/i);
  assert.match(read("README.md"), /\]\(RELEASING\.md\)/);
});

const manifest = () => JSON.parse(read(".claude-plugin/plugin.json"));
const PUBLISHED = ["appstorereject", "appstorereject-scan", "appstorereject-resolve"];

function description(skill) {
  const file = path.join(ROOT, "skills/appstorereject-scan/scripts/vendor/js-yaml.cjs");
  const [, frontmatter] = read(`skills/${skill}/SKILL.md`).split(/^---$/m);
  const data = require(file).load(frontmatter);
  assert.equal(data.name, skill);
  return data.description;
}

test("published skill and plugin descriptions cover both stores", () => {
  const market = JSON.parse(read(".claude-plugin/marketplace.json"));
  const texts = [
    ...PUBLISHED.map((skill) => [skill, description(skill)]),
    ["plugin.json", manifest().description],
    ["marketplace entry", market.plugins[0].description],
    ["marketplace", market.metadata.description],
  ];
  for (const [label, text] of texts) {
    assert.ok(text.length <= 1024, `${label} is too long`);
    assert.match(text, /App Store/, label);
    assert.match(text, /Google Play/, label);
  }
});

test("plugin and marketplace versions agree and moved past 1.0.0", () => {
  const market = JSON.parse(read(".claude-plugin/marketplace.json"));
  assert.match(manifest().version, /^\d+\.\d+\.\d+$/);
  assert.notEqual(manifest().version, "1.0.0");
  assert.equal(market.version, manifest().version);
  assert.equal(market.plugins[0].version, manifest().version);
});

test("plugin ships a square directory icon and https listing links", () => {
  const png = fs.readFileSync(path.join(ROOT, manifest().icon));
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  assert.equal(width, height);
  assert.ok(width >= 512 && width <= 2048, `icon is ${width}px`);
  assert.ok(png.length < 2 * 1024 * 1024);
  for (const key of ["documentationUrl", "supportUrl", "privacyPolicyUrl", "termsOfServiceUrl"]) {
    assert.match(manifest()[key], /^https:\/\//, key);
  }
});

test("install commands pin the package they run", () => {
  for (const file of DOCS) {
    assert.doesNotMatch(read(file), /npx (-y )?skills(?!@\d+\.\d+\.\d+)[ `]+(add|update)/, file);
  }
});

test("every skill's API helper calls the documented host", () => {
  for (const skill of PUBLISHED) {
    const script = read(`skills/${skill}/scripts/asr-client.js`);
    assert.match(script, /const API_HOST = "api\.appstorereject\.com";/, skill);
  }
});

test("the skill validator passes: spec frontmatter, files, inventory, no remote rules", () => {
  const out = execFileSync(process.execPath, [path.join(ROOT, "scripts/validate-skills.js")], { encoding: "utf8" });
  assert.match(out, /All skills valid\./);
});

// Every shipped text file: docs, scripts, and templates (not vendored code).
function shipped(dir = "skills") {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "vendor" ? [] : shipped(file);
    return /\.(md|js|json|tpl)$/.test(e.name) ? [file] : [];
  });
}

test("nothing shipped asks for a sign-in or says one is saved", () => {
  const stale = [
    /paste credentials/i,
    /how does a reviewer log ?in/i,
    /credentials (in|inside) (app review )?notes/i,
    /(login|sign-in|credentials) is stored/i,
    /stored in that file in \*\*plain text\*\*/i,
    /saved in plain text/i,
    /throwaway test (account|login)/i,
    /test credentials/i,
  ];
  // inventory.json holds the backend's questions about app code, not prompts.
  for (const file of ["README.md", ...shipped().filter((f) => !f.endsWith("/references/inventory.json"))]) {
    for (const claim of stale) assert.doesNotMatch(read(file), claim, `${file} still matches ${claim}`);
  }
});

test("scan skill's notes step: consent, sign-in flag only, helpers only", () => {
  const skill = read(SCAN);
  assert.match(skill, /Never ask for, accept, repeat, or save a reviewer's or anyone's user name or password/);
  assert.match(skill, /`\.appstorereject\/` only through its helpers/);
  const step = skill.slice(skill.indexOf("### 6a."), skill.indexOf("### 7."));
  assert.ok(step.indexOf("Shall I go ahead?") > -1);
  assert.ok(step.indexOf("Shall I go ahead?") < step.indexOf("manage-memory.js read"), "consent comes too late");
  for (const text of ["`login-required`", "`no-login-required`", "App Store Connect → App Review Information → Sign-In Information",
    "`redacted`", "memory.md.bak", "memory.md.broken", "Exit `6`", "Exit `7`"]) {
    assert.ok(step.includes(text), `Step 6a lacks ${text}`);
  }
  assert.match(step, /render-notes-draft\.js --project \.\/ --features-file <scanDir>\/recording-features\.json --out <scanDir>\/notes-draft\.txt\n/);
  assert.doesNotMatch(step, /--memory-file|^ *> <scanDir>|notes-draft[^ \n]* *> /m);
});

test("the notes step runs for iOS first submissions only", () => {
  const skill = read(SCAN);
  const step = skill.slice(skill.indexOf("### 6a."), skill.indexOf("### 7."));
  const gate = step.slice(0, step.indexOf("0. **Ask before saving anything.**"));
  assert.match(gate, /^### 6a\. iOS First-Submission Q&A$/m);
  assert.match(gate, /only when this scan's platform is `ios` and `scanType` is `first_submission`/);
  assert.match(gate, /An Android scan or an update skips this step entirely/);
  const readme = read("README.md");
  assert.match(readme, /On an iOS first submission, the scan can prepare notes for App Review/);
  assert.doesNotMatch(readme, /on a first submission/i, "README offers notes beyond iOS");
});

test("README describes the notes files and the sign-in rule", () => {
  const readme = read("README.md");
  assert.match(readme, /Sign-in details are never saved/);
  assert.match(readme, /App Store Connect → App Review Information → Sign-In Information/);
  assert.match(readme, /It asks first/);
  assert.match(readme, /memory\.md\.bak` and `memory\.md\.broken/);
});
