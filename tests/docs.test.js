"use strict";

// Keeps the user-facing docs honest. Run with: node --test tests/docs.test.js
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
  "skills/appstorereject/scripts/asr-api.sh",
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
  ];
  for (const file of DOCS) {
    const text = read(file);
    for (const claim of outdated) {
      assert.doesNotMatch(text, claim, `${file} still matches ${claim}`);
    }
  }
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

test("Expo bare is detected, and the scan skill stops before using a scan", () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "asr-docs-"));
  try {
    fs.writeFileSync(path.join(project, "app.json"), '{"expo":{"ios":{}}}');
    fs.mkdirSync(path.join(project, "ios"));
    const script = "skills/appstorereject-scan/scripts/detect-platform.js";
    const out = execFileSync(process.execPath, [path.join(ROOT, script), project]);
    assert.equal(JSON.parse(out).framework, "expo_bare");
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }

  const skill = read(SCAN);
  const stop = skill.indexOf("`expo_bare` or `unknown`, stop");
  assert.ok(stop > -1, "no stop instruction");
  assert.ok(stop < skill.indexOf("/api/scans/start"), "stop comes too late");
});
