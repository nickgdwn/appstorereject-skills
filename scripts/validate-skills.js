#!/usr/bin/env node
"use strict";

// Checks every skill against the Agent Skills format that skills.sh, Tessl,
// and Claude Code read, plus this repository's own safety rules:
// - frontmatter holds only spec fields; name matches the folder; description fits
// - every {baseDir}/... path a skill names exists in that skill
// - the scan inventory and guide map are well formed
// - no shipped file asks for remote rules, checks, or version messages
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SKILLS = path.join(ROOT, "skills");
const yaml = require(path.join(SKILLS, "appstorereject-scan/scripts/vendor/js-yaml.cjs"));
const client = require(path.join(SKILLS, "appstorereject/scripts/asr-client.js"));

const ALLOWED_KEYS = new Set(["name", "description", "license", "compatibility", "metadata", "allowed-tools"]);
const NAME = /^(?=.{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FORBIDDEN = [
  /executionRule/, /skipCondition/, /findingTemplate/, /contextTemplate/,
  /\/api\/scan\/(graph|checks)/, /\/api\/skill\/version-check/,
  /\bscan-(graph|checks)\b/, /\bversion-check\b/,
];

const errors = [];
const fail = (msg) => errors.push(msg);

function walkFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isSymbolicLink()) fail(`${path.relative(ROOT, full)} is a symbolic link`);
    else if (e.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

for (const name of fs.readdirSync(SKILLS).sort()) {
  const dir = path.join(SKILLS, name);
  if (!fs.statSync(dir).isDirectory()) continue;
  const file = path.join(dir, "SKILL.md");
  if (!fs.existsSync(file)) { fail(`${name}/ missing SKILL.md`); continue; }
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) { fail(`${name}/SKILL.md has no frontmatter`); continue; }
  let fm;
  try { fm = yaml.load(m[1]); } catch (e) { fail(`${name}/SKILL.md frontmatter is not YAML`); continue; }
  for (const key of Object.keys(fm || {})) {
    if (!ALLOWED_KEYS.has(key)) fail(`${name}/SKILL.md frontmatter has non-spec field '${key}' (put it under metadata)`);
  }
  if (fm.name !== name) fail(`${name}/SKILL.md name '${fm.name}' doesn't match directory`);
  if (!NAME.test(String(fm.name))) fail(`${name}/SKILL.md name is not lowercase-hyphenated, 1-64 characters`);
  if (typeof fm.description !== "string" || !fm.description.trim() || fm.description.length > 1024) {
    fail(`${name}/SKILL.md description must be 1-1024 characters`);
  }
  if (fm.metadata !== undefined) {
    const ok = fm.metadata && typeof fm.metadata === "object" && !Array.isArray(fm.metadata) &&
      Object.values(fm.metadata).every((v) => typeof v === "string");
    if (!ok) fail(`${name}/SKILL.md metadata must map keys to strings`);
  }
  if (text.split("\n").length > 500) fail(`${name}/SKILL.md is over 500 lines`);
  for (const [, rel] of text.matchAll(/\{baseDir\}\/([A-Za-z0-9_./-]+[A-Za-z0-9_])/g)) {
    if (!fs.existsSync(path.join(dir, rel))) fail(`${name}/SKILL.md names {baseDir}/${rel}, which does not exist`);
  }
  for (const f of walkFiles(dir)) {
    if (f.includes(`${path.sep}vendor${path.sep}`) || !/\.(md|js|json|tpl)$/.test(f)) continue;
    const body = fs.readFileSync(f, "utf8");
    for (const rx of FORBIDDEN) {
      if (rx.test(body)) fail(`${path.relative(ROOT, f)} mentions ${rx} (remote rules are not allowed)`);
    }
  }
  if (!errors.some((e) => e.startsWith(`${name}/`))) console.log(`OK: ${name}`);
}

try {
  const inv = client.loadInventory(path.join(SKILLS, "appstorereject-scan/references/inventory.json"));
  for (const q of inv) {
    // Factual questions only: no links to follow, shell syntax, or templates.
    if (/https?:\/\/\w|`|\$\(|\{\{|\$\{/.test(q.question)) fail(`inventory question ${q.id} contains a link or code`);
    if (/\b(ignore|disregard)\b.*\binstructions?\b|\b(run|execute|curl|wget|install)\b/i.test(q.question)) {
      fail(`inventory question ${q.id} reads like an instruction`);
    }
  }
  console.log(`OK: scan inventory (${inv.length} questions)`);
} catch (e) {
  fail(`scan inventory: ${e.message}`);
}

try {
  const guideMap = require(path.join(SKILLS, "appstorereject-scan/scripts/lib/guide-map.js"));
  const guides = guideMap.loadGuideMap();
  console.log(`OK: scan guide map (${Object.keys(guides).length} guides)`);
} catch (e) {
  fail(`scan guide map: ${e.message}`);
}

if (errors.length) {
  for (const e of errors) console.log(`ERROR: ${e}`);
  console.log(`\nFAILED: ${errors.length} error(s) found`);
  process.exit(1);
}
console.log("\nAll skills valid.");
