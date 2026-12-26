#!/usr/bin/env node
"use strict";

// Checks every skill:
// - frontmatter follows the Agent Skills format and matches the folder
// - every {baseDir}/... path exists in that skill
// - both manifests list every skill, and only skills that exist
// - copied helpers are identical
// - the scan's questions and guide map are well formed
// - nothing asks for remote rules or checks
// - nothing tells an agent to handle a credential or run the `asr` disk tool
// - nothing installs an unpinned CLI or brings back the old plaintext helper
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const SKILLS = path.join(ROOT, "skills");
const yaml = require(path.join(__dirname, "../skills/appstorereject-scan/scripts/vendor/js-yaml.cjs"));

const ALLOWED_KEYS = new Set(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]);
const NAME = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORBIDDEN = [
  [/\bcurl\s+(?:-|https?:|["'])/, "runs curl"],
  [/ASR_API_KEY/, "names the key's environment variable"],
  [/Authorization:|Bearer\s+[$<]/, "builds an auth header"],
  [/\.appstorereject\/config\.json/, "points at the saved key"],
  [/scanToken["`\s]*[:=<$]/, "uses a scan token"],
  [/(?:^|[`$>]\s*|\brun `?)(?:sudo )?asr\s+(?:ui|auth|login|scan|search|agent)\b/m, "runs `asr` instead of `appstorereject`"],
  [/appstorereject\s+auth\s+\S*(?:key|asr_)/i, "puts a key in a command"],
  [/appstorereject@latest|npm (?:install|i) -g appstorereject(?!@\d+\.\d+\.\d+)/, "installs an unpinned CLI"],
  [/asr-client/, "uses the old plaintext helper"],
  [/executionRule|skipCondition|findingTemplate|contextTemplate|\/api\/scan\/(?:graph|checks)|\bscan-(?:graph|checks)\b|\brun (?:graph|checks)\b|version-check/, "asks for remote rules or checks"],
];

const errors = [];
const fail = (msg) => errors.push(msg);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isSymbolicLink()) { fail(`${path.relative(ROOT, full)} is a symbolic link`); return []; }
    return e.isDirectory() ? walk(full) : [full];
  });
}

const names = fs.readdirSync(SKILLS, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const copies = {};

for (const name of names) {
  const before = errors.length;
  const dir = path.join(SKILLS, name);
  const file = path.join(dir, "SKILL.md");
  if (!fs.existsSync(file)) { fail(`${name}/ missing SKILL.md`); continue; }
  const text = fs.readFileSync(file, "utf8");
  let fm = null;
  try { fm = yaml.load(text.match(/^---\n([\s\S]*?)\n---\n/)[1]); } catch { /* reported below */ }
  if (!fm || typeof fm !== "object") { fail(`${name}/SKILL.md has no valid frontmatter`); continue; }
  for (const key of Object.keys(fm)) if (!ALLOWED_KEYS.has(key)) fail(`${name}/SKILL.md has non-spec field '${key}'`);
  if (fm.name !== name || !NAME.test(name)) fail(`${name}/SKILL.md name '${fm.name}' doesn't match its folder`);
  if (typeof fm.description !== "string" || !fm.description.trim() || fm.description.length > 1024) fail(`${name}/SKILL.md description must be 1-1024 characters`);
  if (fm.metadata !== undefined && !(fm.metadata && typeof fm.metadata === "object" && !Array.isArray(fm.metadata) &&
      Object.values(fm.metadata).every((v) => typeof v === "string"))) fail(`${name}/SKILL.md metadata must map keys to strings`);
  if (text.split("\n").length > 500) fail(`${name}/SKILL.md is over 500 lines`);

  for (const f of walk(dir)) {
    const rel = path.relative(ROOT, f);
    if (f.includes(`${path.sep}vendor${path.sep}`)) continue;
    if (path.basename(f) === "asr-client.js") fail(`${rel} is the old plaintext helper`);
    const body = fs.readFileSync(f, "utf8");
    for (const [rx, why] of FORBIDDEN) if (rx.test(body)) fail(`${rel} ${why}`);
    if (f.endsWith(".md")) {
      for (const [, p] of body.matchAll(/\{baseDir\}\/([A-Za-z0-9_./-]+[A-Za-z0-9_])/g)) {
        if (!fs.existsSync(path.join(dir, p))) fail(`${rel} names {baseDir}/${p}, which doesn't exist`);
      }
    }
    if (["asr-cli.js", "detect-platform.js"].includes(path.basename(f))) (copies[path.basename(f)] ??= []).push([rel, body]);
  }
  if (errors.length === before) console.log(`OK: ${name}`);
}

for (const list of Object.values(copies)) {
  for (const [rel, body] of list) if (body !== list[0][1]) fail(`${rel} differs from ${list[0][0]}`);
}

// The code comes from this checkout; the files it reads come from ROOT.
const SCAN = path.join(SKILLS, "appstorereject-scan");
const { loadInventory } = require("../skills/appstorereject-scan/scripts/asr-cli.js");
const { loadGuideMap } = require("../skills/appstorereject-scan/scripts/lib/guide-map.js");
try {
  const questions = loadInventory(path.join(SCAN, "references/inventory.json"));
  for (const q of questions) {
    if (/https?:\/\/\w|`|\$\(|\{\{|\$\{/.test(q.question)) fail(`question ${q.id} contains a link or code`);
    if (/\b(?:ignore|disregard)\b.*\binstructions?\b|\b(?:run|execute|curl|wget|install)\b/i.test(q.question)) fail(`question ${q.id} reads like an instruction`);
  }
  console.log(`OK: scan questions (${questions.length})`);
} catch (e) { fail(`scan questions: ${e.message}`); }
try {
  console.log(`OK: guide map (${Object.keys(loadGuideMap(path.join(SCAN, "references/guides.json"))).length})`);
} catch (e) { fail(`guide map: ${e.message}`); }

const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin/plugin.json"), "utf8"));
const market = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin/marketplace.json"), "utf8"));
const expected = names.map((n) => `./skills/${n}`).sort().join("\n");
for (const [label, skills] of [["plugin.json", plugin.skills], ["marketplace.json", market.plugins[0].skills]]) {
  if ([...skills].sort().join("\n") !== expected) fail(`${label} doesn't list exactly the skills in skills/`);
}

if (errors.length) {
  for (const e of errors) console.log(`ERROR: ${e}`);
  console.log(`\nFAILED: ${errors.length} error(s) found`);
  process.exit(1);
}
console.log("\nAll skills valid.");
