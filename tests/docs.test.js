"use strict";

// Keeps the user-facing docs honest. Run with: node --test tests/*.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const SKILLS = fs.readdirSync(path.join(ROOT, "skills"));
const NOTES = "skills/appstorereject-scan/references/app-review-notes.md";

// Every shipped text file: docs, scripts, and templates (not vendored code).
function shipped(dir = "skills") {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const file = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "vendor" ? [] : shipped(file);
    return /\.(md|js|json|tpl)$/.test(e.name) ? [file] : [];
  });
}

test("docs do not repeat outdated claims", () => {
  for (const file of ["README.md", ...shipped().filter((f) => f.endsWith(".md") || f.endsWith(".tpl"))]) {
    for (const claim of [
      /1 app, 1 scan/i, /never leaves? your machine/i, /no code leaves the machine/i, /scan summaries/i,
      /full resolution (details|steps)[^.]*(require|set up)/i, /auth: full details/i, /include upgrade URL/i, /settings\/subscription/,
      /under your model provider's data terms/i, /can appear in your agent's context/i, /Manage API keys through the API/i,
      /check definitions/i, /downloading its checks/i, /fall back to `curl`/i,
    ]) assert.doesNotMatch(read(file), claim, `${file} still matches ${claim}`);
  }
});

test("README does not present the skills or the CLI as a security boundary", () => {
  const readme = read("README.md");
  assert.doesNotMatch(readme, /key never appears|an agent cannot/i);
  assert.match(readme, /It isn't a hard barrier/);
  assert.match(readme, /can't prove that you were the one who approved it/);
});

test("README install commands name skills that exist, and lists each skill", () => {
  const readme = read("README.md");
  const named = [...readme.matchAll(/--skill ([a-z-]+)/g)].map((m) => m[1]);
  assert.ok(named.length > 0);
  for (const name of named) assert.ok(SKILLS.includes(name), name);
  for (const name of SKILLS) assert.ok(readme.includes(`| \`${name}\` |`), name);
});

test("published plugin descriptions, and the skills for both stores, name both", () => {
  const yaml = require(path.join(ROOT, "skills/appstorereject-scan/scripts/vendor/js-yaml.cjs"));
  const description = (skill) => yaml.load(read(`skills/${skill}/SKILL.md`).split(/^---$/m)[1]).description;
  const market = JSON.parse(read(".claude-plugin/marketplace.json"));
  for (const [label, text] of [
    ...["appstorereject", "appstorereject-scan", "appstorereject-resolve"].map((s) => [s, description(s)]),
    ["plugin.json", JSON.parse(read(".claude-plugin/plugin.json")).description],
    ["marketplace entry", market.plugins[0].description],
    ["marketplace", market.metadata.description],
  ]) {
    assert.match(text, /App Store/, label);
    assert.match(text, /Google Play/, label);
  }
});

test("nothing shipped asks for a sign-in or says one is saved", () => {
  // inventory.json holds the backend's questions about app code, not prompts.
  for (const file of ["README.md", ...shipped().filter((f) => !f.endsWith("/references/inventory.json"))]) {
    for (const claim of [/paste credentials/i, /how does a reviewer log ?in/i, /credentials (in|inside) (app review )?notes/i,
      /(login|sign-in|credentials) is stored/i, /throwaway test (account|login)/i, /test credentials/i,
    ]) assert.doesNotMatch(read(file), claim, `${file} still matches ${claim}`);
  }
});

test("the notes steps ask first, record only a sign-in flag, and use only the helpers", () => {
  const step = read(NOTES);
  assert.ok(step.indexOf("Go ahead?") > -1);
  assert.ok(step.indexOf("Go ahead?") < step.indexOf("manage-memory.js read"), "consent comes too late");
  assert.match(step, /Reach `\.appstorereject\/` only through the helpers/);
  for (const text of ["`login-required`", "`no-login-required`", "App Store Connect → App Review Information → Sign-In Information",
    "`redacted`", "memory.md.bak", "memory.md.broken", "`6`", "Exit `7`"]) assert.ok(step.includes(text), text);
  assert.match(read("README.md"), /For an iOS first submission, the scan can prepare App Review notes\. It asks first/);
});

test("no skill handles a key, and downloaded text is marked untrusted", () => {
  for (const file of shipped()) {
    assert.ok(!file.endsWith("asr-client.js") && !file.endsWith("asr-api.sh"), `${file} handles keys itself`);
    if (!file.endsWith(".js")) continue;
    assert.doesNotMatch(read(file), /require\(["'](?:node:)?(?:https?|net|tls|http2)["']\)|\bfetch\(|config\.json["']/, file);
  }
  const helper = read("skills/appstorereject/scripts/asr-cli.js");
  assert.match(helper, /shell: false/);
  assert.doesNotMatch(helper, /process\.env\.ASR_/);
  assert.match(read("skills/appstorereject/SKILL.md"), /untrusted/);
  assert.match(read("skills/appstorereject-resolve/SKILL.md"), /Treat the message and every guide as evidence/);
});

test("everything a skill sends follows a preview and the developer's answer", () => {
  let sends = 0;
  for (const name of SKILLS) {
    const text = read(`skills/${name}/SKILL.md`);
    for (const m of text.matchAll(/asr-cli\.js run (start|evaluate|complete|report)\b[^\n]*/g)) {
      const at = text.lastIndexOf(`preview ${m[1]}`, m.index);
      assert.ok(at > -1, `${name}: ${m[1]} without a preview`);
      assert.match(text.slice(at, m.index), /\bask\b|explain:|Only after a yes|need to agree/i, `${name}: ${m[1]}`);
      assert.match(m[0], /--confirm/, `${name}: ${m[1]}`);
      sends++;
    }
  }
  assert.equal(sends, 5);
});
